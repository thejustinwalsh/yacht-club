import assert from "node:assert/strict";
import test from "node:test";

import { generateAgentCredential } from "./agent-credential.ts";
import {
  AgentWriteAuthorizationError,
  authorizeAgentWrite,
  type AgentWriteAuthorizationLookups,
} from "./agent-write-authorization.ts";
import type { AgentGrant } from "./access.ts";

const now = new Date("2028-01-01T00:00:00.000Z");

function fixture(overrides: Partial<AgentGrant> = {}) {
  const credential = generateAgentCredential();
  const grant: AgentGrant = {
    id: "grant-a",
    agentId: "patch-agent",
    householdId: "household-a",
    issuer: "https://access.example.test",
    subject: "owner-a",
    capabilities: ["budget:write"],
    revokedAt: null,
    expiresAt: new Date("2028-02-01T00:00:00.000Z"),
    ...overrides,
  };
  const lookups: AgentWriteAuthorizationLookups = {
    getByDigest: () => ({ id: credential.id, grantId: grant.id, revokedAt: null }),
    getGrant: (id) => (id === grant.id ? grant : null),
    getMembership: ({ issuer, subject, householdId }) =>
      issuer === grant.issuer && subject === grant.subject && householdId === grant.householdId
        ? { householdId, role: "owner" }
        : null,
  };
  return { credential, grant, lookups };
}

test("authorizes a current credential inside a write transaction", () => {
  const { credential, grant, lookups } = fixture();
  const result = authorizeAgentWrite({
    token: credential.token,
    householdId: grant.householdId,
    capability: "budget:write",
    now,
    lookups,
  });
  assert.deepEqual(result, {
    identity: { issuer: grant.issuer, subject: grant.subject },
    agentId: grant.agentId,
    grantId: grant.id,
    credentialId: credential.id,
    role: "owner",
  });
});

test("denies read-only membership and insufficient capabilities", () => {
  const fixtureValue = fixture();
  const readOnly: AgentWriteAuthorizationLookups = {
    ...fixtureValue.lookups,
    getMembership: () => ({ householdId: "household-a", role: "read-only" }),
  };
  assert.throws(
    () =>
      authorizeAgentWrite({
        token: fixtureValue.credential.token,
        householdId: "household-a",
        capability: "budget:write",
        now,
        lookups: readOnly,
      }),
    AgentWriteAuthorizationError,
  );

  const readOnlyCapability = fixture({ capabilities: ["read"] });
  assert.throws(
    () =>
      authorizeAgentWrite({
        token: readOnlyCapability.credential.token,
        householdId: "household-a",
        capability: "budget:write",
        now,
        lookups: readOnlyCapability.lookups,
      }),
    AgentWriteAuthorizationError,
  );
});

test("denies wrong household, revoked credential, revoked grant, and expiry", () => {
  const wrongHousehold = fixture();
  assert.throws(
    () =>
      authorizeAgentWrite({
        token: wrongHousehold.credential.token,
        householdId: "household-b",
        capability: "budget:write",
        now,
        lookups: wrongHousehold.lookups,
      }),
    AgentWriteAuthorizationError,
  );

  const revokedCredential = fixture();
  assert.throws(
    () =>
      authorizeAgentWrite({
        token: revokedCredential.credential.token,
        householdId: "household-a",
        capability: "budget:write",
        now,
        lookups: {
          ...revokedCredential.lookups,
          getByDigest: () => ({
            id: "credential-a",
            grantId: "grant-a",
            revokedAt: now.toISOString(),
          }),
        },
      }),
    AgentWriteAuthorizationError,
  );

  const revokedGrant = fixture({ revokedAt: now });
  assert.throws(
    () =>
      authorizeAgentWrite({
        token: revokedGrant.credential.token,
        householdId: "household-a",
        capability: "budget:write",
        now,
        lookups: revokedGrant.lookups,
      }),
    AgentWriteAuthorizationError,
  );

  const expiredGrant = fixture({ expiresAt: new Date("2027-12-31T23:59:59.000Z") });
  assert.throws(
    () =>
      authorizeAgentWrite({
        token: expiredGrant.credential.token,
        householdId: "household-a",
        capability: "budget:write",
        now,
        lookups: expiredGrant.lookups,
      }),
    AgentWriteAuthorizationError,
  );
});

test("denies a credential whose grant lookup returns a different grant", () => {
  const fixtureValue = fixture();
  assert.throws(
    () =>
      authorizeAgentWrite({
        token: fixtureValue.credential.token,
        householdId: "household-a",
        capability: "budget:write",
        now,
        lookups: {
          ...fixtureValue.lookups,
          getGrant: () => ({ ...fixtureValue.grant, id: "other-grant" }),
        },
      }),
    AgentWriteAuthorizationError,
  );
});

test("sanitizes malformed tokens and lookup failures", () => {
  const fixtureValue = fixture();
  const digest = "private-digest";
  assert.throws(
    () =>
      authorizeAgentWrite({
        token: "private-token",
        householdId: "household-a",
        capability: "budget:write",
        now,
        lookups: {
          ...fixtureValue.lookups,
          getByDigest: (value) => {
            assert.notEqual(value, digest);
            throw new Error("database detail");
          },
        },
      }),
    (error: unknown) => {
      assert.ok(error instanceof AgentWriteAuthorizationError);
      assert.equal(error.message, "Agent write access denied.");
      assert.equal(error.message.includes("private"), false);
      return true;
    },
  );

  assert.throws(
    () =>
      authorizeAgentWrite({
        token: fixtureValue.credential.token,
        householdId: "household-a",
        capability: "budget:write",
        now,
        lookups: {
          ...fixtureValue.lookups,
          getByDigest: () => {
            throw new Error("database detail");
          },
        },
      }),
    (error: unknown) => {
      assert.ok(error instanceof AgentWriteAuthorizationError);
      assert.equal(error.message, "Agent write access denied.");
      return true;
    },
  );
});
