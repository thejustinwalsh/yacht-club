import { migrations } from "./migrations.ts";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { AgentGrantConflictError } from "./agent-grants.ts";
import { openStorage } from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const base = {
  id: "grant-a",
  agentId: "patch-agent",
  householdId: "household-a",
  issuer: actor.issuer,
  subject: actor.subject,
  capabilities: ["read"] as const,
  expiresAt: "2027-01-01T00:00:00.000Z",
  createdAt: "2026-09-30T00:00:00.000Z",
  actor,
};

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-agent-grants-"));
  const storage = openStorage({ path: join(directory, "household.sqlite") });
  storage.createHousehold({ id: "household-a", name: "Synthetic household" });
  return {
    directory,
    storage,
    cleanup() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

test("persists, reopens, revokes, and audits an agent grant", () => {
  const f = fixture();
  try {
    const grants = f.storage.agentGrants();
    const created = grants.create(base);
    assert.equal(created.id, base.id);
    assert.deepEqual(created.capabilities, ["read"]);
    assert.equal(created.revokedAt, null);
    assert.equal(created.expiresAt?.toISOString(), base.expiresAt);
    assert.equal(
      f.storage
        .forHousehold(base.householdId)
        .listAuditEvents()
        .filter((event) => event.entityType === "agent_grant").length,
      1,
    );

    const replayed = grants.create(base);
    assert.deepEqual(replayed, created);
    assert.equal(
      f.storage
        .forHousehold(base.householdId)
        .listAuditEvents()
        .filter((event) => event.entityType === "agent_grant").length,
      1,
    );

    const revoked = grants.revoke({
      id: base.id,
      householdId: base.householdId,
      revokedAt: "2026-10-01T00:00:00.000Z",
      actor,
    });
    assert.equal(revoked.revokedAt?.toISOString(), "2026-10-01T00:00:00.000Z");
    assert.equal(
      f.storage
        .forHousehold(base.householdId)
        .listAuditEvents()
        .filter((event) => event.entityType === "agent_grant").length,
      2,
    );
    assert.equal(grants.list(base.householdId).length, 1);

    f.storage.close();
    const reopened = openStorage({
      path: join(f.directory, "household.sqlite"),
    });
    try {
      const persisted = reopened.agentGrants().get(base.id);
      assert.equal(persisted?.revokedAt?.toISOString(), "2026-10-01T00:00:00.000Z");
      assert.deepEqual(
        reopened.migrationVersions(),
        migrations.map((migration) => migration.version),
      );
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("rejects changed permanent grant payloads and immutable revocation changes", () => {
  const f = fixture();
  try {
    const grants = f.storage.agentGrants();
    grants.create({ ...base, expiresAt: null });
    f.storage.createHousehold({ id: "household-b", name: "Other household" });
    assert.throws(
      () =>
        grants.revoke({
          id: base.id,
          householdId: "household-b",
          revokedAt: "2026-10-01T00:00:00.000Z",
          actor,
        }),
      /Agent grant was not found/,
    );
    assert.throws(
      () =>
        grants.revoke({
          id: "missing-grant",
          householdId: base.householdId,
          revokedAt: "2026-10-01T00:00:00.000Z",
          actor,
        }),
      /Agent grant was not found/,
    );
    assert.throws(
      () => grants.create({ ...base, capabilities: ["budget:write"] }),
      AgentGrantConflictError,
    );
    grants.revoke({
      id: base.id,
      householdId: base.householdId,
      revokedAt: "2026-10-01T00:00:00.000Z",
      actor,
    });
    assert.throws(
      () =>
        grants.revoke({
          id: base.id,
          householdId: base.householdId,
          revokedAt: "2026-10-02T00:00:00.000Z",
          actor,
        }),
      AgentGrantConflictError,
    );
  } finally {
    f.cleanup();
  }
});

test("rolls back a grant when its audit cannot be written", () => {
  const f = fixture();
  try {
    const database = new DatabaseSync(join(f.directory, "household.sqlite"));
    try {
      database.exec(`
        CREATE TRIGGER reject_agent_grant_audit
        BEFORE INSERT ON audit_events
        WHEN NEW.action = 'agent-grant.created'
        BEGIN SELECT RAISE(ABORT, 'synthetic grant audit failure'); END;
      `);
    } finally {
      database.close();
    }
    assert.throws(() => f.storage.agentGrants().create(base), /synthetic grant audit failure/);
    assert.equal(f.storage.agentGrants().get(base.id), null);
  } finally {
    f.cleanup();
  }
});

test("fails closed on malformed persisted grant rows", () => {
  const f = fixture();
  try {
    f.storage.agentGrants().create(base);
    const database = new DatabaseSync(join(f.directory, "household.sqlite"));
    try {
      database
        .prepare("UPDATE agent_grants SET capabilities_json = ? WHERE id = ?")
        .run('["unknown"]', base.id);
    } finally {
      database.close();
    }
    assert.throws(() => f.storage.agentGrants().get(base.id), /Malformed agent grant capabilities/);
  } finally {
    f.cleanup();
  }
});

test("persists optional agent provenance alongside the verified human actor", () => {
  const f = fixture();
  try {
    const provenanceActor = {
      ...actor,
      agentId: "patch-agent",
      grantId: "grant-a",
      credentialId: "credential-a",
    };
    f.storage.agentGrants().create({ ...base, actor: provenanceActor });
    const event = f.storage
      .forHousehold(base.householdId)
      .listAuditEvents()
      .find((value) => value.entityType === "agent_grant");
    assert.deepEqual(event?.actor, provenanceActor);
  } finally {
    f.cleanup();
  }
});

test("fails closed on partial persisted agent provenance", () => {
  const f = fixture();
  try {
    f.storage.agentGrants().create({
      ...base,
      actor: { ...actor, agentId: "patch-agent", grantId: "grant-a", credentialId: "credential-a" },
    });
    const database = new DatabaseSync(join(f.directory, "household.sqlite"));
    try {
      database
        .prepare("UPDATE audit_events SET actor_grant_id = NULL WHERE entity_type = 'agent_grant'")
        .run();
    } finally {
      database.close();
    }
    assert.throws(
      () => f.storage.forHousehold(base.householdId).listAuditEvents(),
      /Persisted audit agent provenance is incomplete/,
    );
  } finally {
    f.cleanup();
  }
});

test("rejects ISO-shaped dates that roll into a different calendar date", () => {
  const f = fixture();
  try {
    assert.throws(
      () => f.storage.agentGrants().create({ ...base, createdAt: "2026-02-30T00:00:00.000Z" }),
      /canonical UTC/,
    );
    assert.equal(f.storage.agentGrants().get(base.id), null);
  } finally {
    f.cleanup();
  }
});
