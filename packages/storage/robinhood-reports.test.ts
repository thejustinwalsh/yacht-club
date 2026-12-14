import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { runMigrations } from "./migrations.ts";
import {
  RobinhoodReportsConflictError,
  RobinhoodReportsForbiddenError,
  RobinhoodReportsInvalidError,
  RobinhoodReportsStore,
} from "./robinhood-reports.ts";

const actor = { issuer: "https://access.test", subject: "owner" };
const csv =
  "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n1/2/2026,1/2/2026,1/3/2026,AAPL,Apple,buy,1,10,-10\n";
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "robinhood-report-")),
    path = join(dir, "db.sqlite"),
    db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys=ON");
  runMigrations(db);
  db.prepare("INSERT INTO households VALUES(?,?,?)").run("h1", "House", "2026-01-01T00:00:00Z");
  db.prepare("INSERT INTO households VALUES(?,?,?)").run("h2", "Other", "2026-01-01T00:00:00Z");
  db.prepare(
    "INSERT INTO accounts(id,household_id,name,kind,currency,created_at) VALUES(?,?,?,?,?,?)",
  ).run("a1", "h1", "Brokerage", "investment", "USD", "2026-01-01T00:00:00Z");
  db.prepare(
    "INSERT INTO accounts(id,household_id,name,kind,currency,created_at) VALUES(?,?,?,?,?,?)",
  ).run("a2", "h2", "Brokerage", "investment", "USD", "2026-01-01T00:00:00Z");
  db.prepare(
    "INSERT INTO household_memberships(household_id,issuer,subject,role,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?)",
  ).run(
    "h1",
    actor.issuer,
    actor.subject,
    "owner",
    "2026-01-01T00:00:00Z",
    actor.issuer,
    actor.subject,
  );
  db.prepare(
    "INSERT INTO household_memberships(household_id,issuer,subject,role,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?)",
  ).run(
    "h1",
    actor.issuer,
    "editor",
    "editor",
    "2026-01-01T00:00:00Z",
    actor.issuer,
    actor.subject,
  );
  db.prepare(
    "INSERT INTO household_memberships(household_id,issuer,subject,role,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?)",
  ).run(
    "h1",
    actor.issuer,
    "viewer",
    "read-only",
    "2026-01-01T00:00:00Z",
    actor.issuer,
    actor.subject,
  );
  return {
    db,
    path,
    dir,
    close() {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
const input = (overrides: Record<string, unknown> = {}) => ({
  householdId: "h1",
  accountId: "a1",
  requestId: "r1",
  fileName: "activity.csv",
  csvText: csv,
  actor,
  createdAt: "2026-01-04T00:00:00.000Z",
  ...overrides,
});

test("stores immutable raw source, deduplicates source and receipts, and survives reopen", () => {
  const f = fixture();
  try {
    const store = new RobinhoodReportsStore(f.db),
      first = store.save(input());
    assert.equal(first.csvText, csv);
    assert.equal(first.parsedRows, 1);
    assert.equal(first.issueCount, 0);
    assert.deepEqual(store.save(input()), first);
    const dedup = store.save(
      input({ requestId: "r2", fileName: "renamed.csv", createdAt: "2026-02-01T00:00:00Z" }),
    );
    assert.deepEqual(dedup, first);
    assert.equal(store.list("h1").length, 1);
    assert.throws(
      () => store.save(input({ requestId: "r1", fileName: "else.csv" })),
      RobinhoodReportsConflictError,
    );
    assert.throws(() =>
      f.db
        .prepare("UPDATE robinhood_pending_reports SET file_name='changed' WHERE id=?")
        .run(first.id),
    );
    assert.throws(() =>
      f.db.prepare("DELETE FROM robinhood_report_requests WHERE report_id=?").run(first.id),
    );
    f.db.close();
    const reopened = new DatabaseSync(f.path);
    const after = new RobinhoodReportsStore(reopened).get("h1", first.id);
    assert.deepEqual(after, first);
    assert.equal(reopened.prepare("SELECT COUNT(*) AS n FROM investment_lots").get()?.n, 0);
    assert.equal(
      reopened
        .prepare(
          "SELECT COUNT(*) AS n FROM audit_events WHERE entity_type='robinhood-pending-report'",
        )
        .get()?.n,
      2,
    );
    reopened.close();
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("enforces current membership, household account scope, and eligible previews", () => {
  const f = fixture();
  try {
    const store = new RobinhoodReportsStore(f.db);
    assert.throws(
      () => store.save(input({ actor: { issuer: actor.issuer, subject: "viewer" } })),
      RobinhoodReportsForbiddenError,
    );
    f.db
      .prepare("DELETE FROM household_memberships WHERE household_id='h1' AND subject='owner'")
      .run();
    assert.throws(() => store.save(input()), RobinhoodReportsForbiddenError);
    f.db
      .prepare("INSERT INTO household_memberships VALUES(?,?,?,?,?,?,?)")
      .run(
        "h1",
        actor.issuer,
        actor.subject,
        "owner",
        "2026-01-01T00:00:00Z",
        actor.issuer,
        actor.subject,
      );
    assert.throws(() => store.save(input({ accountId: "a2" })), RobinhoodReportsInvalidError);
    const unknown = store.save(
      input({ requestId: "unknown", csvText: csv.replace(",buy,", ",TRANSFER,") }),
    );
    assert.equal(unknown.issueCount, 1);
    assert.throws(
      () => store.save(input({ csvText: "Activity Date,wat\n" })),
      RobinhoodReportsInvalidError,
    );
  } finally {
    f.close();
  }
});

test("rolls back receipt, source and audit together on late transaction failure", () => {
  const f = fixture();
  try {
    f.db.exec(
      "CREATE TRIGGER fail_report_audit BEFORE INSERT ON audit_events WHEN NEW.entity_type='robinhood-pending-report' BEGIN SELECT RAISE(ABORT,'injected failure'); END",
    );
    assert.throws(() => new RobinhoodReportsStore(f.db).save(input()));
    for (const table of ["robinhood_pending_reports", "robinhood_report_requests"])
      assert.equal(f.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n, 0);
    assert.equal(
      f.db
        .prepare(
          "SELECT COUNT(*) AS n FROM audit_events WHERE entity_type='robinhood-pending-report'",
        )
        .get()?.n,
      0,
    );
  } finally {
    f.close();
  }
});
