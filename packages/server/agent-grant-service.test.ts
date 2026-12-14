import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openStorage } from "../storage/index.ts";
import {
  AgentGrantAuthorizationError,
  AgentGrantConflictError,
  createAgentGrantService,
} from "./agent-grant-service.ts";

const owner = { issuer: "https://access.example.test", subject: "owner" };
const editor = { issuer: owner.issuer, subject: "editor" };
const reader = { issuer: owner.issuer, subject: "reader" };

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-agent-grant-service-"));
  const storage = openStorage({ path: join(directory, "household.sqlite") });
  storage.createHousehold({ id: "household-a", name: "Synthetic household" });
  for (const [subject, role] of [
    [owner.subject, "owner"],
    [editor.subject, "editor"],
    [reader.subject, "read-only"],
  ] as const) {
    storage.bootstrapMembership({
      householdId: "household-a",
      issuer: owner.issuer,
      subject,
      role,
      actor: owner,
    });
  }
  const identities = new Map([
    ["owner-token", owner],
    ["editor-token", editor],
    ["reader-token", reader],
  ]);
  const service = createAgentGrantService({
    verifier: {
      async authenticate(token) {
        const identity = identities.get(token);
        if (!identity) throw new Error("invalid token");
        return identity;
      },
    },
    storage,
    now: () => "2026-09-30T00:00:00.000Z",
  });
  return {
    storage,
    service,
    cleanup() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

const readGrant = {
  accessToken: "owner-token",
  householdId: "household-a",
  id: "grant-a",
  agentId: "patch-agent",
  principal: reader,
  capabilities: ["read"] as const,
  expiresAt: "2027-01-01T00:00:00.000Z",
};

test("owner creates, lists, revokes, and safely replays a grant", async () => {
  const f = fixture();
  try {
    const created = await f.service.create(readGrant);
    assert.equal(created.revokedAt, null);
    assert.equal(
      (await f.service.list({ accessToken: "owner-token", householdId: "household-a" })).length,
      1,
    );
    const revoked = await f.service.revoke({
      accessToken: "owner-token",
      householdId: "household-a",
      id: created.id,
    });
    assert.equal(revoked.revokedAt?.toISOString(), "2026-09-30T00:00:00.000Z");
    const replayed = await f.service.create(readGrant);
    assert.equal(replayed.revokedAt?.toISOString(), revoked.revokedAt?.toISOString());
    const repeated = await f.service.revoke({
      accessToken: "owner-token",
      householdId: "household-a",
      id: created.id,
    });
    assert.equal(repeated.revokedAt?.toISOString(), revoked.revokedAt?.toISOString());
  } finally {
    f.cleanup();
  }
});

test("management is owner-only and target membership narrows capabilities", async () => {
  const f = fixture();
  try {
    await assert.rejects(
      () => f.service.create({ ...readGrant, accessToken: "editor-token" }),
      AgentGrantAuthorizationError,
    );
    await assert.rejects(
      () => f.service.create({ ...readGrant, capabilities: ["budget:write"] }),
      AgentGrantAuthorizationError,
    );
    await assert.rejects(
      () =>
        f.service.create({ ...readGrant, principal: { issuer: owner.issuer, subject: "missing" } }),
      AgentGrantAuthorizationError,
    );
    await assert.rejects(
      () => f.service.list({ accessToken: "reader-token", householdId: "household-a" }),
      AgentGrantAuthorizationError,
    );
    await assert.rejects(
      () =>
        f.service.revoke({
          accessToken: "editor-token",
          householdId: "household-a",
          id: "missing",
        }),
      AgentGrantAuthorizationError,
    );
  } finally {
    f.cleanup();
  }
});

test("changed replay payloads conflict and request fields are snapshotted before authentication", async () => {
  const f = fixture();
  try {
    await f.service.create(readGrant);
    await assert.rejects(
      () => f.service.create({ ...readGrant, expiresAt: "2027-02-01T00:00:00.000Z" }),
      AgentGrantConflictError,
    );
    const mutable = {
      ...readGrant,
      id: "grant-b",
      capabilities: ["read"] as ("read" | "budget:write")[],
    };
    const delayed = createAgentGrantService({
      verifier: {
        async authenticate() {
          mutable.capabilities[0] = "budget:write";
          return owner;
        },
      },
      storage: f.storage,
      now: () => "2026-09-30T00:00:00.000Z",
    });
    const created = await delayed.create(mutable);
    assert.deepEqual(created.capabilities, ["read"]);
  } finally {
    f.cleanup();
  }
});
