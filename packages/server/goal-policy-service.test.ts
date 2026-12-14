import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createGoalPolicyService, GoalPolicyAuthorizationError } from "./goal-policy-service.ts";
import { GOAL_POLICY_MIGRATION_SQL, GoalPolicyStore } from "../storage/goal-policies.ts";

const input = (extra: Record<string, unknown> = {}) => ({
  asOfOn: "2026-09-30",
  expectedRevision: 0,
  requestId: "goal-1",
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
  ...extra,
});

function fixture(role: "owner" | "read-only" | null = "owner") {
  const audit: unknown[] = [];
  let stored: any = null;
  const store = {
    getMembership: () => (role ? { householdId: "h1", role } : null),
    latestSnapshot: () => stored,
    pendingReserveReview: () => null,
    stageReserve: () => ({ pending: null, replayed: false }),
    saveSnapshot: (value: any) => {
      stored = {
        householdId: value.householdId,
        revision: 1,
        asOfOn: value.asOfOn,
        goals: value.goals,
        reserves: value.reserves,
        coverageInputs: value.coverageInputs,
      };
      return { snapshot: stored, replayed: false };
    },
    transaction: <T>(work: () => T) => work(),
    insertAudit: (...args: unknown[]) => audit.push(args),
  };
  const service = createGoalPolicyService({
    verifier: { authenticate: async (token) => ({ issuer: "https://issuer", subject: token }) },
    store,
  });
  return { service, audit, getStored: () => stored };
}

test("authorizes reads, binds writes to verified owner identity, audits transaction, and rejects forged request actors", async () => {
  const owner = fixture();
  const saved = await owner.service.save({
    accessToken: "owner-subject",
    householdId: "h1",
    input: input(),
  });
  assert.equal(saved.snapshot.householdId, "h1");
  assert.equal(owner.audit.length, 1);
  assert.deepEqual((owner.getStored() as any).actor, undefined);
  await assert.rejects(
    () =>
      owner.service.save({
        accessToken: "owner-subject",
        householdId: "h1",
        input: input({ actor: { issuer: "forged", subject: "forged" } }),
      }),
    /unsupported fields/,
  );
  assert.equal(
    (await owner.service.getSnapshot({ accessToken: "owner-subject", householdId: "h1" })).snapshot
      ?.revision,
    1,
  );
});

test("read-only and non-members cannot write or read", async () => {
  const reader = fixture("read-only");
  await assert.rejects(
    () => reader.service.save({ accessToken: "reader", householdId: "h1", input: input() }),
    GoalPolicyAuthorizationError,
  );
  const denied = fixture(null);
  await assert.rejects(
    () => denied.service.getSnapshot({ accessToken: "unknown", householdId: "h1" }),
    GoalPolicyAuthorizationError,
  );
});

test("reserve staging is owner-only, rechecks membership in transaction, and audits only fresh writes", async () => {
  const draft = {
    id: "reserve-plan",
    label: "Emergency reserve",
    months: 4,
    monthlySpending: { currency: "USD", minor: "200000" },
    minimum: null,
    reportedBalance: null,
    reportedBalanceOn: null,
    source: "local plan",
  };
  const owner = fixture();
  const staged = await owner.service.stageReserve({
    accessToken: "owner-subject",
    householdId: "h1",
    input: {
      expectedStageId: null,
      draft,
      requestId: "reserve-stage-1",
    },
  });
  assert.equal(staged.replayed, false);
  assert.equal(owner.audit.length, 1);
  assert.equal((owner.audit[0] as unknown[])[1], "goal-policy.reserve-stage");
  const reader = fixture("read-only");
  await assert.rejects(
    () =>
      reader.service.stageReserve({
        accessToken: "reader",
        householdId: "h1",
        input: {
          expectedStageId: null,
          draft,
          requestId: "reserve-stage-2",
        },
      }),
    GoalPolicyAuthorizationError,
  );
  assert.equal(reader.audit.length, 0);

  let membershipChecks = 0;
  let stageCalls = 0;
  const changingMembership = createGoalPolicyService({
    verifier: { authenticate: async (token) => ({ issuer: "https://issuer", subject: token }) },
    store: {
      getMembership: () =>
        ++membershipChecks === 1
          ? { householdId: "h1", role: "owner" as const }
          : { householdId: "h1", role: "read-only" as const },
      latestSnapshot: () => null,
      pendingReserveReview: () => null,
      stageReserve: () => {
        stageCalls++;
        return { pending: null, replayed: false };
      },
      saveSnapshot: () => {
        throw new Error("unused");
      },
      transaction: <T>(work: () => T) => work(),
      insertAudit: () => {
        throw new Error("must not audit revoked owner");
      },
    },
  });
  await assert.rejects(
    () =>
      changingMembership.stageReserve({
        accessToken: "owner-subject",
        householdId: "h1",
        input: {
          expectedStageId: null,
          draft,
          requestId: "reserve-stage-3",
        },
      }),
    GoalPolicyAuthorizationError,
  );
  assert.equal(stageCalls, 0);
});

