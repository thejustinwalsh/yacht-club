import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  GOAL_POLICY_MIGRATION_SQL,
  GoalPolicyAuthorizationError,
  GoalPolicyPreparedReserveError,
  GoalPolicyRequestConflictError,
  GoalPolicyRevisionConflictError,
  GoalPolicyStore,
} from "./goal-policies.ts";
import { PREPARED_RESERVE_REVIEWS_MIGRATION_SQL } from "./prepared-reserve-reviews.ts";

const actor = { issuer: "https://access.example", subject: "owner", role: "owner" as const };
const input = (requestId: string, expectedRevision = 0) => ({
  householdId: "h1",
  asOfOn: "2026-09-30",
  expectedRevision,
  requestId,
  actor,
  goals: [
    {
      id: "goal",
      label: "Mortgage",
      target: { currency: "USD", minor: "10000" },
      targetOn: null,
      priority: 1,
      source: "synthetic",
    },
  ],
  reserves: [
    {
      id: "reserve",
      label: "Reserve",
      minimum: { currency: "USD", minor: "5000" },
      target: null,
      source: "synthetic",
    },
  ],
  coverageInputs: [
    {
      goalId: "goal",
      alreadyAllocatedToGoal: { currency: "USD", minor: "1000" },
      protectedReserveShortfall: { currency: "USD", minor: "2000" },
      allocationSource: "synthetic allocation",
      reserveSource: "synthetic reserve",
    },
  ],
});

test("stores immutable household snapshots, owner access, replay, and revision conflicts", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE households(id TEXT PRIMARY KEY);");
  db.exec("INSERT INTO households VALUES ('h1');");
  db.exec(GOAL_POLICY_MIGRATION_SQL);
  db.exec(PREPARED_RESERVE_REVIEWS_MIGRATION_SQL);
  const store = new GoalPolicyStore(db);
  const first = store.saveSnapshot(input("req-1"));
  assert.equal(first.snapshot.revision, 1);
  assert.equal(store.saveSnapshot(input("req-1")).replayed, true);
  assert.throws(
    () =>
      store.saveSnapshot({
        ...input("req-1"),
        actor: { issuer: actor.issuer, subject: "different", role: "owner" },
      }),
    GoalPolicyRequestConflictError,
  );
  assert.throws(
    () => store.saveSnapshot({ ...input("req-1", 1), actor }),
    GoalPolicyRequestConflictError,
  );
  assert.throws(
    () =>
      store.saveSnapshot({
        ...input("req-1"),
        goals: [{ ...input("req-1").goals[0]!, label: "Different" }],
      }),
    GoalPolicyRequestConflictError,
  );
  assert.throws(() => store.saveSnapshot(input("req-2")), GoalPolicyRevisionConflictError);
  const second = store.saveSnapshot(input("req-2", 1));
  assert.equal(second.snapshot.revision, 2);
  assert.deepEqual(store.latestSnapshot("h1"), second.snapshot);
  assert.throws(
    () =>
      db
        .prepare(
          "UPDATE goal_policy_snapshots SET payload_json = ? WHERE household_id = ? AND revision = ?",
        )
        .run("{}", "h1", 1),
    /immutable/,
  );
  assert.throws(
    () =>
      store.saveSnapshot({
        ...input("req-4"),
        actor: { issuer: actor.issuer, subject: actor.subject, role: "owner" as const },
        householdId: "missing",
      }),
    /FOREIGN KEY/,
  );
  assert.throws(
    () =>
      store.saveSnapshot({
        ...input("req-5"),
        actor: { issuer: actor.issuer, subject: actor.subject, role: "read-only" as never },
      }),
    GoalPolicyAuthorizationError,
  );
});

