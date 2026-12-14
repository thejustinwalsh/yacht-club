import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { AgentWriteAuthorizationError } from "../security/agent-write-authorization.ts";
import { generateAgentCredential } from "../security/agent-credential.ts";
import { openStorage } from "../storage/index.ts";
import {
  GoalPolicyRequestConflictError,
  GoalPolicyRevisionConflictError,
} from "../storage/goal-policies.ts";
import { createAgentGoalPolicyService } from "./agent-goal-policy-service.ts";
import { GoalPolicyAuthorizationError } from "./goal-policy-service.ts";

const issuer = "https://access.example.test";
const now = "2026-09-30T00:00:00.000Z";

function policy(requestId: string, expectedRevision = 0, label = "Mortgage") {
  return {
    requestId,
    expectedRevision,
    asOfOn: "2026-09-30",
    goals: [
      {
        id: "mortgage",
        label,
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
        allocationSource: "synthetic",
        reserveSource: "synthetic",
      },
    ],
  };
}

type Fixture = ReturnType<typeof fixture>;
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-agent-goal-policy-"));
  const storage = openStorage({ path: join(directory, "synthetic.sqlite") });
  storage.createHousehold({ id: "household-a", name: "Synthetic A" });
  storage.createHousehold({ id: "household-b", name: "Synthetic B" });
  const members = [
    ["owner", "owner"],
    ["editor", "editor"],
    ["reader", "read-only"],
  ] as const;
  for (const [subject, role] of members) {
    storage.bootstrapMembership({
      householdId: "household-a",
      issuer,
      subject,
      role,
      actor: { issuer, subject },
    });
  }
  storage.bootstrapMembership({
    householdId: "household-b",
    issuer,
    subject: "other-owner",
    role: "owner",
    actor: { issuer, subject: "other-owner" },
  });

  const grants = new Map<string, { id: string; token: string; credentialId: string }>();
  const add = (
    key: string,
    subject: string,
    capabilities: ("read" | "budget:write")[],
    expiresAt: string | null,
    householdId = "household-a",
  ) => {
    const id = `grant-${key}`;
    storage.agentGrants().create({
      id,
      agentId: `agent-${key}`,
      householdId,
      issuer,
      subject,
      capabilities,
      expiresAt,
      createdAt: "2026-01-01T00:00:00.000Z",
      actor: { issuer, subject },
    });
    const credential = generateAgentCredential();
    storage.agentCredentials().create({
      id: credential.id,
      grantId: id,
      tokenDigest: credential.tokenDigest,
      createdAt: "2026-01-01T00:00:00.000Z",
      actor: {
        issuer,
        subject,
        agentId: `agent-${key}`,
        grantId: id,
        credentialId: credential.id,
      },
    });
    grants.set(key, { id, token: credential.token, credentialId: credential.id });
  };
  add("owner", "owner", ["read", "budget:write"], "2027-09-30T00:00:00.000Z");
  add("editor", "editor", ["read", "budget:write"], "2027-09-30T00:00:00.000Z");
  add("reader", "reader", ["read"], "2027-09-30T00:00:00.000Z");
  add("expired", "owner", ["read", "budget:write"], "2026-09-29T00:00:00.000Z");
  add("other", "other-owner", ["read", "budget:write"], "2027-09-30T00:00:00.000Z", "household-b");
  const service = createAgentGoalPolicyService({
    storage,
    householdId: "household-a",
    now: () => new Date(now),
  });
  return { directory, storage, service, grants };
}

function close(f: Fixture) {
  f.storage.close();
  rmSync(f.directory, { recursive: true, force: true });
}

function auditRows(f: Fixture) {
  const raw = f.storage as unknown as {
    queryAll(sql: string, ...parameters: unknown[]): readonly Record<string, unknown>[];
  };
  return raw.queryAll(
    "SELECT * FROM audit_events WHERE action = 'agent.goal-policy.save' ORDER BY id",
  );
}

