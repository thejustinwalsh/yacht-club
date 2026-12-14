import assert from "node:assert/strict";
import test from "node:test";
import { createAgentPlanHandler } from "./agent-plan-handler.ts";
import { AgentAuthorizationError } from "../server/agent-plan-service.ts";
import { AccessTokenVerificationError } from "../server/access.ts";

const token = `yca_${"a".repeat(43)}`;
const payload = { agentId: "reader", grantId: "grant", intent: "summary" };
const request = (body: unknown = payload, headers: Record<string, string> = {}) =>
  new Request("https://app.example.test/api/agent/plan", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...headers,
    },
    body: JSON.stringify(body),
  });

test("agent handler pins household and bounds input before invoking its authorized service", async () => {
  let calls = 0;
  const handle = createAgentPlanHandler({
    householdId: "configured-household",
    service: {
      async answer(input) {
        calls++;
        assert.deepEqual(input, {
          ...payload,
          accessToken: token,
          householdId: "configured-household",
        });
        return {
          text: "Authorized facts",
          source: { kind: "saved-plan", asOf: null, setupRevision: null },
        };
      },
    },
  });
  const valid = await handle(request());
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get("cache-control"), "no-store");
  assert.equal((await valid.json()).text, "Authorized facts");
  for (const body of [
    { ...payload, householdId: "other" },
    { ...payload, intent: "execute-sale" },
    { ...payload, agentId: " " },
    null,
  ]) {
    assert.equal((await handle(request(body))).status, 400);
  }
  assert.equal((await handle(request({ ...payload, agentId: "x".repeat(3000) }))).status, 413);
  assert.equal(
    (
      await handle(
        request(payload, {
          authorization: "",
          "cf-access-jwt-assertion": "human-jwt",
          cookie: "CF_Authorization=ambient",
        }),
      )
    ).status,
    401,
  );
  assert.equal((await handle(request(payload, { "content-type": "text/plain" }))).status, 415);
  assert.equal(calls, 1);
});

test("agent handler does not disclose authentication, authorization or storage internals", async () => {
  for (const [error, status] of [
    [new AccessTokenVerificationError("private token detail"), 401],
    [new AgentAuthorizationError("private grant detail"), 403],
    [new Error("private database detail"), 503],
  ] as const) {
    const handle = createAgentPlanHandler({
      householdId: "household",
      service: {
        async answer() {
          throw error;
        },
      },
    });
    const result = await handle(request());
    assert.equal(result.status, status);
    assert.equal(result.headers.get("cache-control"), "no-store");
    assert.doesNotMatch(await result.text(), /private/);
  }
});
