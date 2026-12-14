import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { AgentCredentialConflictError } from "./agent-credentials.ts";
import { openStorage } from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const digest = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const grant = {
  id: "grant-a",
  agentId: "patch-agent",
  householdId: "household-a",
  issuer: actor.issuer,
  subject: actor.subject,
  capabilities: ["read"] as const,
  expiresAt: null,
  createdAt: "2026-09-30T00:00:00.000Z",
  actor,
};

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-agent-credentials-"));
  const storage = openStorage({ path: join(directory, "household.sqlite") });
  storage.createHousehold({ id: "household-a", name: "Synthetic household" });
  storage.agentGrants().create(grant);
  return {
    directory,
    storage,
    cleanup() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

test("stores only a digest, reopens, and preserves first revocation", () => {
  const f = fixture();
  try {
    const credentials = f.storage.agentCredentials();
    const created = credentials.create({
      id: "credential-a",
      grantId: grant.id,
      tokenDigest: digest,
      createdAt: "2026-09-30T00:00:00.000Z",
      actor,
    });
    assert.equal(created.tokenDigest, digest);
    assert.equal(created.revokedAt, null);
    assert.deepEqual(
      credentials.create({
        id: "credential-a",
        grantId: grant.id,
        tokenDigest: digest,
        createdAt: "2026-09-30T00:00:00.000Z",
        actor,
      }),
      created,
    );
    const database = new DatabaseSync(join(f.directory, "household.sqlite"));
    try {
      const row = database
        .prepare("SELECT token_digest FROM agent_credentials WHERE id = ?")
        .get("credential-a") as { token_digest: string };
      assert.deepEqual(Object.keys(row), ["token_digest"]);
      assert.equal(row.token_digest, digest);
    } finally {
      database.close();
    }
    const revoked = credentials.revoke({
      id: "credential-a",
      householdId: grant.householdId,
      revokedAt: "2026-10-01T00:00:00.000Z",
      actor,
    });
    assert.equal(revoked.revokedAt, "2026-10-01T00:00:00.000Z");
    assert.equal(
      credentials.revoke({
        id: "credential-a",
        householdId: grant.householdId,
        revokedAt: "2026-11-01T00:00:00.000Z",
        actor,
      }).revokedAt,
      "2026-10-01T00:00:00.000Z",
    );
  } finally {
    f.cleanup();
  }
});

test("enforces digest uniqueness, grant scope, and atomic audit", () => {
  const f = fixture();
  try {
    const credentials = f.storage.agentCredentials();
    credentials.create({
      id: "credential-a",
      grantId: grant.id,
      tokenDigest: digest,
      createdAt: grant.createdAt,
      actor,
    });
    assert.deepEqual(credentials.getByDigest(digest)?.grantId, grant.id);
    assert.throws(
      () =>
        credentials.create({
          id: "credential-b",
          grantId: grant.id,
          tokenDigest: digest,
          createdAt: grant.createdAt,
          actor,
        }),
      AgentCredentialConflictError,
    );
    assert.throws(
      () =>
        credentials.revoke({
          id: "credential-a",
          householdId: "other-household",
          revokedAt: "2026-10-01T00:00:00.000Z",
          actor,
        }),
      /Agent credential was not found/,
    );
    const database = new DatabaseSync(join(f.directory, "household.sqlite"));
    try {
      database.exec(`
        CREATE TRIGGER reject_agent_credential_audit
        BEFORE INSERT ON audit_events
        WHEN NEW.action = 'agent-credential.created'
        BEGIN SELECT RAISE(ABORT, 'synthetic credential audit failure'); END;
      `);
    } finally {
      database.close();
    }
    assert.throws(
      () =>
        credentials.create({
          id: "credential-c",
          grantId: grant.id,
          tokenDigest: "c".repeat(64),
          createdAt: grant.createdAt,
          actor,
        }),
      /synthetic credential audit failure/,
    );
    assert.equal(
      credentials.getByDigest("fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210"),
      null,
    );
  } finally {
    f.cleanup();
  }
});

test("lists public metadata with deterministic bounded cursor pagination", () => {
  const f = fixture();
  try {
    const credentials = f.storage.agentCredentials();
    for (let index = 0; index < 101; index++) {
      const hex = index.toString(16).padStart(2, "0");
      credentials.create({
        id: `credential-${hex}`,
        grantId: grant.id,
        tokenDigest: `${hex.repeat(32)}`,
        createdAt: `2026-09-30T00:00:${String(index % 60).padStart(2, "0")}.000Z`,
        actor,
      });
    }
    const first = credentials.list({ householdId: grant.householdId, grantId: grant.id });
    assert.equal(first.credentials.length, 100);
    assert.ok(first.nextCursor);
    assert.equal("tokenDigest" in first.credentials[0]!, false);
    const second = credentials.list({
      householdId: grant.householdId,
      grantId: grant.id,
      cursor: first.nextCursor!,
    });
    assert.equal(second.credentials.length, 1);
    assert.equal(second.nextCursor, null);
    assert.notEqual(first.credentials[0]?.credentialId, second.credentials[0]?.credentialId);
  } finally {
    f.cleanup();
  }
});

test("rejects cursors and grants outside the requested scope", () => {
  const f = fixture();
  try {
    const grants = f.storage.agentGrants();
    grants.create({ ...grant, id: "grant-b", agentId: "other-agent" });
    const credentials = f.storage.agentCredentials();
    credentials.create({
      id: "credential-a",
      grantId: grant.id,
      tokenDigest: "abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd",
      createdAt: grant.createdAt,
      actor,
    });
    assert.throws(
      () =>
        credentials.list({
          householdId: grant.householdId,
          grantId: "grant-b",
          cursor: "credential-a",
        }),
      /Credential cursor was not found for this grant/,
    );
    f.storage.createHousehold({ id: "household-b", name: "Other household" });
    grants.create({ ...grant, id: "grant-c", householdId: "household-b", agentId: "other-agent" });
    assert.throws(
      () => credentials.list({ householdId: grant.householdId, grantId: "grant-c" }),
      /Agent grant was not found/,
    );
  } finally {
    f.cleanup();
  }
});

test("incomplete audit provenance rolls back credential creation", () => {
  const f = fixture();
  try {
    const before = f.storage.forHousehold("household-a").listAuditEvents().length;
    assert.throws(
      () =>
        f.storage.agentCredentials().create({
          id: "credential-incomplete",
          grantId: grant.id,
          tokenDigest: digest,
          createdAt: "2026-09-30T00:00:00.000Z",
          actor: { ...actor, agentId: grant.agentId, grantId: grant.id },
        }),
      /provenance must be complete/,
    );
    assert.equal(f.storage.agentCredentials().getByDigest(digest), null);
    assert.equal(f.storage.forHousehold("household-a").listAuditEvents().length, before);
  } finally {
    f.cleanup();
  }
});