test("owner save, replay, snapshot read, conflicts, and audit provenance", () => {
  const f = fixture();
  try {
    const owner = f.grants.get("owner")!;
    const first = f.service.save({ accessToken: owner.token, input: policy("request-1") });
    assert.equal(first.snapshot.revision, 1);
    assert.equal(first.replayed, false);
    assert.equal(auditRows(f).length, 1);
    assert.deepEqual(f.service.getSnapshot({ accessToken: owner.token }).snapshot, first.snapshot);
    const row = auditRows(f)[0];
    assert.equal(row.actor_agent_id, "agent-owner");
    assert.equal(row.actor_grant_id, owner.id);
    assert.equal(row.actor_credential_id, owner.credentialId);

    assert.equal(
      f.service.save({ accessToken: owner.token, input: policy("request-1") }).replayed,
      true,
    );
    assert.equal(auditRows(f).length, 1);
    const secondCredential = generateAgentCredential();
    f.storage
      .agentCredentials()
      .create({
        id: secondCredential.id,
        grantId: owner.id,
        tokenDigest: secondCredential.tokenDigest,
        createdAt: "2026-01-01T00:00:00.000Z",
        actor: {
          issuer,
          subject: "owner",
          agentId: "agent-owner",
          grantId: owner.id,
          credentialId: secondCredential.id,
        },
      });
    assert.equal(
      f.service.save({ accessToken: secondCredential.token, input: policy("request-1") }).replayed,
      true,
    );
    const otherGrant = "grant-owner-retry-scope";
    f.storage
      .agentGrants()
      .create({
        id: otherGrant,
        agentId: "agent-owner-retry",
        householdId: "household-a",
        issuer,
        subject: "owner",
        capabilities: ["read", "budget:write"],
        expiresAt: "2027-09-30T00:00:00.000Z",
        createdAt: "2026-01-01T00:00:00.000Z",
        actor: { issuer, subject: "owner" },
      });
    const otherCredential = generateAgentCredential();
    f.storage
      .agentCredentials()
      .create({
        id: otherCredential.id,
        grantId: otherGrant,
        tokenDigest: otherCredential.tokenDigest,
        createdAt: "2026-01-01T00:00:00.000Z",
        actor: {
          issuer,
          subject: "owner",
          agentId: "agent-owner-retry",
          grantId: otherGrant,
          credentialId: otherCredential.id,
        },
      });
    assert.throws(
      () => f.service.save({ accessToken: otherCredential.token, input: policy("request-1") }),
      GoalPolicyRequestConflictError,
    );
    assert.equal(auditRows(f).length, 1);
    assert.throws(
      () => f.service.save({ accessToken: owner.token, input: policy("request-1", 1, "Changed") }),
      GoalPolicyRequestConflictError,
    );
    assert.throws(
      () => f.service.save({ accessToken: owner.token, input: policy("request-2", 0) }),
      GoalPolicyRevisionConflictError,
    );
    assert.equal(auditRows(f).length, 1);
  } finally {
    close(f);
  }
});

test("goal policy writes require owner while reads allow a read-only grant", () => {
  const f = fixture();
  try {
    const editor = f.grants.get("editor")!;
    assert.throws(
      () => f.service.save({ accessToken: editor.token, input: policy("editor") }),
      GoalPolicyAuthorizationError,
    );
    assert.deepEqual(f.service.getSnapshot({ accessToken: f.grants.get("reader")!.token }), {
      snapshot: null,
    });
  } finally {
    close(f);
  }
});

test("expired, revoked, and wrong-household credentials fail closed", () => {
  const f = fixture();
  try {
    assert.throws(
      () => f.service.getSnapshot({ accessToken: f.grants.get("expired")!.token }),
      AgentWriteAuthorizationError,
    );
    const revoked = f.grants.get("owner")!;
    f.storage.agentCredentials().revoke({
      id: revoked.credentialId,
      householdId: "household-a",
      revokedAt: now,
      actor: { issuer, subject: "owner" },
    });
    assert.throws(
      () => f.service.save({ accessToken: revoked.token, input: policy("revoked") }),
      AgentWriteAuthorizationError,
    );
    assert.throws(
      () => f.service.getSnapshot({ accessToken: f.grants.get("other")!.token }),
      AgentWriteAuthorizationError,
    );
  } finally {
    close(f);
  }
});

