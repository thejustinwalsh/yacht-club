import assert from "node:assert/strict";
import test from "node:test";

import {
  AgentCredentialAuthenticationError,
  agentCredentialDigest,
  createAgentCredentialAuthenticator,
  generateAgentCredential,
} from "./agent-credential.ts";

const grant = {
  id: "grant-a",
  agentId: "patch-agent",
  householdId: "household-a",
  issuer: "https://access.example.test",
  subject: "reader-a",
  capabilities: ["read"] as const,
  revokedAt: null,
  expiresAt: null,
};

test("generates a 256-bit credential and stable SHA-256 digest without persisting the token", () => {
  const credential = generateAgentCredential();
  assert.match(credential.id, /^[0-9a-f-]{36}$/);
  assert.match(credential.token, /^yca_[A-Za-z0-9_-]{43}$/);
  assert.equal(credential.token.length, 47);
  assert.match(credential.tokenDigest, /^[0-9a-f]{64}$/);
  assert.equal(credential.tokenDigest, agentCredentialDigest(credential.token));
  assert.notEqual(credential.tokenDigest, credential.token);
});

test("looks up only the digest and binds the result to the persisted grant", async () => {
  const credential = generateAgentCredential();
  const seen: string[] = [];
  const authenticator = createAgentCredentialAuthenticator({
    getByDigest(digest) {
      seen.push(digest);
      return { grantId: grant.id, revokedAt: null };
    },
    getGrant() {
      return grant;
    },
  });
  assert.deepEqual(await authenticator.authenticate(credential.token), {
    identity: { issuer: grant.issuer, subject: grant.subject },
    householdId: grant.householdId,
    agentId: grant.agentId,
    grantId: grant.id,
  });
  assert.deepEqual(seen, [credential.tokenDigest]);
  assert.equal(seen.includes(credential.token), false);
});

test("unknown, revoked, malformed, and grant-mismatched credentials fail generically", async () => {
  const credential = generateAgentCredential();
  const cases = [
    { lookup: null, persistedGrant: grant },
    { lookup: { grantId: grant.id, revokedAt: "2028-01-01T00:00:00.000Z" }, persistedGrant: grant },
    { lookup: { grantId: "other-grant", revokedAt: null }, persistedGrant: grant },
    {
      lookup: { grantId: grant.id, revokedAt: null },
      persistedGrant: { ...grant, id: "other-grant" },
    },
  ] as const;
  for (const value of cases) {
    const authenticator = createAgentCredentialAuthenticator({
      getByDigest() {
        return value.lookup;
      },
      getGrant() {
        return value.persistedGrant;
      },
    });
    await assert.rejects(authenticator.authenticate(credential.token), (error: unknown) => {
      assert.ok(error instanceof AgentCredentialAuthenticationError);
      assert.equal(error.message, "Agent authentication failed.");
      return true;
    });
  }
  const authenticator = createAgentCredentialAuthenticator({
    getByDigest() {
      return null;
    },
    getGrant() {
      return grant;
    },
  });
  await assert.rejects(authenticator.authenticate("raw-token"), AgentCredentialAuthenticationError);
});
