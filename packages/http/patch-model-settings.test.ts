import assert from "node:assert/strict";
import test from "node:test";
import { createPatchModelSettingsHandler } from "./patch-model-settings.ts";

function handler() {
  const calls: string[] = [];
  const service = {
    read: async () => ({ configured: false }),
    save: async (input: { apiKey?: unknown }) => {
      calls.push(`save:${String(input.apiKey)}`);
      return { configured: true, settings: { model: "m" } };
    },
    discover: async () => ({ models: [{ id: "m" }] }),
    clear: async () => ({ configured: false }),
  } as never;
  return {
    calls,
    request: createPatchModelSettingsHandler({
      applicationOrigin: "https://app.example",
      householdId: "home",
      service,
    }),
  };
}
function post(body: unknown, extra: Record<string, string> = {}) {
  return new Request("https://app.example/api/patch/model-settings", {
    method: "POST",
    headers: {
      origin: "https://app.example",
      "content-type": "application/json",
      "cf-access-jwt-assertion": "signed",
      ...extra,
    },
    body: JSON.stringify(body),
  });
}

test("GET returns the public settings status and POST dispatches supported owner actions", async () => {
  const { calls, request } = handler();
  const get = await request(
    new Request("https://app.example/api/patch/model-settings", {
      headers: { "cf-access-jwt-assertion": "signed" },
    }),
  );
  assert.equal(get.status, 200);
  assert.deepEqual(await get.json(), { configured: false });
  assert.equal(
    (await request(post({ action: "save", settings: {}, apiKey: "never-return" }))).status,
    200,
  );
  assert.deepEqual(calls, ["save:never-return"]);
  assert.equal(
    (await request(post({ action: "discover", baseUrl: "https://x", allowPrivateHttp: false })))
      .status,
    200,
  );
  assert.equal((await request(post({ action: "clear" }))).status, 200);
});

test("POST rejects wrong origin and unexpected fields with no-store responses", async () => {
  const { request } = handler();
  const badOrigin = await request(post({ action: "clear" }, { origin: "https://evil.example" }));
  assert.equal(badOrigin.status, 403);
  assert.equal(badOrigin.headers.get("cache-control"), "no-store");
  assert.equal((await request(post({ action: "save", settings: {}, extra: "key" }))).status, 400);
  const unauthenticated = await request(
    new Request("https://app.example/api/patch/model-settings"),
  );
  assert.equal(unauthenticated.status, 401);
});
