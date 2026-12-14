import assert from "node:assert/strict";
import test from "node:test";
import { AccessTokenVerificationError } from "../server/access.ts";
import {
  ProviderAccountMappingConflictError,
  ProviderAccountMappingRevisionConflictError,
} from "../storage/provider-account-mappings.ts";
import {
  ProviderMappingAccessDeniedError,
  ProviderMappingAccountNotFoundError,
  ProviderMappingConnectionError,
  ProviderMappingSnapshotConflictError,
} from "../server/provider-mapping-service.ts";
import { createProviderMappingsApi } from "./provider-mappings.ts";
import { ProviderAccountMappingSourceConflictError } from "../storage/provider-account-mappings.ts";

const origin = "https://app.test";
const status = {
  householdId: "household-a",
  localConnectionId: "local",
  connectionState: "connected" as const,
  latestSnapshotId: "snapshot-1",
  latestObservedAt: "2026-01-01T00:00:00.000Z",
  sync: { state: "complete" as const, completedThroughSec: 1700000000 },
  errors: [],
  accounts: [
    {
      providerConnectionId: "institution-1",
      providerAccountId: "provider-account-1",
      name: "Checking",
      currency: "USD",
      balance: "100.00",
      balanceDate: 1700000000,
      metadata: { secret: "omit" },
      snapshotId: "snapshot-1",
      observedAt: "2026-01-01T00:00:00.000Z",
      mapping: null,
    },
  ],
};
const mapping = {
  householdId: "household-a",
  localConnectionId: "local",
  providerConnectionId: "institution-1",
  providerAccountId: "provider-account-1",
  revision: 1,
  ledgerAccountId: "checking-a",
  currency: "USD",
  sourceSnapshotId: "snapshot-1",
  observedAt: "2026-01-01T00:00:00.000Z",
  mappedAt: "2026-02-01T00:00:00.000Z",
  actor: { issuer: "secret", subject: "secret" },
  requestId: "mapping-1",
};
const body = {
  localConnectionId: "local",
  providerConnectionId: "institution-1",
  providerAccountId: "provider-account-1",
  snapshotId: "snapshot-1",
  ledgerAccountId: "checking-a",
  expectedRevision: 0,
  requestId: "mapping-1",
};
function get(headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/provider-mappings?localConnectionId=local`, {
    headers: { cookie: "CF_Authorization=owner", ...headers },
  });
}
function post(value: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/provider-mappings`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      cookie: "CF_Authorization=owner",
      ...headers,
    },
    body: JSON.stringify(value),
  });
}
function fixture() {
  let error: unknown;
  const service = {
    listStaged: async () => {
      if (error) throw error;
      return status;
    },
    save: async () => {
      if (error) throw error;
      return { mapping, replayed: false };
    },
  };
  return {
    api: createProviderMappingsApi({
      service: service as never,
      householdId: "household-a",
      applicationOrigin: origin,
    }),
    fail: (value: unknown) => {
      error = value;
    },
  };
}

test("mapping HTTP boundary enforces origin, auth, exact query/body and no-store", async () => {
  const f = fixture();
  assert.equal((await f.api.list(new Request(origin))).status, 422);
  assert.equal((await f.api.list(get({ cookie: "" }))).status, 401);
  assert.equal((await f.api.list(get({ origin: "https://elsewhere.test" }))).status, 403);
  assert.equal(
    (
      await f.api.list(
        new Request(`${origin}/api/provider-mappings`, {
          headers: { cookie: "CF_Authorization=owner" },
        }),
      )
    ).status,
    422,
  );
  assert.equal((await f.api.save(post({ ...body, householdId: "other" }))).status, 422);
  assert.equal((await f.api.save(post({ ...body, currency: "USD" }))).status, 422);
  assert.equal((await f.api.save(post({ ...body, expectedRevision: -1 }))).status, 422);
  assert.equal((await f.api.save(post(body))).headers.get("cache-control"), "no-store");
});

test("mapping HTTP projects staged data without actor details and maps typed conflicts safely", async () => {
  const f = fixture();
  const listed = await f.api.list(get());
  const listedBody = await listed.json();
  assert.deepEqual(listedBody.accounts[0].mapping, null);
  assert.equal("metadata" in listedBody.accounts[0], false);
  const saved = await f.api.save(post(body));
  assert.equal(saved.status, 201);
  assert.equal("actor" in (await saved.json()), false);
  for (const [error, expected] of [
    [new AccessTokenVerificationError("secret"), 401],
    [new ProviderMappingAccessDeniedError("secret"), 403],
    [new ProviderMappingAccountNotFoundError("secret"), 404],
    [new ProviderMappingConnectionError("secret"), 409],
    [new ProviderMappingSnapshotConflictError("secret"), 409],
    [new ProviderAccountMappingSourceConflictError("secret"), 409],
    [new ProviderAccountMappingRevisionConflictError("secret"), 409],
    [new ProviderAccountMappingConflictError("secret"), 409],
    [new Error("secret"), 500],
  ] as const) {
    f.fail(error);
    const response = await f.api.save(post(body));
    assert.equal(response.status, expected);
    assert.doesNotMatch(await response.text(), /secret|actor|issuer/);
  }
});
