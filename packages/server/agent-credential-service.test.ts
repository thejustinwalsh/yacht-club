import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  AgentCredentialAuthenticationError,
  agentCredentialDigest,
  createAgentCredentialAuthenticator,
} from "../security/agent-credential.ts";
import { AgentGrantAuthorizationError, createAgentGrantService } from "./agent-grant-service.ts";
import { createAgentCredentialService } from "./agent-credential-service.ts";
import { AgentCredentialAuthorizationError } from "./agent-credential-service.ts";
import { createAgentPlanService } from "./agent-plan-service.ts";
import { openStorage } from "../storage/index.ts";

const owner = { issuer: "https://access.example.test", subject: "owner" };
const editor = { issuer: owner.issuer, subject: "editor" };
const reader = { issuer: owner.issuer, subject: "reader" };
const now = new Date("2026-09-30T00:00:00.000Z");

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-agent-credential-service-"));
  const storage = openStorage({ path: join(directory, "household.sqlite") });
  for (const householdId of ["household-a", "household-b"]) {
    storage.createHousehold({ id: householdId, name: `Synthetic ${householdId}` });
  }
  for (const [householdId, subject, role] of [
    ["household-a", owner.subject, "owner"],
    ["household-a", editor.subject, "editor"],
    ["household-a", reader.subject, "read-only"],
    ["household-b", owner.subject, "owner"],
  ] as const) {
    storage.bootstrapMembership({ householdId, issuer: owner.issuer, subject, role, actor: owner });
  }
  const identities = new Map([
    ["owner-token", owner],
    ["editor-token", editor],
    ["reader-token", reader],
  ]);
  const verifier = {
    async authenticate(token: string) {
      const identity = identities.get(token);
      if (!identity) throw new Error("invalid Access token");
      return identity;
    },
  };
  const grantService = createAgentGrantService({ verifier, storage, now: () => now.toISOString() });
  const credentialService = createAgentCredentialService({
    verifier,
    storage,
    now: () => new Date(now),
  });
  return {
    directory,
    storage,
    grantService,
    credentialService,
    verifier,
    cleanup() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

async function createGrant(
  fixtureValue: ReturnType<typeof fixture>,
  input: Partial<{
    id: string;
    householdId: string;
    agentId: string;
    principal: typeof reader;
    expiresAt: string | null;
  }> = {},
) {
  return fixtureValue.grantService.create({
    accessToken: "owner-token",
    householdId: input.householdId ?? "household-a",
    id: input.id ?? "grant-reader",
    agentId: input.agentId ?? "patch-agent",
    principal: input.principal ?? reader,
    capabilities: ["read"],
    expiresAt: input.expiresAt ?? null,
  });
}

test("owner issuance returns the raw token once and stores only its digest and audit metadata", async () => {
  const f = fixture();
  try {
    const grant = await createGrant(f);
    const issued = await f.credentialService.issue({
      accessToken: "owner-token",
      householdId: "household-a",
      grantId: grant.id,
    });
    assert.match(issued.token, /^yca_[A-Za-z0-9_-]{43}$/);
    assert.equal(
      f.storage.agentCredentials().getByDigest(agentCredentialDigest(issued.token))?.grantId,
      grant.id,
    );
    const audits = f.storage
      .forHousehold("household-a")
      .listAuditEvents()
      .filter((event) => event.action === "agent-credential.created");
    assert.equal(audits.length, 1);
    assert.equal(JSON.stringify(audits).includes(issued.token), false);
    assert.equal(
      JSON.stringify(
        f.storage.agentCredentials().getByDigest(agentCredentialDigest(issued.token)),
      ).includes(issued.token),
      false,
    );
  } finally {
    f.cleanup();
  }
});

test("individual revoke is owner-scoped, repeat-safe, and immediately rejects the token", async () => {
  const f = fixture();
  try {
    const grant = await createGrant(f);
    const issued = await f.credentialService.issue({
      accessToken: "owner-token",
      householdId: "household-a",
      grantId: grant.id,
    });
    const request = {
      accessToken: "owner-token",
      householdId: "household-a",
      credentialId: issued.credentialId,
    };
    await assert.rejects(f.credentialService.revoke({ ...request, accessToken: "reader-token" }));
    const original = await f.credentialService.revoke(request);
    assert.deepEqual(await f.credentialService.revoke(request), original);
    const authenticator = createAgentCredentialAuthenticator({
      getByDigest: (digest) => f.storage.agentCredentials().getByDigest(digest),
      getGrant: (id) => f.storage.agentGrants().get(id),
    });
    await assert.rejects(authenticator.authenticate(issued.token));
    assert.equal(
      f.storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "agent-credential.revoked").length,
      1,
    );
  } finally {
    f.cleanup();
  }
});