test("rejects null nested entries, nested extras, and oversized arrays before persistence", async () => {
  const owner = fixture();
  await assert.rejects(
    () =>
      owner.service.save({
        accessToken: "owner",
        householdId: "h1",
        input: input({ goals: [null] }),
      }),
    /Goal must be an object/,
  );
  await assert.rejects(
    () =>
      owner.service.save({
        accessToken: "owner",
        householdId: "h1",
        input: input({ goals: [{ ...input().goals[0]!, extra: "secret" }] }),
      }),
    /unsupported fields/,
  );
  await assert.rejects(
    () =>
      owner.service.save({
        accessToken: "owner",
        householdId: "h1",
        input: input({ goals: Array.from({ length: 33 }, () => input().goals[0]) }),
      }),
    /at most 32/,
  );
});

test("real SQLite transaction rolls back audit failure and does not audit replay", async () => {
  const database = new DatabaseSync(":memory:");
  database.exec(
    "PRAGMA foreign_keys=ON; CREATE TABLE households(id TEXT PRIMARY KEY); INSERT INTO households VALUES ('h1');",
  );
  database.exec(GOAL_POLICY_MIGRATION_SQL);
  database.exec(
    "CREATE TABLE audit_events (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, created_at TEXT, actor_issuer TEXT, actor_subject TEXT);",
  );
  const repository = new GoalPolicyStore(database);
  let failAudit = false;
  const store = {
    getMembership: () => ({ householdId: "h1", role: "owner" as const }),
    latestSnapshot: (householdId: string) => repository.latestSnapshot(householdId),
    pendingReserveReview: (householdId: string) => repository.pendingReserveReview(householdId),
    stageReserve: (value: Parameters<GoalPolicyStore["stageReserve"]>[0]) =>
      repository.stageReserve(value),
    saveSnapshot: (value: Parameters<GoalPolicyStore["saveSnapshot"]>[0]) =>
      repository.saveSnapshot(value),
    transaction<T>(work: () => T): T {
      database.exec("BEGIN IMMEDIATE");
      try {
        const result = work();
        database.exec("COMMIT");
        return result;
      } catch (error) {
        if (database.isTransaction) database.exec("ROLLBACK");
        throw error;
      }
    },
    insertAudit(
      _householdId: string,
      _action: string,
      _entityType: string,
      entityId: string,
      _createdAt?: string,
      actor?: { issuer: string; subject: string },
    ) {
      if (failAudit) throw new Error("synthetic audit failure");
      database
        .prepare(
          "INSERT INTO audit_events (id, household_id, action, entity_type, entity_id, created_at, actor_issuer, actor_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          randomUUID(),
          "h1",
          "goal-policy.save",
          "goal-policy-snapshot",
          entityId,
          new Date().toISOString(),
          actor?.issuer ?? null,
          actor?.subject ?? null,
        );
    },
  };
  const service = createGoalPolicyService({
    verifier: { authenticate: async (token) => ({ issuer: "https://issuer", subject: token }) },
    store,
  });
  await service.save({
    accessToken: "owner",
    householdId: "h1",
    input: input({ requestId: "real-1" }),
  });
  assert.equal(
    (database.prepare("SELECT COUNT(*) AS count FROM audit_events").get() as { count: number })
      .count,
    1,
  );
  await service.save({
    accessToken: "owner",
    householdId: "h1",
    input: input({ requestId: "real-1" }),
  });
  assert.equal(
    (database.prepare("SELECT COUNT(*) AS count FROM audit_events").get() as { count: number })
      .count,
    1,
  );
  failAudit = true;
  await assert.rejects(
    () =>
      service.save({
        accessToken: "owner",
        householdId: "h1",
        input: input({ requestId: "real-2", expectedRevision: 1 }),
      }),
    /synthetic audit failure/,
  );
  assert.equal(repository.latestSnapshot("h1")?.revision, 1);
});

test("owner removal at the commit boundary prevents saving or auditing", async () => {
  let role: "owner" | "read-only" = "owner";
  let writes = 0;
  const service = createGoalPolicyService({
    verifier: { authenticate: async () => ({ issuer: "https://issuer", subject: "owner" }) },
    store: {
      getMembership: () => ({ householdId: "h1", role }),
      latestSnapshot: () => null,
      pendingReserveReview: () => null,
      stageReserve: () => {
        writes++;
        throw new Error("Must not stage");
      },
      transaction: <T>(work: () => T) => {
        role = "read-only";
        return work();
      },
      saveSnapshot: () => {
        writes++;
        throw new Error("Must not write");
      },
      insertAudit: () => {
        writes++;
      },
    },
  });
  await assert.rejects(
    service.save({ accessToken: "owner", householdId: "h1", input: input() }),
    GoalPolicyAuthorizationError,
  );
  assert.equal(writes, 0);
});
