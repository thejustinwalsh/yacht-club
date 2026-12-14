import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { migrations } from "./migrations.ts";
import { openStorage } from "./index.ts";
import { pushReviewNotificationId } from "./push-review-notifications.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };

function temporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-paycheck-inbox-"));
  return {
    path: join(directory, "ledger.sqlite"),
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}

function fixture(path: string) {
  const storage = openStorage({ path });
  storage.createHousehold({ id: "household-a", name: "A" });
  storage.forHousehold("household-a").createAccount({
    id: "checking-a",
    name: "Checking",
    kind: "checking",
    currency: "USD",
  });
  return storage;
}

function source(
  sourceId: string,
  status: "pending" | "posted",
  classification: "paycheck" | "income" = "paycheck",
) {
  return {
    sourceId,
    accountId: "checking-a",
    postedAt: "2028-03-01T12:00:00Z",
    amount: { currency: "USD", minor: "250000" },
    status,
    classification,
  };
}

test("a posted paycheck import atomically opens one pending inbox item without guessing a mapping", () => {
  const temporary = temporaryDatabase();
  const storage = fixture(temporary.path);
  try {
    const input = {
      householdId: "household-a",
      actor,
      requestId: "paycheck-import",
      transactions: [
        source("paycheck:posted", "posted"),
        source("paycheck:pending", "pending"),
        source("income:posted", "posted", "income"),
      ],
      pairs: [],
    } as const;
    storage.importLedger(input);
    assert.deepEqual(storage.listPendingPaycheckReviewInbox("household-a"), [
      {
        householdId: "household-a",
        sourceId: "paycheck:posted",
        accountId: "checking-a",
        postedAt: "2028-03-01T12:00:00Z",
        amount: { currency: "USD", minor: "250000" },
        classification: "paycheck",
        postingStatus: "posted",
        revision: 1,
        createdAt: storage.listPendingPaycheckReviewInbox("household-a")[0]?.createdAt,
      },
    ]);
    assert.equal(storage.listPendingPaycheckReviewInbox("household-a").length, 1);
    assert.equal(storage.importLedger(input).replayed, true);
    assert.equal(storage.listPendingPaycheckReviewInbox("household-a").length, 1);

    assert.throws(
      () =>
        storage.importLedger({
          householdId: "household-a",
          actor,
          pairs: [],
          transactions: [
            {
              ...source("bad-paycheck", "posted"),
              accountId: "no-such-account",
            },
          ],
        }),
      /does not belong/,
    );
    assert.equal(storage.listPendingPaycheckReviewInbox("household-a").length, 1);
    storage.close();
    const reopened = openStorage({ path: temporary.path });
    assert.equal(
      reopened.listPendingPaycheckReviewInbox("household-a")[0]?.sourceId,
      "paycheck:posted",
    );
    reopened.close();
  } finally {
    temporary.dispose();
  }
});

test("a corrected posted paycheck replaces the old pending inbox and notification action", () => {
  const temporary = temporaryDatabase();
  const storage = fixture(temporary.path);
  const database = new DatabaseSync(temporary.path);
  try {
    storage.importLedger({
      householdId: "household-a",
      actor,
      requestId: "original-paycheck-import",
      transactions: [source("paycheck:old", "posted")],
      pairs: [],
    });
    database
      .prepare(
        `INSERT INTO ledger_source_observations
          (household_id, source_id, account_id, posted_at, amount_minor, currency, posting_status,
           classification, supersedes_source_id, observed_at, observed_by_issuer, observed_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, 'posted', 'paycheck', ?, ?, ?, ?)`,
      )
      .run(
        "household-a",
        "paycheck:corrected",
        "checking-a",
        "2028-03-01T12:00:00Z",
        "260000",
        "USD",
        "paycheck:old",
        "2028-03-02T12:00:00Z",
        actor.issuer,
        actor.subject,
      );
    database
      .prepare(
        `INSERT INTO paycheck_review_inbox
          (household_id, source_id, status, revision, review_id, created_at)
         VALUES (?, ?, 'pending', 1, NULL, ?)`,
      )
      .run("household-a", "paycheck:corrected", "2028-03-02T12:00:00Z");

    assert.deepEqual(
      storage.listPendingPaycheckReviewInbox("household-a").map((item) => item.sourceId),
      ["paycheck:corrected"],
    );
    const staleNotification = {
      version: 1 as const,
      householdId: "household-a",
      notificationId: pushReviewNotificationId("household-a", "paycheck:old", actor, "device-a"),
      recipient: actor,
      deviceId: "device-a",
      title: "Paycheck review ready",
      body: "Review the latest paycheck allocation.",
      path: "/paycheck-reviews?source=paycheck%3Aold",
      leaseToken: "synthetic-lease",
      leaseUntil: 1,
      attemptCount: 1,
      target: {} as never,
    };
    assert.equal(
      storage.isPushReviewCurrent(
        staleNotification as Parameters<typeof storage.isPushReviewCurrent>[0],
      ),
      false,
    );
    storage.close();
  } finally {
    if (database.isOpen) database.close();
    temporary.dispose();
  }
});

test("migration backfills each existing posted paycheck once", () => {
  const temporary = temporaryDatabase();
  const database = new DatabaseSync(temporary.path);
  try {
    database.exec(
      "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)",
    );
    for (const migration of migrations.filter((item) => item.version < 5)) {
      database.exec(migration.sql);
      database
        .prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)")
        .run(migration.version, migration.name, "2028-01-01T00:00:00Z");
    }
    database
      .prepare("INSERT INTO households (id, name, created_at) VALUES (?, ?, ?)")
      .run("household-a", "A", "2028-01-01T00:00:00Z");
    database
      .prepare(
        "INSERT INTO accounts (id, household_id, name, kind, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run("checking-a", "household-a", "Checking", "checking", "USD", "2028-01-01T00:00:00Z");
    database
      .prepare(
        `INSERT INTO ledger_source_observations
        (household_id, source_id, account_id, posted_at, amount_minor, currency, posting_status, classification, supersedes_source_id, observed_at, observed_by_issuer, observed_by_subject)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "household-a",
        "historical:paycheck",
        "checking-a",
        "2028-02-01T12:00:00Z",
        "250000",
        "USD",
        "posted",
        "paycheck",
        null,
        "2028-02-01T12:01:00Z",
        actor.issuer,
        actor.subject,
      );
    database.close();

    const storage = openStorage({ path: temporary.path });
    assert.deepEqual(
      storage.migrationVersions(),
      migrations.map((migration) => migration.version),
    );
    assert.deepEqual(
      storage.listPendingPaycheckReviewInbox("household-a").map((item) => ({
        sourceId: item.sourceId,
        postedAt: item.postedAt,
        amount: item.amount,
        createdAt: item.createdAt,
      })),
      [
        {
          sourceId: "historical:paycheck",
          postedAt: "2028-02-01T12:00:00Z",
          amount: { currency: "USD", minor: "250000" },
          createdAt: "2028-02-01T12:01:00Z",
        },
      ],
    );
    storage.close();
  } finally {
    if (database.isOpen) database.close();
    temporary.dispose();
  }
});
