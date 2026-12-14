import assert from "node:assert/strict";
import test from "node:test";

import { AgentGrantsClientError, createAgentGrantsClient } from "../src/agent-grants-client.ts";

const wireGrant = {
  id: "grant-a",
  agentId: "patch-agent",
  householdId: "household-a",
  issuer: "https://access.example.test",
  subject: "reader-a",
  capabilities: ["read"],
  revokedAt: null,
  expiresAt: "2028-04-01T00:00:00.000Z",
};

function response(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("round-trips DTOs as ISO strings with browser credentials and a fixed same-origin endpoint", async () => {
  const calls: { input: RequestInfo | URL; init?: RequestInit }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ input, init });
    const body = JSON.parse(String(init?.body)) as { action: string };
    return body.action === "list"
      ? response({ grants: [wireGrant] })
      : response({
          grant: {
            ...wireGrant,
            revokedAt: body.action === "revoke" ? "2028-03-02T00:00:00.000Z" : null,
          },
        });
  };
  const client = createAgentGrantsClient({ fetch });
  const listed = await client.list();
  assert.equal(listed[0]?.expiresAt, wireGrant.expiresAt);
  const created = await client.create({
    id: "grant-b",
    agentId: "patch-agent",
    principal: { issuer: wireGrant.issuer, subject: wireGrant.subject },
    capabilities: ["read"],
    expiresAt: wireGrant.expiresAt,
  });
  assert.equal(created.revokedAt, null);
  const revoked = await client.revoke("grant-a");
  assert.equal(revoked.revokedAt, "2028-03-02T00:00:00.000Z");
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.input, "/api/agent/grants");
    assert.equal(call.init?.credentials, "include");
    assert.equal(call.init?.cache, "no-store");
  }
  assert.deepEqual(JSON.parse(String(calls[1]?.init?.body)), {
    action: "create",
    id: "grant-b",
    agentId: "patch-agent",
    principal: { issuer: wireGrant.issuer, subject: wireGrant.subject },
    capabilities: ["read"],
    expiresAt: wireGrant.expiresAt,
  });
});

test("rejects malformed response shapes, unknown capabilities, and invalid dates", async () => {
  for (const value of [
    { grants: [{ ...wireGrant, extra: true }] },
    { grants: [{ ...wireGrant, capabilities: ["admin"] }] },
    { grants: [{ ...wireGrant, expiresAt: "not-a-date" }] },
  ]) {
    const client = createAgentGrantsClient({ fetch: async () => response(value) });
    await assert.rejects(client.list(), /Invalid agent grant response/);
  }
});

test("sanitizes HTTP errors and propagates abort cancellation", async () => {
  for (const [status, message] of [
    [401, "Sign in to manage agents."],
    [403, "Owner access required."],
    [409, "This grant request conflicts with an existing grant."],
    [503, "Agent settings unavailable."],
  ] as const) {
    const client = createAgentGrantsClient({
      fetch: async () => response({ error: "private database payload" }, status),
    });
    await assert.rejects(client.list(), (error: unknown) => {
      assert.ok(error instanceof AgentGrantsClientError);
      assert.equal(error.status, status);
      assert.equal(error.message, message);
      return true;
    });
  }
  const abort = new DOMException("aborted", "AbortError");
  const client = createAgentGrantsClient({
    fetch: async () => {
      throw abort;
    },
  });
  await assert.rejects(client.list(new AbortController().signal), abort);
});

test("cancels oversized response streams at the byte limit", async () => {
  let canceled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new Uint8Array(262_145));
    },
    cancel() {
      canceled = true;
    },
  });
  const client = createAgentGrantsClient({
    fetch: async () => new Response(body),
  });
  await assert.rejects(client.list(), /invalid response/);
  assert.equal(canceled, true);
});

test("preserves an AbortError raised while consuming the response body", async () => {
  const abort = new DOMException("aborted", "AbortError");
  const body = new ReadableStream<Uint8Array>({
    pull() {
      throw abort;
    },
  });
  const client = createAgentGrantsClient({
    fetch: async () => new Response(body),
  });
  await assert.rejects(client.list(new AbortController().signal), abort);
});

test("issues a credential with the requested grant binding and never retries", async () => {
  const token = `yca_${"a".repeat(43)}`;
  const calls: { input: RequestInfo | URL; init?: RequestInit }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ input, init });
    return response({
      credentialId: "credential-a",
      token,
      grantId: "grant-a",
      agentId: "patch-agent",
    });
  };
  const client = createAgentGrantsClient({ fetch });
  const signal = new AbortController().signal;
  const issued = await client.issueCredential("grant-a", signal);

  assert.deepEqual(issued, {
    credentialId: "credential-a",
    token,
    grantId: "grant-a",
    agentId: "patch-agent",
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.input, "/api/agent/credentials");
  assert.equal(calls[0]?.init?.credentials, "include");
  assert.equal(calls[0]?.init?.cache, "no-store");
  assert.equal(calls[0]?.init?.signal, signal);
  assert.deepEqual(JSON.parse(String(calls[0]?.init?.body)), { grantId: "grant-a" });
});

test("rejects malformed issued credentials without exposing token material", async () => {
  const valid = {
    credentialId: "credential-a",
    token: `yca_${"a".repeat(43)}`,
    grantId: "grant-a",
    agentId: "patch-agent",
  };
  for (const value of [
    { ...valid, token: "private-token" },
    { ...valid, grantId: "other-grant" },
    { ...valid, agentId: 17 },
    { ...valid, extra: "private response field" },
  ]) {
    const client = createAgentGrantsClient({ fetch: async () => response(value) });
    await assert.rejects(client.issueCredential("grant-a"), (error: unknown) => {
      assert.ok(error instanceof AgentGrantsClientError);
      assert.equal(error.status, 500);
      assert.equal(
        error.message,
        "Credential response was invalid. Revoke the grant before issuing another token.",
      );
      assert.equal(error.message.includes("private"), false);
      return true;
    });
  }
});

