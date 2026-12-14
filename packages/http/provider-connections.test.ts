import assert from "node:assert/strict";
import test from "node:test";
import { AccessTokenVerificationError } from "../server/access.ts";
import { ProviderConnectionAlreadyExistsError } from "../storage/provider-connections.ts";
import {
  ProviderConnectionAccessDeniedError,
  ProviderConnectionClaimUncertainError,
  ProviderConnectionClaimsDisabledError,
  ProviderConnectionInvalidTokenError,
  ProviderConnectionNotFoundError,
} from "../server/provider-connection-service.ts";
import { createProviderConnectionsApi } from "./provider-connections.ts";
const metadata = {
  householdId: "h",
  connectionId: "c",
  provider: "simplefin" as const,
  state: "connected" as const,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const origin = "https://app.test";
function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request(origin + "/api/connections/simplefin", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      cookie: "CF_Authorization=owner",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}
function fixture() {
  let calls = 0;
  let error: Error | null = null;
  const result = async (input: { accessToken: string }) => {
    calls++;
    if (input.accessToken === "reader") throw new ProviderConnectionAccessDeniedError();
    if (error) throw error;
    return { ...metadata, encrypted_credential: "sentinel-secret" };
  };
  const api = createProviderConnectionsApi({
    householdId: "h",
    applicationOrigin: origin,
    service: {
      list: async (input) => [await result(input)],
      linkingReadiness: async () => ({ ready: true }),
      connect: result,
      disconnect: result,
    },
  });
  return {
    api,
    calls: () => calls,
    fail: (value: Error) => {
      error = value;
    },
  };
}
test("connection boundary denies anonymous, cross-origin, media type, streamed size and extra scope", async () => {
  const f = fixture();
  for (const [req, status] of [
    [request({ setupToken: "x" }, { cookie: "" }), 401],
    [request({ setupToken: "x" }, { origin: "https://elsewhere.test" }), 403],
    [request({ setupToken: "x" }, { "sec-fetch-site": "cross-site" }), 403],
    [request({ setupToken: "x" }, { "content-type": "text/plain" }), 415],
    [request({ setupToken: "x".repeat(9000) }), 413],
    [request({ setupToken: "x", householdId: "other" }), 422],
    [
      new Request(origin, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          cookie: "CF_Authorization=owner",
        },
        body: "{",
      }),
      422,
    ],
  ] as const) {
    const response = await f.api.connect(req);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(f.calls(), 0);
  assert.equal(
    (await f.api.connect(request({ setupToken: "x" }, { cookie: "CF_Authorization=reader" })))
      .status,
    403,
  );
});
test("connection responses project metadata and preserve typed errors without secrets", async () => {
  const f = fixture();
  const response = await f.api.list(
    new Request(origin, { headers: { cookie: "CF_Authorization=owner" } }),
  );
  assert.deepEqual(await response.json(), {
    householdId: "h",
    connections: [metadata],
    linking: { ready: true },
  });
  assert.equal((await f.api.connect(request({ setupToken: "x" }))).status, 201);
  for (const [error, status] of [
    [new AccessTokenVerificationError("sentinel-secret"), 401],
    [new ProviderConnectionAccessDeniedError("sentinel-secret"), 403],
    [new ProviderConnectionAlreadyExistsError("sentinel-secret"), 409],
    [new ProviderConnectionInvalidTokenError("sentinel-secret"), 422],
    [new ProviderConnectionClaimUncertainError("sentinel-secret"), 502],
    [new ProviderConnectionClaimsDisabledError("sentinel-secret"), 503],
    [new ProviderConnectionNotFoundError("sentinel-secret"), 404],
    [new TypeError("sentinel-secret"), 500],
    [new Error("sentinel-secret"), 500],
  ] as const) {
    f.fail(error);
    const result = await f.api.connect(request({ setupToken: "x" }));
    assert.equal(result.status, status);
    assert.doesNotMatch(await result.text(), /sentinel|secret/);
  }
});
test("disconnect IDs are bounded and status GET is private", async () => {
  const f = fixture();
  for (const connectionId of [" ", "x".repeat(129), "a\nb"])
    assert.equal((await f.api.disconnect(request({ connectionId }))).status, 422);
  assert.equal(f.calls(), 0);
  assert.equal((await f.api.disconnect(request({ connectionId: "c" }))).status, 200);
  assert.equal((await f.api.list(new Request(origin))).status, 401);
  assert.equal(
    (await f.api.list(new Request(origin, { headers: { cookie: "CF_Authorization=reader" } })))
      .status,
    403,
  );
  assert.equal(
    (
      await f.api.list(
        new Request(origin, {
          headers: {
            cookie: "CF_Authorization=owner",
            origin: "https://elsewhere.test",
          },
        }),
      )
    ).status,
    403,
  );
});
