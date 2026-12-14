import { migrations } from "./migrations.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createGoalPolicyService } from "../server/goal-policy-service.ts";
import { openStorage } from "./index.ts";

const identity = {
  issuer: "https://access.example.test",
  subject: "owner",
};

function input(requestId: string, expectedRevision = 0) {
  return {
    requestId,
    expectedRevision,
    asOfOn: "2026-09-30",
    goals: [
      {
        id: "mortgage",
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
        goalId: "mortgage",
        alreadyAllocatedToGoal: { currency: "USD", minor: "1000" },
        protectedReserveShortfall: { currency: "USD", minor: "2000" },
        allocationSource: "synthetic allocation",
        reserveSource: "synthetic reserve",
      },
    ],
  };
}

test("goal policy facade persists, replays, audits, rolls back, and reopens", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-goal-policy-"));
  const path = join(directory, "ledger.sqlite");
  try {
    const storage = openStorage({ path });
    const raw = storage as unknown as {
      queryAll(sql: string, ...parameters: unknown[]): readonly Record<string, unknown>[];
      run(sql: string, ...parameters: unknown[]): number;
    };
    storage.createHousehold({ id: "household-a", name: "Synthetic household" });
    storage.bootstrapMembership({
      householdId: "household-a",
      ...identity,
      role: "owner",
      actor: identity,
    });
    assert.deepEqual(
      storage.migrationVersions(),
      migrations.map((migration) => migration.version),
    );
    const service = createGoalPolicyService({
      verifier: {
        async authenticate(token) {
          if (token === "owner") return identity;
          throw new Error("unverified");
        },
      },
      store: storage.goalPolicies(),
    });

    const first = await service.save({
      accessToken: "owner",
      householdId: "household-a",
      input: input("goal-request-1"),
    });
    assert.equal(first.snapshot.revision, 1);
    assert.equal(
      raw.queryAll("SELECT * FROM audit_events WHERE action = 'goal-policy.save'").length,
      1,
    );

    const replay = await service.save({
      accessToken: "owner",
      householdId: "household-a",
      input: input("goal-request-1"),
    });
    assert.equal(replay.replayed, true);
    assert.equal(
      raw.queryAll("SELECT * FROM audit_events WHERE action = 'goal-policy.save'").length,
      1,
    );

    raw.run(`
      CREATE TRIGGER reject_goal_policy_audit
      BEFORE INSERT ON audit_events
      WHEN NEW.action = 'goal-policy.save'
      BEGIN SELECT RAISE(ABORT, 'goal audit rejected'); END
    `);
    await assert.rejects(
      service.save({
        accessToken: "owner",
        householdId: "household-a",
        input: input("goal-request-2", 1),
      }),
      /goal audit rejected/,
    );
    assert.equal(storage.goalPolicies().latestSnapshot("household-a")?.revision, 1);
    raw.run("DROP TRIGGER reject_goal_policy_audit");
    storage.close();

    const reopened = openStorage({ path });
    const second = await createGoalPolicyService({
      verifier: {
        async authenticate(token) {
          if (token === "owner") return identity;
          throw new Error("unverified");
        },
      },
      store: reopened.goalPolicies(),
    }).save({
      accessToken: "owner",
      householdId: "household-a",
      input: input("goal-request-2", 1),
    });
    assert.equal(second.snapshot.revision, 2);
    assert.deepEqual(reopened.goalPolicies().latestSnapshot("household-a"), second.snapshot);
    const reopenedRaw = reopened as unknown as {
      queryAll(sql: string, ...parameters: unknown[]): readonly Record<string, unknown>[];
    };
    assert.equal(
      reopenedRaw.queryAll("SELECT * FROM audit_events WHERE action = 'goal-policy.save'").length,
      2,
    );
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