test("revokes a credential through the fixed endpoint and returns no credential data", async () => {
  const calls: { input: RequestInfo | URL; init?: RequestInit }[] = [];
  const client = createAgentGrantsClient({
    fetch: async (input, init) => {
      calls.push({ input, init });
      return response({ credentialId: "credential-a", revokedAt: "2028-03-02T00:00:00.000Z" });
    },
  });

  const result = await client.revokeCredential("credential-a");
  assert.equal(result, undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.input, "/api/agent/credentials");
  assert.deepEqual(JSON.parse(String(calls[0]?.init?.body)), {
    action: "revoke",
    credentialId: "credential-a",
  });
});

test("rejects unconfirmed credential revocations and preserves abort without retry", async () => {
  for (const value of [
    { credentialId: "other-credential", revokedAt: "2028-03-02T00:00:00.000Z" },
    { credentialId: "credential-a", revokedAt: null },
    { credentialId: "credential-a", revokedAt: "not-a-date" },
    { credentialId: "credential-a", revokedAt: "2028-03-02T00:00:00.000Z", token: "secret" },
  ]) {
    const client = createAgentGrantsClient({ fetch: async () => response(value) });
    await assert.rejects(client.revokeCredential("credential-a"), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(
        error.message,
        /(?:Credential revocation could not be confirmed|Invalid agent grant response)/,
      );
      assert.equal(error.message.includes("secret"), false);
      return true;
    });
  }

  const abort = new DOMException("aborted", "AbortError");
  let attempts = 0;
  const client = createAgentGrantsClient({
    fetch: async (_input, init) => {
      attempts += 1;
      assert.ok(init?.signal);
      throw abort;
    },
  });
  await assert.rejects(client.issueCredential("grant-a", new AbortController().signal), abort);
  assert.equal(attempts, 1);
});

test("lists a bounded credential inventory with cursor binding and no secret fields", async () => {
  const calls: { input: RequestInfo | URL; init?: RequestInit }[] = [];
  const signal = new AbortController().signal;
  const client = createAgentGrantsClient({
    fetch: async (input, init) => {
      calls.push({ input, init });
      return response({
        credentials: [
          {
            credentialId: "credential-a",
            grantId: "grant-a",
            createdAt: "2028-03-02T00:00:00.000Z",
            revokedAt: null,
          },
        ],
        nextCursor: "credential-a",
      });
    },
  });
  const page = await client.listCredentials("grant-a", "cursor-prev", signal);
  assert.deepEqual(page, {
    credentials: [
      {
        credentialId: "credential-a",
        grantId: "grant-a",
        createdAt: "2028-03-02T00:00:00.000Z",
        revokedAt: null,
      },
    ],
    nextCursor: "credential-a",
  });
  assert.equal(calls[0]?.input, "/api/agent/credentials");
  assert.equal(calls[0]?.init?.signal, signal);
  assert.deepEqual(JSON.parse(String(calls[0]?.init?.body)), {
    action: "list",
    grantId: "grant-a",
    cursor: "cursor-prev",
  });

  await client.listCredentials("grant-a");
  assert.deepEqual(JSON.parse(String(calls[1]?.init?.body)), {
    action: "list",
    grantId: "grant-a",
  });
});

test("rejects malformed credential inventory without exposing private fields", async () => {
  const valid = {
    credentialId: "credential-a",
    grantId: "grant-a",
    createdAt: "2028-03-02T00:00:00.000Z",
    revokedAt: null,
  };
  const values = [
    { credentials: [{ ...valid, token: "private-token" }], nextCursor: null },
    { credentials: [{ ...valid, digest: "private-digest" }], nextCursor: null },
    { credentials: [{ ...valid, grantId: "other-grant" }], nextCursor: null },
    {
      credentials: [valid, valid],
      nextCursor: null,
    },
    { credentials: [{ ...valid, createdAt: "2028-03-02T00:00:00Z" }], nextCursor: null },
    { credentials: [valid], nextCursor: "not a cursor" },
    { credentials: [valid], nextCursor: "credential-b" },
    { credentials: [], nextCursor: "credential-a" },
    { credentials: [valid], nextCursor: "cursor-prev" },
    { credentials: [{ ...valid, credentialId: "cursor-prev" }], nextCursor: "cursor-next" },
    { credentials: [valid], nextCursor: null, internal: "private" },
    {
      credentials: Array.from({ length: 101 }, (_, index) => ({
        ...valid,
        credentialId: `credential-${index}`,
      })),
      nextCursor: null,
    },
  ];
  for (const value of values) {
    const client = createAgentGrantsClient({ fetch: async () => response(value) });
    await assert.rejects(client.listCredentials("grant-a"), (error: unknown) => {
      assert.ok(error instanceof AgentGrantsClientError);
      assert.equal(error.status, 500);
      assert.equal(error.message, "Credential inventory response was invalid.");
      assert.equal(error.message.includes("private"), false);
      return true;
    });
  }
});

test("rejects invalid inventory arguments before making a request", async () => {
  let attempts = 0;
  const client = createAgentGrantsClient({
    fetch: async () => {
      attempts += 1;
      return response({ credentials: [], nextCursor: null });
    },
  });
  await assert.rejects(client.listCredentials("grant a"), /Invalid grant ID/);
  await assert.rejects(client.listCredentials("grant-a", ""), /Invalid credential cursor/);
  await assert.rejects(
    client.listCredentials("grant-a", "cursor with spaces"),
    /Invalid credential cursor/,
  );
  assert.equal(attempts, 0);
});
