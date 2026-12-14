import assert from "node:assert/strict";
import { test } from "node:test";
import { createPushSubscriptionsApi } from "./push-subscriptions.ts";

const origin = "https://yacht.test";
const access = "access-token";
const subscription = {
  householdId: "h1",
  deviceId: "d1",
  enabled: true,
  privacyMode: "minimal" as const,
  createdAt: "2026-09-30T12:00:00.000Z",
  updatedAt: "2026-09-30T12:00:00.000Z",
};
function fixture() {
  const calls: unknown[] = [];
  const service = {
    list: async (input: unknown) => {
      calls.push(["list", input]);
      return [subscription];
    },
    register: async (input: any) => {
      calls.push(["register", input]);
      return { subscription, replayed: false };
    },
    updatePreferences: async (input: any) => {
      calls.push(["update", input]);
      return { subscription, replayed: true };
    },
    remove: async (input: unknown) => {
      calls.push(["remove", input]);
    },
  };
  const api = createPushSubscriptionsApi({ service, householdId: "h1", applicationOrigin: origin });
  const headers = {
    origin,
    "sec-fetch-site": "same-origin",
    "content-type": "application/json",
    cookie: `CF_Authorization=${access}`,
  };
  return { api, calls, headers };
}
const request = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`${origin}/api/push`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

test("push HTTP boundary scopes list, strips credentials, and sets no-store", async () => {
  const f = fixture();
  const response = await f.api.list(
    request("GET", undefined, { origin, cookie: `CF_Authorization=${access}` }),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { subscriptions: [subscription] });
  assert.deepEqual(f.calls, [["list", { accessToken: access, householdId: "h1" }]]);
});

test("rejects cross-origin and malformed or extra registration fields", async () => {
  const f = fixture();
  assert.equal((await f.api.register(request("POST", {}, f.headers))).status, 422);
  assert.equal(
    (
      await f.api.register(
        request(
          "POST",
          {
            deviceId: "d",
            endpoint: "https://x",
            p256dh: "p",
            auth: "a",
            enabled: true,
            privacyMode: "minimal",
            requestId: "r",
            extra: true,
          },
          f.headers,
        ),
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await f.api.register(
        request(
          "POST",
          {
            deviceId: "d",
            endpoint: "https://x",
            p256dh: "p",
            auth: "a",
            enabled: true,
            privacyMode: "minimal",
            requestId: "r",
          },
          { ...f.headers, origin: "https://evil.test" },
        ),
      )
    ).status,
    403,
  );
  assert.equal(f.calls.length, 0);
});

test("registers, updates, and revokes with exact client fields", async () => {
  const f = fixture();
  const registerResponse = await f.api.register(
    request(
      "POST",
      {
        deviceId: "d1",
        endpoint: "https://push.example/send/x",
        p256dh: "public",
        auth: "secret",
        enabled: true,
        privacyMode: "minimal",
        requestId: "r1",
      },
      f.headers,
    ),
  );
  assert.equal(registerResponse.status, 201);
  const updateResponse = await f.api.update(
    request(
      "PATCH",
      { deviceId: "d1", enabled: false, privacyMode: "full", requestId: "r2" },
      f.headers,
    ),
  );
  assert.equal(updateResponse.status, 200);
  const removeResponse = await f.api.remove(
    request("DELETE", { deviceId: "d1", requestId: "r3" }, f.headers),
  );
  assert.equal(removeResponse.status, 204);
  assert.equal((f.calls[1] as any)[1].now, undefined);
  assert.equal((f.calls[0] as any)[1].endpoint, "https://push.example/send/x");
});
