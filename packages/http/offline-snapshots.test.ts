import { strict as assert } from "node:assert";
import test from "node:test";
import { AccessTokenVerificationError } from "../server/access.ts";
import {
  OfflineSnapshotAuthorizationError,
  OfflineSnapshotUnavailableError,
  type createOfflineSnapshotService,
} from "../server/offline-snapshot-service.ts";
import { createOfflineSnapshotHandler } from "./offline-snapshots.ts";

const origin = "https://yacht.example.test";
const householdId = "household-synthetic";
type Issue = ReturnType<typeof createOfflineSnapshotService>["issue"];
const snapshot = {
  context: { format: 1 },
  plan: { setupRevision: 1 },
  authorization: { keyId: "test", signature: "sig" },
} as unknown as Awaited<ReturnType<Issue>>;

function request(body: string, init: RequestInit = {}) {
  return new Request(`${origin}/api/offline-snapshots`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      cookie: "CF_Authorization=access-token",
      ...(init.headers ?? {}),
    },
    body,
    ...init,
  });
}

function handler(issue: Issue) {
  return createOfflineSnapshotHandler({
    applicationOrigin: origin,
    householdId,
    service: { issue },
  });
}

async function json(response: Response) {
  return (await response.json()) as Record<string, unknown>;
}

test("issues a server-scoped snapshot and keeps read-only authorization opaque", async () => {
  let received: { accessToken: string; householdId: string; deviceId: string } | undefined;
  const response = await handler((input) => {
    received = input;
    return Promise.resolve(snapshot);
  })(request(JSON.stringify({ deviceId: "ABCDEFGHIJKLMNOPQRSTUV" })));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("vary"), "Cookie, Cf-Access-Jwt-Assertion");
  assert.deepEqual(await json(response), snapshot);
  assert.deepEqual(received, {
    accessToken: "access-token",
    householdId,
    deviceId: "ABCDEFGHIJKLMNOPQRSTUV",
  });
});

test("rejects wrong method and cross-origin requests before service access", async () => {
  let called = false;
  const issue = () => {
    called = true;
    return Promise.resolve(snapshot);
  };
  const get = await handler(issue)(
    new Request(`${origin}/api/offline-snapshots`, { method: "GET", headers: { origin } }),
  );
  assert.equal(get.status, 405);
  const cross = await handler(issue)(
    request(JSON.stringify({ deviceId: "ABCDEFGHIJKLMNOPQRSTUV" }), {
      headers: { origin: "https://evil.example.test" },
    }),
  );
  assert.equal(cross.status, 403);
  assert.equal(called, false);
  assert.equal(get.headers.get("cache-control"), "no-store");
});

test("rejects oversized, malformed, and client-scoped request fields", async () => {
  const issue = () => {
    throw new Error("must not issue");
  };
  const oversized = await handler(issue)(
    request(JSON.stringify({ deviceId: "ABCDEFGHIJKLMNOPQRSTUV", padding: "x".repeat(2000) })),
  );
  assert.equal(oversized.status, 413);
  const malformed = await handler(issue)(request("not json"));
  assert.equal(malformed.status, 400);
  const unknown = await handler(issue)(
    request(JSON.stringify({ deviceId: "ABCDEFGHIJKLMNOPQRSTUV", householdId })),
  );
  assert.equal(unknown.status, 400);
  const noBody = await handler(issue)(request(""));
  assert.equal(noBody.status, 400);
});

test("maps authentication, authorization, plan readiness, and unexpected failures safely", async () => {
  const cases = [
    [new AccessTokenVerificationError(), 401],
    [new OfflineSnapshotAuthorizationError(), 403],
    [new OfflineSnapshotUnavailableError(), 409],
    [new Error("private failure"), 503],
  ] as const;
  for (const [error, status] of cases) {
    const response = await handler(() => {
      throw error;
    })(request(JSON.stringify({ deviceId: "ABCDEFGHIJKLMNOPQRSTUV" })));
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await json(response);
    assert.equal(Object.keys(body).length, 1);
    assert.equal(typeof body.error, "string");
    assert.equal(String(body.error).includes("private"), false);
  }
});
