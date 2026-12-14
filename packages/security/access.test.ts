import assert from "node:assert/strict";
import test from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import {
  createAccessAuthorizer,
  createAccessSecurity,
  type AgentGrant,
  type SecurityLookups,
} from "./access.ts";

const issuer = "https://access.example.test";
const audience = "yacht-club";

async function fixture() {
  const keys = await generateKeyPair("RS256");
  const jwk = await exportJWK(keys.publicKey);
  jwk.kid = "test-key";
  const memberships = new Map([
    [`household-a:${issuer}:person-a`, { householdId: "household-a", role: "editor" as const }],
    [`household-b:${issuer}:person-b`, { householdId: "household-b", role: "read-only" as const }],
  ]);
  const grants = new Map<string, AgentGrant>();
  const lookups: SecurityLookups = {
    async findMembership({ identity, householdId }) {
      return memberships.get(`${householdId}:${identity.issuer}:${identity.subject}`) ?? null;
    },
    async findAgentGrant(id) {
      return grants.get(id) ?? null;
    },
  };
  const security = createAccessSecurity({ issuer, audience, jwks: { keys: [jwk] }, lookups });
  const token = (
    subject: string,
    options: Readonly<{ issuer?: string; audience?: string; expiresAt?: number }> = {},
  ) =>
    new SignJWT({ email: "same-email-must-not-map-an-identity@example.test" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer(options.issuer ?? issuer)
      .setSubject(subject)
      .setAudience(options.audience ?? audience)
      .setIssuedAt()
      .setExpirationTime(options.expiresAt ?? "1h")
      .sign(keys.privateKey);
  const tokenWithoutExpiry = () =>
    new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer(issuer)
      .setSubject("person-a")
      .setAudience(audience)
      .setIssuedAt()
      .sign(keys.privateKey);
  return {
    grants,
    security,
    authorizer: createAccessAuthorizer({ lookups, now: () => new Date("2026-01-01T00:00:00Z") }),
    token,
    tokenWithoutExpiry,
  };
}

test("Cloudflare Access JWT verification fails closed on issuer, audience, and expiry", async () => {
  const { security, token, tokenWithoutExpiry } = await fixture();
  await assert.rejects(async () => security.authenticate(await tokenWithoutExpiry()));
  assert.deepEqual(await security.authenticate(await token("person-a")), {
    issuer,
    subject: "person-a",
  });
  await assert.rejects(async () =>
    security.authenticate(await token("person-a", { issuer: "https://other.example.test" })),
  );
  await assert.rejects(async () =>
    security.authenticate(await token("person-a", { audience: "other-app" })),
  );
  await assert.rejects(async () =>
    security.authenticate(
      await token("person-a", { expiresAt: Math.floor(Date.now() / 1000) - 60 }),
    ),
  );
});

test("household authorization maps verified issuer and subject, never email claims", async () => {
  const { security, token } = await fixture();
  const personA = await security.authenticate(await token("person-a"));
  assert.equal(
    (
      await security.authorize({
        identity: personA,
        householdId: "household-a",
        capability: "budget:write",
      })
    ).allowed,
    true,
  );
  assert.deepEqual(
    await security.authorize({ identity: personA, householdId: "household-b", capability: "read" }),
    { allowed: false, reason: "not-a-member" },
  );
  const sameEmailDifferentSubject = await security.authenticate(await token("person-b"));
  assert.deepEqual(
    await security.authorize({
      identity: sameEmailDifferentSubject,
      householdId: "household-a",
      capability: "read",
    }),
    { allowed: false, reason: "not-a-member" },
  );
});

test("agent grants narrow a principal and deny revocation or role escalation", async () => {
  const { grants, security, token } = await fixture();
  const editor = await security.authenticate(await token("person-a"));
  grants.set("grant-a", {
    id: "grant-a",
    agentId: "patch-agent",
    householdId: "household-a",
    issuer,
    subject: "person-a",
    capabilities: ["projection:write"],
    revokedAt: null,
    expiresAt: null,
  });
  assert.equal(
    (
      await security.authorize({
        identity: editor,
        householdId: "household-a",
        capability: "projection:write",
        agent: { agentId: "patch-agent", grantId: "grant-a" },
      })
    ).allowed,
    true,
  );
  grants.set("grant-a", { ...grants.get("grant-a")!, revokedAt: new Date(0) });
  assert.deepEqual(
    await security.authorize({
      identity: editor,
      householdId: "household-a",
      capability: "projection:write",
      agent: { agentId: "patch-agent", grantId: "grant-a" },
    }),
    { allowed: false, reason: "grant-revoked" },
  );

  const readOnly = await security.authenticate(await token("person-b"));
  grants.set("grant-b", {
    id: "grant-b",
    agentId: "patch-agent",
    householdId: "household-b",
    issuer,
    subject: "person-b",
    capabilities: ["budget:write"],
    revokedAt: null,
    expiresAt: null,
  });
  assert.deepEqual(
    await security.authorize({
      identity: readOnly,
      householdId: "household-b",
      capability: "budget:write",
      agent: { agentId: "patch-agent", grantId: "grant-b" },
    }),
    { allowed: false, reason: "role-denied" },
  );
});

test("authorizer can be reused with a verified identity and denies malformed dates", async () => {
  const { authorizer, grants } = await fixture();
  const identity = { issuer, subject: "person-a" };
  const request = {
    identity,
    householdId: "household-a",
    capability: "projection:write" as const,
    agent: { agentId: "patch-agent", grantId: "grant-date" },
  };
  grants.set("grant-date", {
    id: "grant-date",
    agentId: "patch-agent",
    householdId: "household-a",
    issuer,
    subject: "person-a",
    capabilities: ["projection:write"],
    revokedAt: new Date("invalid"),
    expiresAt: null,
  });
  assert.deepEqual(await authorizer.authorize(request), {
    allowed: false,
    reason: "grant-revoked",
  });
  grants.set("grant-date", {
    ...grants.get("grant-date")!,
    revokedAt: null,
    expiresAt: new Date("invalid"),
  });
  assert.deepEqual(await authorizer.authorize(request), {
    allowed: false,
    reason: "grant-expired",
  });
});

test("read-only membership cannot be widened by an agent grant", async () => {
  const { authorizer, grants } = await fixture();
  grants.set("grant-read-only", {
    id: "grant-read-only",
    agentId: "patch-agent",
    householdId: "household-b",
    issuer,
    subject: "person-b",
    capabilities: ["budget:write"],
    revokedAt: null,
    expiresAt: null,
  });
  assert.deepEqual(
    await authorizer.authorize({
      identity: { issuer, subject: "person-b" },
      householdId: "household-b",
      capability: "budget:write",
      agent: { agentId: "patch-agent", grantId: "grant-read-only" },
    }),
    { allowed: false, reason: "role-denied" },
  );
});

test("does not read an agent grant after membership or role denial", async () => {
  let grantLookups = 0;
  const authorizer = createAccessAuthorizer({
    lookups: {
      async findMembership() {
        return null;
      },
      async findAgentGrant() {
        grantLookups += 1;
        throw new Error("grant lookup should not run");
      },
    },
  });
  assert.deepEqual(
    await authorizer.authorize({
      identity: { issuer, subject: "unknown" },
      householdId: "household-a",
      capability: "projection:write",
      agent: { agentId: "patch-agent", grantId: "grant-a" },
    }),
    { allowed: false, reason: "not-a-member" },
  );
  assert.equal(grantLookups, 0);
});
