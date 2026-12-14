import assert from "node:assert/strict";
import test from "node:test";

import { AccessTokenVerificationError } from "../server/access.ts";
import { AgentCredentialAuthorizationError } from "../server/agent-credential-service.ts";
import { createAgentCredentialsApi } from "./agent-credentials-handler.ts";

const origin = "https://app.test";
const credential = {
  id: "credential-a",
  grantId: "grant-a",
  tokenDigest: "sentinel-digest-must-not-leak",
  createdAt: "2026-09-30T00:00:00.000Z",
  revokedAt: "2026-10-01T00:00:00.000Z",
};

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/agent/credentials`, {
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
  const api = createAgentCredentialsApi({
    applicationOrigin: origin,
    householdId: "household-a",
    service: {
      async issue() {
        return {
          token: "unused",
          credentialId: "credential-a",
          grantId: "grant-a",
          agentId: "agent-a",
        };
      },
      async revoke(input) {
        calls++;
        assert.equal(input.accessToken, "owner");
        assert.equal(input.householdId, "household-a");
        if (error) throw error;
        return credential;
      },
      async list(input) {
        assert.equal(input.accessToken, "owner");
        return {
          credentials: [
            {
              credentialId: "credential-a",
              grantId: "grant-a",
              createdAt: credential.createdAt,
              revokedAt: credential.revokedAt,
            },
          ],
          nextCursor: null,
        };
      },
    },
  });
  return {
    api,
    calls: () => calls,
    fail: (next: Error | null) => (error = next),
  };
}

test("revoke boundary validates exact input and projects no digest or caller scope", async () => {
  const f = fixture();
  for (const [input, status] of [
    [{ action: "revoke", credentialId: "credential-a" }, 200],
    [{ action: "revoke", credentialId: "credential-a", householdId: "other" }, 422],
    [{ action: "list", credentialId: "credential-a" }, 422],
    [{ action: "revoke", credentialId: "" }, 422],
    [{ action: "revoke" }, 422],
  ] as const) {
    const response = await f.api.handle(request(input));
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    if (status === 200) {
      const text = await response.text();
      assert.deepEqual(JSON.parse(text), {
        credentialId: "credential-a",
        revokedAt: credential.revokedAt,
      });
      assert.doesNotMatch(text, /sentinel-digest/);
    }
  }
  assert.equal(f.calls(), 1);
});

test("issuance remains available alongside revoke with the full handoff contract", async () => {
  const f = fixture();
  const response = await f.api.handle(request({ grantId: "grant-a" }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(Object.keys(await response.json()).sort(), [
    "agentId",
    "credentialId",
    "grantId",
    "token",
  ]);
  assert.equal((await f.api.handle(request({ grantId: "grant-a", actor: "forged" }))).status, 422);
});

test("list boundary accepts only grant and cursor and returns public metadata", async () => {
  const f = fixture();
  const response = await f.api.handle(request({ action: "list", grantId: "grant-a" }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    credentials: [
      {
        credentialId: "credential-a",
        grantId: "grant-a",
        createdAt: credential.createdAt,
        revokedAt: credential.revokedAt,
      },
    ],
    nextCursor: null,
  });
  assert.equal(
    (await f.api.handle(request({ action: "list", grantId: "grant-a", cursor: "bad cursor" })))
      .status,
    422,
  );
});

test("revoke boundary denies anonymous, cross-origin, and service authorization failures", async () => {
  const f = fixture();
  for (const [headers, status] of [
    [{ cookie: "" }, 401],
    [{ origin: "https://elsewhere.test" }, 403],
    [{ "sec-fetch-site": "cross-site" }, 403],
    [{ "content-type": "text/plain" }, 415],
  ] as const) {
    assert.equal(
      (await f.api.handle(request({ action: "revoke", credentialId: "credential-a" }, headers)))
        .status,
      status,
    );
  }
  for (const [error, status] of [
    [new AccessTokenVerificationError("secret"), 401],
    [new AgentCredentialAuthorizationError("secret"), 403],
    [new RangeError("secret"), 404],
    [new TypeError("secret"), 422],
    [new Error("secret"), 500],
  ] as const) {
    f.fail(error);
    const response = await f.api.handle(
      request({ action: "revoke", credentialId: "credential-a" }),
    );
    assert.equal(response.status, status);
    assert.doesNotMatch(await response.text(), /secret/);
  }
});
