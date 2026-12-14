import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  PreparedReserveReviewConflictError,
  PreparedReserveReviewStore,
  PREPARED_RESERVE_REVIEWS_MIGRATION_SQL,
} from "./prepared-reserve-reviews.ts";

const draft = (changes: Record<string, unknown> = {}) => ({
  id: "reserve-emergency",
  label: "Emergency reserve",
  months: 4,
  monthlySpending: { currency: "USD", minor: "200000" },
  minimum: null,
  reportedBalance: null,
  reportedBalanceOn: null,
  source: "local plan",
  ...changes,
});
const owner = { issuer: "https://access.example", subject: "owner" };

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "PRAGMA foreign_keys=ON; CREATE TABLE households(id TEXT PRIMARY KEY); INSERT INTO households VALUES ('h1'), ('h2');",
  );
  db.exec(PREPARED_RESERVE_REVIEWS_MIGRATION_SQL);
  return { db, store: new PreparedReserveReviewStore(db) };
}

test("stages a bounded reserve review, persists it, and CAS protects updates", () => {
  const { db, store } = setup();
  const staged = store.stage({
    householdId: "h1",
    expectedStageId: null,
    draft: draft() as never,
    requestId: "stage-1",
    actor: owner,
  });
  assert.equal(staged.replayed, false);
  assert.deepEqual(staged.pending?.draft, draft());
  const restart = new PreparedReserveReviewStore(db);
  assert.deepEqual(restart.getPending("h1"), staged.pending);
  assert.deepEqual(
    restart.stage({
      householdId: "h1",
      expectedStageId: null,
      draft: draft() as never,
      requestId: "stage-1",
      actor: owner,
    }),
    {
      pending: staged.pending,
      replayed: true,
    },
  );
  assert.throws(
    () =>
      restart.stage({
        householdId: "h1",
        expectedStageId: null,
        draft: null,
        requestId: "stale",
        actor: owner,
      }),
    PreparedReserveReviewConflictError,
  );
  assert.throws(
    () =>
      restart.stage({
        householdId: "h1",
        expectedStageId: null,
        draft: draft({ label: "Changed" }) as never,
        requestId: "stage-1",
        actor: owner,
      }),
    PreparedReserveReviewConflictError,
  );
  const replaced = restart.stage({
    householdId: "h1",
    expectedStageId: staged.pending!.id,
    draft: draft({ months: null }) as never,
    requestId: "stage-2",
    actor: owner,
  });
  assert.equal(replaced.pending?.draft.months, null);
  assert.equal(
    db
      .prepare("SELECT draft_json FROM prepared_reserve_reviews WHERE household_id='h1' AND id=?")
      .get(staged.pending!.id)?.draft_json,
    null,
  );
  assert.equal(
    restart.stage({
      householdId: "h1",
      expectedStageId: replaced.pending!.id,
      draft: null,
      requestId: "discard-1",
      actor: owner,
    }).pending,
    null,
  );
  assert.equal(
    (
      db
        .prepare("SELECT status FROM prepared_reserve_reviews WHERE household_id='h1' AND id=?")
        .get(replaced.pending!.id) as { status: string }
    ).status,
    "discarded",
  );
  assert.equal(restart.getPending("h1"), null);
  assert.throws(
    () =>
      db
        .prepare(
          "DELETE FROM prepared_reserve_review_requests WHERE household_id='h1' AND request_id='stage-1'",
        )
        .run(),
    /immutable/,
  );
  assert.throws(
    () =>
      db
        .prepare("DELETE FROM prepared_reserve_reviews WHERE household_id='h1' AND id=?")
        .run(staged.pending!.id),
    /immutable/,
  );
  assert.throws(
    () =>
      db
        .prepare(
          "DELETE FROM prepared_reserve_review_requests WHERE household_id='h1' AND request_id='stage-1'",
        )
        .run(),
    /immutable/,
  );
  assert.throws(
    () =>
      db
        .prepare("DELETE FROM prepared_reserve_reviews WHERE household_id='h1' AND id=?")
        .run(staged.pending!.id),
    /immutable/,
  );
  db.close();
});

test("stages are isolated by household and invalid data leaves no receipt", () => {
  const { db, store } = setup();
  assert.throws(() =>
    store.stage({
      householdId: "h2",
      expectedStageId: null,
      draft: draft({ reportedBalanceOn: "2026-10-01" }) as never,
      requestId: "bad",
      actor: owner,
    }),
  );
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM prepared_reserve_review_requests").get()?.count,
    0,
  );
  const staged = store.stage({
    householdId: "h1",
    expectedStageId: null,
    draft: draft() as never,
    requestId: "h1-stage",
    actor: owner,
  });
  assert.equal(store.getPending("h2"), null);
  assert.throws(
    () =>
      store.consume({
        householdId: "h2",
        preparedReserveId: staged.pending!.id,
        requestId: "save",
      }),
    PreparedReserveReviewConflictError,
  );
  assert.ok(store.getPending("h1"));
  db.close();
});
