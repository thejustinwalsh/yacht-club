import assert from "node:assert/strict";
import test from "node:test";

import {
  DuplicateLedgerPairConflictError,
  DuplicateLedgerSourceConflictError,
  InvalidLedgerReconciliationInputError,
} from "../domain/src/ledger-reconciliation.ts";
import { InvalidLedgerRequestError } from "../domain/src/ledger-validation.ts";
import { AgentCredentialAuthenticationError } from "../security/agent-credential.ts";
import { AgentWriteAuthorizationError } from "../security/agent-write-authorization.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import { LedgerImportRequestConflictError } from "../storage/index.ts";
import { createAgentLedgerImportHandler } from "./agent-ledger-import-handler.ts";

const origin = "https://app.test";
const token = `yca_${"a".repeat(43)}`;
const input = {
  requestId: "import-1",
  transactions: [{ sourceId: "source-1" }],
  pairs: [],
};

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/agent/ledger-import`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      origin,
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function fixture() {
  const calls: unknown[] = [];
  let failure: unknown;
  const handler = createAgentLedgerImportHandler({
    applicationOrigin: origin,
    service: {
      async import(value) {
        calls.push(value);
        if (failure) throw failure;
        return { imported: true, replayed: false };
      },
    },
  });
  return {
    handler,
    calls,
    fail(error: unknown) {
      failure = error;
    },
  };
}

test("passes the bearer token and raw ledger import body to the service", async () => {
  const f = fixture();
  const response = await f.handler(request(input));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { imported: true, replayed: false });
  assert.deepEqual(f.calls, [{ accessToken: token, input }]);
});

test("rejects bearer, origin, content, shape, and size violations before service", async () => {
  const f = fixture();
  for (const headers of [
    { authorization: "" },
    { authorization: "Bearer private-token" },
    { origin: "https://elsewhere.test" },
    { host: "elsewhere.test" },
    { "content-type": "text/plain" },
  ] as Record<string, string>[]) {
    const target = headers.host ? "https://elsewhere.test/api/agent/ledger-import" : undefined;
    const result = await f.handler(
      new Request(target ?? `${origin}/api/agent/ledger-import`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          origin,
          "content-type": "application/json",
          ...headers,
        },
        body: JSON.stringify(input),
      }),
    );
    assert.ok(result.status === 401 || result.status === 403 || result.status === 415);
  }
  for (const body of [
    { ...input, householdId: "forged" },
    { ...input, actor: "forged" },
    {},
    { requestId: "x" },
  ])
    assert.equal((await f.handler(request(body))).status, 422);
  const malformed = await f.handler(
    new Request(`${origin}/api/agent/ledger-import`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        origin,
        "content-type": "application/json",
      },
      body: "{",
    }),
  );
  assert.equal(malformed.status, 400);
  const oversized = await f.handler(
    request({ ...input, transactions: [{ value: "x".repeat(70_000) }] }),
  );
  assert.equal(oversized.status, 413);
  assert.equal(f.calls.length, 0);
});

test("maps authorization, validation, conflicts, and unknown errors safely", async () => {
  const failures: readonly [unknown, number, string][] = [
    [new AccessTokenVerificationError("private"), 401, "Agent credential required."],
    [new AgentCredentialAuthenticationError(), 401, "Agent credential required."],
    [new AgentWriteAuthorizationError(), 403, "Agent ledger import access denied."],
    [new LedgerImportRequestConflictError(), 409, "conflicts"],
    [new DuplicateLedgerSourceConflictError("private"), 409, "conflicts"],
    [new DuplicateLedgerPairConflictError("private"), 409, "conflicts"],
    [new InvalidLedgerRequestError("private"), 422, "request is invalid"],
    [new InvalidLedgerReconciliationInputError("private"), 422, "request is invalid"],
    [new TypeError("private"), 422, "request is invalid"],
    [new Error("private database detail"), 503, "Retry unchanged"],
  ];
  for (const [error, status, text] of failures) {
    const f = fixture();
    f.fail(error);
    const result = await f.handler(request(input));
    assert.equal(result.status, status);
    assert.equal(result.headers.get("cache-control"), "no-store");
    const body = await result.text();
    assert.match(body, new RegExp(text));
    assert.doesNotMatch(body, /private/);
  }
});
