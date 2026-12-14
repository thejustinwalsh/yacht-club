import assert from "node:assert/strict";
import test from "node:test";

import { AccessTokenVerificationError } from "../server/access.ts";
import { AgentGrantAuthorizationError } from "../server/agent-grant-service.ts";
import { AgentGrantConflictError } from "../storage/agent-grants.ts";
import { createAgentGrantsHandler } from "./agent-grants-handler.ts";

const origin = "https://app.example.test";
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

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/settings/agents`, {
    method: "POST",
    headers: {
      origin,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      cookie: "CF_Authorization=cookie-token",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function handlerFor(service: Record<string, unknown>) {
  return createAgentGrantsHandler({
    applicationOrigin: origin,
    householdId: "household-a",
    service: service as never,
  });
}

test("enforces same-origin CSRF, exact fields, cookie token extraction, and household pinning", async () => {
  const calls: { method: string; input: unknown }[] = [];
  const handler = handlerFor({
    async list(input: unknown) {
      calls.push({ method: "list", input });
      return [grant];
    },
    async revoke(input: unknown) {
      calls.push({ method: "revoke", input });
      return grant;
    },
    async create(input: unknown) {
      calls.push({ method: "create", input });
      return grant;
    },
  });

  const listed = await handler(request({ action: "list" }));
  assert.equal(listed.status, 200);
  assert.deepEqual(calls[0], {
    method: "list",
    input: { accessToken: "cookie-token", householdId: "household-a" },
  });
  assert.equal(listed.headers.get("cache-control"), "no-store");

  await handler(request({ action: "revoke", id: "grant-a" }));
  assert.deepEqual(calls[1], {
    method: "revoke",
    input: { accessToken: "cookie-token", householdId: "household-a", id: "grant-a" },
  });

  const principal = { issuer: grant.issuer, subject: grant.subject };
  await handler(
    request({
      action: "create",
      id: "grant-b",
      agentId: "patch-agent",
      principal,
      capabilities: ["read"],
      expiresAt: null,
      householdId: "attacker-household",
      actor: { issuer: "attacker", subject: "attacker" },
    }),
  ).then((response) => assert.equal(response.status, 400));
  assert.equal(calls.length, 2);

  const created = await handler(
    request({
      action: "create",
      id: "grant-b",
      agentId: "patch-agent",
      principal,
      capabilities: ["read"],
      expiresAt: null,
    }),
  );
  assert.equal(created.status, 200);
  assert.deepEqual(calls[2], {
    method: "create",
    input: {
      accessToken: "cookie-token",
      householdId: "household-a",
      id: "grant-b",
      agentId: "patch-agent",
      principal,
      capabilities: ["read"],
      expiresAt: null,
    },
  });

  for (const headers of [
    { origin: "https://elsewhere.example.test" },
    { "sec-fetch-site": "cross-site" },
    { cookie: "" },
  ] as Record<string, string>[]) {
    assert.equal(
      (await handler(request({ action: "list" }, headers))).status,
      headers.cookie === "" ? 200 : 403,
    );
  }
});

test("rejects duplicate capabilities and malformed exact request fields before service calls", async () => {
  let calls = 0;
  const handler = handlerFor({
    async create() {
      calls++;
      return grant;
    },
    async list() {
      calls++;
      return [];
    },
    async revoke() {
      calls++;
      return grant;
    },
  });
  const base = {
    action: "create",
    id: "grant-b",
    agentId: "patch-agent",
    principal: { issuer: grant.issuer, subject: grant.subject },
    capabilities: ["read"],
    expiresAt: null,
  };
  for (const body of [
    { ...base, capabilities: ["read", "read"] },
    { ...base, capabilities: ["unknown"] },
    { ...base, extra: true },
    { action: "list", extra: true },
    { action: "revoke", id: "grant-a", extra: true },
  ])
    assert.equal((await handler(request(body))).status, 400);
  assert.equal(calls, 0);
});

test("sanitizes authentication, authorization, conflict, and unexpected service errors", async () => {
  for (const [error, status] of [
    [new AccessTokenVerificationError("private token"), 401],
    [new AgentGrantAuthorizationError("private authorization"), 403],
    [new AgentGrantConflictError("private conflict"), 409],
    [new Error("private storage detail"), 503],
  ] as const) {
    const handler = handlerFor({
      async create() {
        throw error;
      },
      async list() {
        throw error;
      },
      async revoke() {
        throw error;
      },
    });
    const response = await handler(request({ action: "list" }));
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.doesNotMatch(await response.text(), /private/);
  }
});
