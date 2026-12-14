import assert from "node:assert/strict";
import test from "node:test";

import { InvalidGoalPolicyError } from "../domain/src/goal-policy.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import { GoalPolicyAuthorizationError } from "../server/goal-policy-service.ts";
import { AgentCredentialAuthenticationError } from "../security/agent-credential.ts";
import { AgentWriteAuthorizationError } from "../security/agent-write-authorization.ts";
import {
  GoalPolicyRequestConflictError,
  GoalPolicyRevisionConflictError,
} from "../storage/goal-policies.ts";
import { createAgentGoalPolicyHandler } from "./agent-goal-policy-handler.ts";

const origin = "https://app.test";
const token = `yca_${"a".repeat(43)}`;

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/agent/goal-policy`, {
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
  const calls: { kind: "get" | "save"; input: unknown }[] = [];
  let failure: unknown = null;
  const handler = createAgentGoalPolicyHandler({
    applicationOrigin: origin,
    service: {
      async getSnapshot(input) {
        calls.push({ kind: "get", input });
        if (failure) throw failure;
        return { snapshot: null, synthetic: true };
      },
      async save(input) {
        calls.push({ kind: "save", input });
        if (failure) throw failure;
        return { snapshot: input.input, replayed: false };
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

test("passes only the bearer token and exact save input to the service", async () => {
  const f = fixture();
  const input = { asOfOn: "2028-04-01", expectedRevision: 0, requestId: "goal-1" };
  const get = await f.handler(request({ action: "get" }));
  assert.equal(get.status, 200);
  assert.equal(get.headers.get("cache-control"), "no-store");
  assert.deepEqual(await get.json(), { snapshot: null, synthetic: true });
  const save = await f.handler(request({ action: "save", input }));
  assert.equal(save.status, 200);
  assert.deepEqual(f.calls, [
    { kind: "get", input: { accessToken: token } },
    { kind: "save", input: { accessToken: token, input } },
  ]);
});

test("rejects invalid actions, shapes, JSON, and oversized bodies without invoking the service", async () => {
  const f = fixture();
  for (const body of [
    {},
    { action: "list" },
    { action: "get", householdId: "forged" },
    { action: "save" },
    { action: "save", input: null },
    { action: "save", input: [] },
    { action: "save", input: "forged" },
  ]) {
    assert.equal((await f.handler(request(body))).status, 422);
  }
  const malformed = await f.handler(
    new Request(`${origin}/api/agent/goal-policy`, {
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
  assert.equal(
    (await f.handler(request({ action: "get" }, { "content-type": "text/plain" }))).status,
    415,
  );
  const oversized = await f.handler(
    new Request(`${origin}/api/agent/goal-policy`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        origin,
        "content-type": "application/json",
      },
      body: JSON.stringify({ action: "save", input: { value: "x".repeat(70_000) } }),
    }),
  );
  assert.equal(oversized.status, 413);
  assert.equal(f.calls.length, 0);
});

test("requires a strict bearer credential and configured host/origin", async () => {
  const f = fixture();
  for (const headers of [
    { authorization: "" },
    { authorization: "Bearer private-token" },
    { origin: "https://elsewhere.test" },
    { host: "elsewhere.test" },
  ] as Record<string, string>[]) {
    const result = await f.handler(
      new Request(
        headers.host
          ? "https://elsewhere.test/api/agent/goal-policy"
          : `${origin}/api/agent/goal-policy`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            origin,
            "content-type": "application/json",
            ...headers,
          },
          body: JSON.stringify({ action: "get" }),
        },
      ),
    );
    assert.ok(result.status === 401 || result.status === 403);
  }
  assert.equal(f.calls.length, 0);
});

test("maps authorization, validation, conflicts, and unknown failures to safe responses", async () => {
  const failures: readonly [unknown, number, string][] = [
    [new AccessTokenVerificationError("private"), 401, "Agent credential required."],
    [new AgentCredentialAuthenticationError(), 401, "Agent credential required."],
    [new AgentWriteAuthorizationError(), 403, "Agent goal policy access denied."],
    [new GoalPolicyAuthorizationError("private"), 403, "Agent goal policy access denied."],
    [new GoalPolicyRequestConflictError("private"), 409, "The goal policy changed."],
    [new GoalPolicyRevisionConflictError("private"), 409, "The goal policy changed."],
    [new InvalidGoalPolicyError("private"), 422, "The goal policy request is invalid."],
    [new TypeError("private"), 422, "The goal policy request is invalid."],
    [new Error("private database detail"), 503, "Goal policy unavailable."],
  ];
  for (const [error, status, message] of failures) {
    const f = fixture();
    f.fail(error);
    const result = await f.handler(request({ action: "get" }));
    assert.equal(result.status, status);
    assert.equal(result.headers.get("cache-control"), "no-store");
    const text = await result.text();
    assert.match(text, new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.doesNotMatch(text, /private/);
  }
});
