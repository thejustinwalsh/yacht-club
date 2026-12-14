import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  MONTH_END_REVIEW_MIGRATION_SQL,
  MONTH_END_REVIEW_INTENT_MIGRATION_SQL,
  MonthEndReviewAuthorizationError,
  MonthEndReviewRequestConflictError,
  MonthEndReviewRevisionConflictError,
  MonthEndReviewStore,
} from "./month-end-reviews.ts";

const review = {
  reviewId: "review-2026-09",
  evidence: {
    status: "verified" as const,
    month: "2026-09",
    closingOn: "2026-09-30",
    closingCash: { currency: "USD", minor: "100000" },
    closingCashSource: "synthetic-close",
    obligations: { currency: "USD", minor: "20000" },
    obligationsSource: "synthetic-obligations",
    requiredReserveBalance: { currency: "USD", minor: "30000" },
    reserveSource: "synthetic-reserves",
    existingEarmarks: { currency: "USD", minor: "10000" },
    earmarksSource: "synthetic-earmarks",
    references: {
      cashAccounts: { sourceId: "cash-close", revision: 1, provenance: "synthetic statement" },
      obligations: { sourceId: "obligation-set", revision: 1, provenance: "synthetic schedule" },
      reserves: { sourceId: "reserve-policy", revision: 1, provenance: "synthetic policy" },
      earmarks: { sourceId: "earmark-set", revision: 1, provenance: "synthetic assignments" },
    },
    coverage: {
      cashAccounts: "complete" as const,
      obligations: "complete" as const,
      reserves: "complete" as const,
      earmarks: "complete" as const,
    },
    reconciliationFlags: [{ id: "flag-1", resolved: true }],
  },
  goals: [
    {
      id: "mortgage",
      priority: 1,
      target: { currency: "USD", minor: "50000" },
      funded: { currency: "USD", minor: "0" },
      source: "synthetic-goal",
      reference: { sourceId: "mortgage-goal", revision: 1, provenance: "synthetic household goal" },
    },
  ],
};
const base = {
  householdId: "synthetic-household",
  requestId: "request-1",
  expectedRevision: 0,
  actor: { issuer: "https://example.invalid", subject: "owner-1", role: "owner" as const },
  review,
  createdAt: "2026-10-01T12:00:00.000Z",
};

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE households (id TEXT PRIMARY KEY); INSERT INTO households VALUES ('synthetic-household');",
  );
  db.exec(MONTH_END_REVIEW_MIGRATION_SQL);
  db.exec(MONTH_END_REVIEW_INTENT_MIGRATION_SQL);
  return { db, store: new MonthEndReviewStore(db) };
}

test("month-end record is scoped by household and month, immutable, and replays its original result", () => {
  const { db, store } = setup();
  try {
    const first = store.save(base);
    assert.equal(first.record.revision, 1);
    assert.deepEqual(first.record.result, {
      status: "ready",
      reviewId: "review-2026-09",
      month: "2026-09",
      closingOn: "2026-09-30",
      closingCash: { currency: "USD", minor: "100000" },
      protected: {
        obligations: { currency: "USD", minor: "20000" },
        requiredReserveBalance: { currency: "USD", minor: "30000" },
        existingEarmarks: { currency: "USD", minor: "10000" },
        total: { currency: "USD", minor: "60000" },
      },
      protectedCashShortfall: { currency: "USD", minor: "0" },
      surplus: { currency: "USD", minor: "40000" },
      allocations: [
        {
          goalId: "mortgage",
          priority: 1,
          amount: { currency: "USD", minor: "40000" },
          status: "proposed",
        },
      ],
      remainder: { currency: "USD", minor: "0" },
      statusOfAllocations: "proposed",
    });
    const replay = store.save({ ...base, createdAt: "2026-10-02T12:00:00.000Z" });
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.record, first.record);
    assert.throws(
      () => store.save({ ...base, requestId: "request-2" }),
      MonthEndReviewRevisionConflictError,
    );
    assert.throws(
      () => store.save({ ...base, review: { ...review, goals: [] } }),
      MonthEndReviewRequestConflictError,
    );
    assert.equal(
      store.save({
        ...base,
        requestId: "request-2",
        expectedRevision: 1,
        review: { ...review, reviewId: "review-2026-09-v2" },
      }).record.revision,
      2,
    );
    assert.equal(store.latest("synthetic-household", "2026-09")?.revision, 2);
    assert.deepEqual(store.atRevision("synthetic-household", "2026-09", 1), first.record);
    assert.equal(store.latest("synthetic-household", "2026-10"), null);
    assert.equal(store.latest("another-household", "2026-09"), null);
    assert.throws(() => db.exec("UPDATE month_end_reviews SET result_json='{}'"));
    assert.throws(() => db.exec("DELETE FROM month_end_reviews"));
  } finally {
    db.close();
  }
});

