import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  INVESTMENT_REVIEW_SIGNALS_MIGRATION_SQL,
  InvestmentReviewSignalStore,
} from "./investment-review-signals.ts";

const at = (second: number) => `2026-10-01T12:00:${String(second).padStart(2, "0")}.000Z`;
function input(patch: Partial<Parameters<InvestmentReviewSignalStore["reconcile"]>[0]> = {}) {
  return {
    householdId: "h1",
    ruleId: "r1",
    ruleRevision: 1,
    lotId: "lot1",
    quoteId: "q1",
    status: "met" as const,
    evaluatedAt: at(0),
    acknowledged: false,
    ...patch,
  };
}
function database(path = ":memory:") {
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  db.exec(
    "CREATE TABLE households(id TEXT PRIMARY KEY); INSERT INTO households VALUES ('h1'),('h2');",
  );
  db.exec(INVESTMENT_REVIEW_SIGNALS_MIGRATION_SQL);
  return db;
}

test("met episode is stable across quotes, reopen, and stale recovery", () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-investment-review-"));
  const path = join(dir, "db.sqlite");
  try {
    let db = database(path);
    let store = new InvestmentReviewSignalStore(db);
    assert.equal(store.reconcile(input()).episode, 1);
    assert.equal(store.reconcile(input({ quoteId: "q2", evaluatedAt: at(1) })).episode, 1);
    db.close();
    db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
    store = new InvestmentReviewSignalStore(db);
    const stale = store.reconcile(input({ quoteId: null, status: "stale", evaluatedAt: at(2) }));
    assert.equal(stale.episode, 1);
    assert.equal(store.listPending("h1").length, 0);
    const recovered = store.reconcile(input({ quoteId: "q3", evaluatedAt: at(3) }));
    assert.equal(recovered.episode, 1);
    assert.equal(store.listPending("h1").length, 1);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unavailable before first met and stale after not-met preserve correct episode entry", () => {
  const db = database();
  const store = new InvestmentReviewSignalStore(db);
  const unknown = store.reconcile(input({ status: "unavailable", quoteId: null }));
  assert.equal(unknown.episode, 0);
  assert.equal(unknown.metLatched, false);
  const firstMet = store.reconcile(input({ evaluatedAt: at(1) }));
  assert.equal(firstMet.episode, 1);
  store.reconcile(input({ status: "not-met", evaluatedAt: at(2) }));
  store.reconcile(input({ status: "stale", quoteId: null, evaluatedAt: at(3) }));
  const reentry = store.reconcile(input({ quoteId: "q2", evaluatedAt: at(4) }));
  assert.equal(reentry.episode, 2);
  db.close();
});

test("fresh not-met rearms; re-entry and rule revision create new episodes", () => {
  const db = database();
  const store = new InvestmentReviewSignalStore(db);
  assert.equal(store.reconcile(input()).episode, 1);
  assert.equal(store.reconcile(input({ status: "not-met", evaluatedAt: at(1) })).episode, 1);
  assert.equal(store.listPending("h1").length, 0);
  assert.equal(store.reconcile(input({ quoteId: "q2", evaluatedAt: at(2) })).episode, 2);
  assert.equal(
    store.reconcile(input({ ruleRevision: 2, quoteId: "q3", evaluatedAt: at(3) })).episode,
    3,
  );
  const revisedAndAcknowledged = store.reconcile(
    input({
      ruleRevision: 3,
      quoteId: "q4",
      evaluatedAt: at(4),
      acknowledged: true,
    }),
  );
  assert.equal(revisedAndAcknowledged.episode, 4);
  assert.equal(revisedAndAcknowledged.acknowledged, true);
  assert.equal(store.listPending("h1").length, 0);
  db.close();
});

test("acknowledgement latches through quote refresh and unknown evidence until re-entry", () => {
  const db = database();
  const store = new InvestmentReviewSignalStore(db);
  store.reconcile(input());
  const acknowledged = store.reconcile(
    input({ quoteId: "q2", evaluatedAt: at(1), acknowledged: true }),
  );
  assert.equal(acknowledged.acknowledged, true);
  assert.equal(store.listPending("h1").length, 0);
  assert.equal(
    store.reconcile(input({ status: "unavailable", quoteId: null, evaluatedAt: at(2) }))
      .acknowledged,
    true,
  );
  assert.equal(store.reconcile(input({ quoteId: "q3", evaluatedAt: at(3) })).acknowledged, true);
  store.reconcile(input({ status: "not-met", evaluatedAt: at(4) }));
  const next = store.reconcile(input({ quoteId: "q4", evaluatedAt: at(5) }));
  assert.equal(next.episode, 2);
  assert.equal(next.acknowledged, false);
  assert.equal(store.listPending("h1").length, 1);
  db.close();
});

test("households are isolated, older evaluations cannot overwrite, and inputs validate", () => {
  const db = database();
  const store = new InvestmentReviewSignalStore(db);
  store.reconcile(input());
  const older = store.reconcile(
    input({ status: "not-met", quoteId: null, evaluatedAt: "2026-10-01T11:59:59.000Z" }),
  );
  assert.equal(older.status, "met");
  store.reconcile(input({ evaluatedAt: "2026-10-01T12:00:00.000000002Z" }));
  const subMillisecondOlder = store.reconcile(
    input({
      status: "not-met",
      quoteId: null,
      evaluatedAt: "2026-10-01T12:00:00.000000001Z",
    }),
  );
  assert.equal(subMillisecondOlder.status, "met");
  assert.equal(store.get("h2", "r1"), null);
  assert.throws(() => store.reconcile(input({ householdId: "missing" })), /FOREIGN KEY/);
  assert.throws(() => store.reconcile(input({ ruleRevision: 0 })), /revision/);
  assert.throws(() => store.reconcile(input({ evaluatedAt: "yesterday" })), /RFC 3339/);
  const unicode = store.reconcile(
    input({ ruleId: "règle 2", lotId: "lot 日本", evaluatedAt: at(1) }),
  );
  assert.equal(unicode.ruleId, "règle 2");
  assert.equal(store.get("h1", "r1")?.status, "met");
  db.close();
});
