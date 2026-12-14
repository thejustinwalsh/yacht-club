import assert from "node:assert/strict";
import test from "node:test";
import { createAgentProviderTransactionsHandler } from "./agent-provider-transactions-handler.ts";
import { AgentWriteAuthorizationError } from "../security/agent-write-authorization.ts";
import { ProviderLedgerImportConflictError } from "../storage/provider-ledger-import.ts";

const origin = "https://app.example.test";
const token = `yca_${"a".repeat(43)}`;
const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${origin}/api/agent/provider-transactions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...headers },
    body: JSON.stringify(body),
  });

test("agent import HTTP boundary pins token and rejects forged scope before invoking service", async () => {
  const calls: unknown[] = [];
  const handler = createAgentProviderTransactionsHandler({
    applicationOrigin: origin,
    service: {
      list: (input) => {
        calls.push(input);
        return { transactions: [], nextCursor: null };
      },
      commit: (input) => {
        calls.push(input);
        return { importedSourceIds: ["source"], createdCount: 1, replayed: false };
      },
    },
  });
  for (const invalid of [
    request({ action: "commit", input: {}, householdId: "forged" }),
    request(
      { action: "commit", input: {} },
      { authorization: "", cookie: "CF_Authorization=human" },
    ),
    request({ action: "commit", input: {} }, { origin: "https://evil.example.test" }),
    request({ action: "commit", input: {} }, { host: "evil.example.test" }),
    request({ action: "commit", input: { payload: "x".repeat(65536) } }),
  ]) {
    const result = await handler(invalid);
    assert.ok(result.status >= 400);
    assert.equal(result.headers.get("cache-control"), "no-store");
  }
  assert.deepEqual(calls, []);
  for (const action of ["list", "commit"]) {
    const result = await handler(request({ action, input: { requestId: "fixed-key" } }));
    assert.equal(result.status, 200);
  }
  assert.deepEqual(calls, [
    { accessToken: token, input: { requestId: "fixed-key" } },
    { accessToken: token, input: { requestId: "fixed-key" } },
  ]);
});

test("agent import returns safe denial, conflict and uncertain error responses", async () => {
  for (const [error, status] of [
    [new AgentWriteAuthorizationError(), 403],
    [new ProviderLedgerImportConflictError("private payload"), 409],
    [new TypeError("private source"), 422],
    [new Error("private credentials"), 503],
  ] as const) {
    const handler = createAgentProviderTransactionsHandler({
      applicationOrigin: origin,
      service: {
        list: () => {
          throw error;
        },
        commit: () => {
          throw error;
        },
      },
    });
    const response = await handler(request({ action: "commit", input: {} }));
    assert.equal(response.status, status);
    assert.doesNotMatch(await response.text(), /private|yca_/);
  }
});