test("audit failure rolls back the snapshot and permanent receipt", () => {
  const f = fixture();
  try {
    const raw = f.storage as unknown as {
      run(sql: string, ...parameters: unknown[]): number;
      queryAll(sql: string, ...parameters: unknown[]): readonly Record<string, unknown>[];
    };
    raw.run(
      `CREATE TRIGGER reject_agent_goal_audit BEFORE INSERT ON audit_events WHEN NEW.action = 'agent.goal-policy.save' BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END`,
    );
    assert.throws(
      () =>
        f.service.save({ accessToken: f.grants.get("owner")!.token, input: policy("rolled-back") }),
      /synthetic audit failure/,
    );
    assert.equal(f.storage.goalPolicies().latestSnapshot("household-a"), null);
    assert.equal(
      raw.queryAll("SELECT * FROM goal_policy_snapshots WHERE request_id = ?", "rolled-back")
        .length,
      0,
    );
  } finally {
    close(f);
  }
});

test("authorization is checked after a transaction wrapper revokes the credential", () => {
  const f = fixture();
  try {
    const owner = f.grants.get("owner")!;
    const wrapped = {
      transaction<T>(work: () => T): T {
        return f.storage.transaction(() => {
          f.storage.agentCredentials().revoke({
            id: owner.credentialId,
            householdId: "household-a",
            revokedAt: now,
            actor: { issuer, subject: "owner" },
          });
          return work();
        });
      },
      agentCredentials: () => f.storage.agentCredentials(),
      agentGrants: () => f.storage.agentGrants(),
      getMembership: (input: { householdId: string; issuer: string; subject: string }) =>
        f.storage.getMembership(input),
      goalPolicies: () => f.storage.goalPolicies(),
      insertAudit: (
        ...args: Parameters<ReturnType<typeof f.storage.goalPolicies>["insertAudit"]>
      ) => f.storage.goalPolicies().insertAudit(...args),
    };
    const guarded = createAgentGoalPolicyService({
      storage: wrapped,
      householdId: "household-a",
      now: () => new Date(now),
    });
    assert.throws(
      () => guarded.save({ accessToken: owner.token, input: policy("commit-check") }),
      AgentWriteAuthorizationError,
    );
    assert.equal(f.storage.goalPolicies().latestSnapshot("household-a"), null);
  } finally {
    close(f);
  }
});

test("authorization rechecks a membership downgrade performed at transaction entry", () => {
  const f = fixture();
  try {
    const owner = f.grants.get("owner")!;
    const raw = f.storage as unknown as { run(sql: string, ...parameters: unknown[]): number };
    const wrapped = {
      transaction<T>(work: () => T): T {
        return f.storage.transaction(() => {
          raw.run(
            "UPDATE household_memberships SET role = 'editor' WHERE household_id = ? AND issuer = ? AND subject = ?",
            "household-a",
            issuer,
            "owner",
          );
          return work();
        });
      },
      agentCredentials: () => f.storage.agentCredentials(),
      agentGrants: () => f.storage.agentGrants(),
      getMembership: (input: { householdId: string; issuer: string; subject: string }) =>
        f.storage.getMembership(input),
      goalPolicies: () => f.storage.goalPolicies(),
      insertAudit: (
        ...args: Parameters<ReturnType<typeof f.storage.goalPolicies>["insertAudit"]>
      ) => f.storage.goalPolicies().insertAudit(...args),
    };
    const guarded = createAgentGoalPolicyService({
      storage: wrapped,
      householdId: "household-a",
      now: () => new Date(now),
    });
    assert.throws(
      () => guarded.save({ accessToken: owner.token, input: policy("membership-downgrade") }),
      GoalPolicyAuthorizationError,
    );
    assert.equal(f.storage.goalPolicies().latestSnapshot("household-a"), null);
  } finally {
    close(f);
  }
});