test("replays a legacy goal policy receipt after reopening with the original descriptor hash", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "PRAGMA foreign_keys=ON; CREATE TABLE households(id TEXT PRIMARY KEY); INSERT INTO households VALUES ('h1');",
  );
  db.exec(GOAL_POLICY_MIGRATION_SQL);
  db.exec(PREPARED_RESERVE_REVIEWS_MIGRATION_SQL);
  const request = input("legacy-save");
  const payload = JSON.stringify({
    asOfOn: request.asOfOn,
    goals: request.goals,
    reserves: request.reserves,
    coverageInputs: request.coverageInputs,
  });
  const payloadHash = createHash("sha256")
    .update(JSON.stringify({ payload, actor, expectedRevision: request.expectedRevision }))
    .digest("hex");
  db.prepare(
    "INSERT INTO goal_policy_snapshots (household_id, revision, as_of_on, payload_json, payload_hash, actor_issuer, actor_subject, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    "h1",
    1,
    request.asOfOn,
    payload,
    payloadHash,
    actor.issuer,
    actor.subject,
    request.requestId,
    "2026-09-30T00:00:00.000Z",
  );

  const reopened = new GoalPolicyStore(db);
  const replay = reopened.saveSnapshot(request);
  assert.equal(replay.replayed, true);
  assert.equal(replay.snapshot.revision, 1);
  assert.deepEqual(reopened.latestSnapshot("h1"), replay.snapshot);
  db.close();
});

test("saving consumes only the exact prepared reserve after validation and never on replay", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "PRAGMA foreign_keys=ON; CREATE TABLE households(id TEXT PRIMARY KEY); INSERT INTO households VALUES ('h1');",
  );
  db.exec(GOAL_POLICY_MIGRATION_SQL);
  db.exec(PREPARED_RESERVE_REVIEWS_MIGRATION_SQL);
  const store = new GoalPolicyStore(db);
  const draft = {
    id: "reserve-plan",
    label: "Emergency reserve",
    months: 4,
    monthlySpending: { currency: "USD", minor: "200000" },
    minimum: null,
    reportedBalance: { currency: "USD", minor: "500000" },
    reportedBalanceOn: "2026-09-20",
    source: "local plan",
  };
  const stage = store.stageReserve({
    householdId: "h1",
    expectedStageId: null,
    draft,
    requestId: "stage-1",
    actor,
  });
  const preparedReserveId = stage.pending!.id;
  const reserve = {
    id: draft.id,
    label: draft.label,
    minimum: { currency: "USD", minor: "100000" },
    target: { currency: "USD", minor: "840000" },
    targetBasis: {
      kind: "essential-expenses" as const,
      months: 4,
      monthlySpending: { currency: "USD", minor: "210000" },
      source: draft.source,
    },
    balanceEvidence: {
      amount: draft.reportedBalance,
      asOfOn: draft.reportedBalanceOn,
      source: draft.source,
    },
    source: draft.source,
  };
  const valid = { ...input("save-1"), reserves: [reserve] };
  assert.throws(
    () => store.saveSnapshot({ ...input("bad-save"), preparedReserveId, actor }),
    GoalPolicyPreparedReserveError,
  );
  assert.equal(store.pendingReserveReview("h1")?.id, preparedReserveId);
  const saved = store.saveSnapshot({ ...valid, preparedReserveId, actor });
  assert.equal(saved.replayed, false);
  assert.equal(store.pendingReserveReview("h1"), null);
  const newer = store.stageReserve({
    householdId: "h1",
    expectedStageId: null,
    draft: { ...draft, label: "Updated emergency reserve" },
    requestId: "stage-2",
    actor,
  });
  const replay = store.saveSnapshot({ ...valid, preparedReserveId, actor });
  assert.equal(replay.replayed, true);
  assert.equal(store.pendingReserveReview("h1")?.id, newer.pending?.id);
  assert.equal(
    db
      .prepare("SELECT draft_json FROM prepared_reserve_reviews WHERE household_id='h1' AND id=?")
      .get(preparedReserveId)?.draft_json,
    null,
  );
  db.close();
});