test("month-end store enforces owner assertion, validates evidence, and rolls back with an outer transaction", () => {
  const { db, store } = setup();
  try {
    assert.throws(
      () => store.save({ ...base, actor: { ...base.actor, role: "member" as never } }),
      MonthEndReviewAuthorizationError,
    );
    assert.throws(() =>
      store.save({
        ...base,
        requestId: "bad-evidence",
        review: { ...review, evidence: { ...review.evidence, status: "estimated" as never } },
      }),
    );
    db.exec("BEGIN IMMEDIATE");
    store.save(base);
    db.exec("ROLLBACK");
    assert.equal(store.latest("synthetic-household", "2026-09"), null);
    assert.equal(store.save(base).replayed, false);
  } finally {
    db.close();
  }
});

test("service intent receipts preserve original owner request and reject reuse with changed intent", () => {
  const { db, store } = setup();
  try {
    const intentJson = JSON.stringify({ month: "2026-09", goalRevision: 1, strategyRevision: 2 });
    const saved = store.save({ ...base, intentJson });
    const receipt = store.receipt(base.householdId, base.requestId);
    assert.deepEqual(receipt, {
      record: saved.record,
      actor: { issuer: base.actor.issuer, subject: base.actor.subject },
      expectedRevision: 0,
      intentJson,
    });
    assert.equal(store.receipt("different-household", base.requestId), null);
    assert.equal(store.save({ ...base, intentJson }).replayed, true);
    assert.throws(
      () => store.save({ ...base, intentJson: JSON.stringify({ goalRevision: 2 }) }),
      MonthEndReviewRequestConflictError,
    );
    assert.throws(
      () => store.save({ ...base, intentJson, actor: { ...base.actor, subject: "another-owner" } }),
      MonthEndReviewRequestConflictError,
    );
  } finally {
    db.close();
  }
});

test("intent migration retains preexisting immutable review snapshots", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE households (id TEXT PRIMARY KEY); INSERT INTO households VALUES ('synthetic-household');",
    );
    db.exec(MONTH_END_REVIEW_MIGRATION_SQL);
    db.prepare(
      `INSERT INTO month_end_reviews (household_id,month,revision,request_id,payload_hash,actor_issuer,actor_subject,expected_revision,created_at,input_json,result_json) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      base.householdId,
      "2026-09",
      1,
      base.requestId,
      "legacy-hash",
      base.actor.issuer,
      base.actor.subject,
      0,
      base.createdAt,
      JSON.stringify(review),
      JSON.stringify({
        status: "unavailable",
        reviewId: review.reviewId,
        month: "2026-09",
        reasons: ["cash-accounts-incomplete"],
      }),
    );
    db.exec(MONTH_END_REVIEW_INTENT_MIGRATION_SQL);
    const receipt = new MonthEndReviewStore(db).receipt(base.householdId, base.requestId);
    assert.equal(receipt?.intentJson, null);
    assert.equal(receipt?.record.revision, 1);
    assert.equal(receipt?.record.input.reviewId, review.reviewId);
    assert.throws(() => db.exec("UPDATE month_end_reviews SET service_intent_json='{}'"));
  } finally {
    db.close();
  }
});

test("latest closed review selection uses month then revision and never crosses households", () => {
  const { db, store } = setup();
  try {
    store.save(base);
    store.save({
      ...base,
      requestId: "august",
      review: {
        ...review,
        reviewId: "review-2026-08",
        evidence: { ...review.evidence, month: "2026-08", closingOn: "2026-08-31" },
      },
    });
    store.save({ ...base, requestId: "september-revised", expectedRevision: 1 });
    assert.equal(store.latestBefore(base.householdId, "2026-10")?.revision, 2);
    assert.equal(store.latestBefore(base.householdId, "2026-09")?.month, "2026-08");
    assert.equal(store.latestBefore(base.householdId, "2026-08"), null);
    assert.equal(store.latestBefore("another-household", "2026-10"), null);
    assert.throws(() => store.latestBefore(base.householdId, "invalid"));
  } finally {
    db.close();
  }
});