test("only an owner may issue, and expired, revoked, or cross-household grants are denied", async () => {
  const f = fixture();
  try {
    const active = await createGrant(f);
    await assert.rejects(
      f.credentialService.issue({
        accessToken: "editor-token",
        householdId: "household-a",
        grantId: active.id,
      }),
      AgentGrantAuthorizationError,
    );
    await assert.rejects(
      f.credentialService.issue({
        accessToken: "reader-token",
        householdId: "household-a",
        grantId: active.id,
      }),
      AgentGrantAuthorizationError,
    );
    const expired = f.storage.agentGrants().create({
      id: "grant-expired",
      agentId: "patch-agent",
      householdId: "household-a",
      issuer: owner.issuer,
      subject: reader.subject,
      capabilities: ["read"],
      expiresAt: "2026-09-29T23:59:59.000Z",
      createdAt: "2026-09-01T00:00:00.000Z",
      actor: owner,
    });
    await assert.rejects(
      f.credentialService.issue({
        accessToken: "owner-token",
        householdId: "household-a",
        grantId: expired.id,
      }),
      AgentGrantAuthorizationError,
    );
    const revoked = await createGrant(f, { id: "grant-revoked" });
    f.storage.agentGrants().revoke({
      id: revoked.id,
      householdId: "household-a",
      revokedAt: now.toISOString(),
      actor: owner,
    });
    await assert.rejects(
      f.credentialService.issue({
        accessToken: "owner-token",
        householdId: "household-a",
        grantId: revoked.id,
      }),
      AgentGrantAuthorizationError,
    );
    const other = await createGrant(f, {
      id: "grant-other",
      householdId: "household-b",
      principal: owner,
    });
    await assert.rejects(
      f.credentialService.issue({
        accessToken: "owner-token",
        householdId: "household-a",
        grantId: other.id,
      }),
      AgentGrantAuthorizationError,
    );
  } finally {
    f.cleanup();
  }
});

test("audit failure rolls back credential creation and leaves no secret or digest row", async () => {
  const f = fixture();
  try {
    const grant = await createGrant(f, { id: "grant-rollback" });
    const raw = new DatabaseSync(join(f.directory, "household.sqlite"));
    try {
      raw.exec(`
        CREATE TRIGGER reject_agent_credential_audit
        BEFORE INSERT ON audit_events
        WHEN NEW.action = 'agent-credential.created'
        BEGIN SELECT RAISE(ABORT, 'synthetic credential audit failure'); END;
      `);
    } finally {
      raw.close();
    }
    await assert.rejects(
      f.credentialService.issue({
        accessToken: "owner-token",
        householdId: "household-a",
        grantId: grant.id,
      }),
      /synthetic credential audit failure/,
    );
    const rows = new DatabaseSync(join(f.directory, "household.sqlite"));
    try {
      const count = rows
        .prepare("SELECT COUNT(*) AS count FROM agent_credentials WHERE grant_id = ?")
        .get(grant.id) as { count: number };
      assert.equal(count.count, 0);
    } finally {
      rows.close();
    }
  } finally {
    f.cleanup();
  }
});

test("issued credential authenticates as its exact grant and can answer a plan fact", async () => {
  const f = fixture();
  try {
    const grant = await createGrant(f, { id: "grant-roundtrip" });
    const issued = await f.credentialService.issue({
      accessToken: "owner-token",
      householdId: "household-a",
      grantId: grant.id,
    });
    const authenticator = createAgentCredentialAuthenticator({
      getByDigest: (digest) => f.storage.agentCredentials().getByDigest(digest),
      getGrant: (id) => f.storage.agentGrants().get(id),
    });
    const identity = await authenticator.authenticate(issued.token);
    assert.deepEqual(identity, {
      identity: reader,
      householdId: "household-a",
      agentId: "patch-agent",
      grantId: grant.id,
    });
    const plan = createAgentPlanService({
      agentAuthenticator: authenticator,
      lookups: {
        findMembership: async ({ identity, householdId }) =>
          f.storage.getMembership({ ...identity, householdId }),
        findAgentGrant: async (id) => f.storage.agentGrants().get(id),
      },
      getHouseholdPlan: (householdId) => f.storage.getHouseholdPlan(householdId),
      getCurrentPaycheckAllocation: () => null,
      now: () => now,
    });
    const answer = await plan.answer({
      accessToken: issued.token,
      householdId: "household-a",
      agentId: "patch-agent",
      grantId: grant.id,
      intent: "summary",
    });
    assert.match(answer.text, /saved plan|no saved plan/i);
    await assert.rejects(
      authenticator.authenticate("yca_" + "A".repeat(43)),
      AgentCredentialAuthenticationError,
    );
  } finally {
    f.cleanup();
  }
});

test("owner inventory is grant-scoped, paginated, and never exposes credential secrets", async () => {
  const f = fixture();
  try {
    const grant = await createGrant(f, { id: "grant-inventory" });
    for (let index = 0; index < 101; index++) {
      await f.credentialService.issue({
        accessToken: "owner-token",
        householdId: "household-a",
        grantId: grant.id,
      });
    }
    const first = await f.credentialService.list({
      accessToken: "owner-token",
      householdId: "household-a",
      grantId: grant.id,
    });
    assert.equal(first.credentials.length, 100);
    assert.ok(first.nextCursor);
    assert.equal("tokenDigest" in first.credentials[0]!, false);
    const second = await f.credentialService.list({
      accessToken: "owner-token",
      householdId: "household-a",
      grantId: grant.id,
      cursor: first.nextCursor!,
    });
    assert.equal(second.credentials.length, 1);
    await assert.rejects(
      f.credentialService.list({
        accessToken: "editor-token",
        householdId: "household-a",
        grantId: grant.id,
      }),
      AgentCredentialAuthorizationError,
    );
    await assert.rejects(
      f.credentialService.list({
        accessToken: "reader-token",
        householdId: "household-a",
        grantId: grant.id,
      }),
      AgentCredentialAuthorizationError,
    );
    await assert.rejects(
      f.credentialService.list({
        accessToken: "owner-token",
        householdId: "household-a",
        grantId: "grant-missing",
      }),
      AgentCredentialAuthorizationError,
    );
  } finally {
    f.cleanup();
  }
});
