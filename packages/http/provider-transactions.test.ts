import assert from "node:assert/strict";
import test from "node:test";

import { AccessTokenVerificationError } from "../server/access.ts";
import { ProviderTransactionAccessDeniedError } from "../server/provider-transaction-service.ts";
import {
  ProviderLedgerImportConflictError,
  ProviderLedgerImportFenceError,
  ProviderLedgerImportMalformedError,
} from "../storage/provider-ledger-import.ts";
import {
  ProviderStagedTransactionsAccountNotFoundError,
  ProviderStagedTransactionsConflictError,
  ProviderStagedTransactionsCursorError,
  ProviderStagedTransactionsSnapshotNotFoundError,
} from "../storage/provider-staged-transactions.ts";
import { createProviderTransactionsApi } from "./provider-transactions.ts";

const origin = "https://app.test";
const page = {
  snapshotId: "snapshot-1",
  mappingRevision: 1,
  nextCursor: null,
  replacementCandidatesTruncated: false,
  replacementCandidates: [
    {
      sourceId: "source-1",
      providerTransactionId: "old-provider-transaction",
      description: "Synthetic prior source",
      postedAt: "2028-02-01T12:00:00.000Z",
      amount: { currency: "USD", minor: "1234" },
      classification: "purchase",
      postingStatus: "posted",
    },
  ],
  transactions: [
    {
      providerConnectionId: "provider-connection",
      providerAccountId: "provider-account",
      providerTransactionId: "transaction-1",
      revision: 1,
      sourceSnapshotId: "snapshot-1",
      amount: "-12.34",
      currency: "USD",
      description: "Synthetic purchase",
      postedAt: "2028-03-01T12:00:00.000Z",
      pending: false,
      mappingRevision: 1,
      ledgerAccountId: "ledger-account",
      importedSourceId: null,
      priorImportedSources: [],
      matchReviewRequired: true,
    },
  ],
} as const;
const body = {
  localConnectionId: "local-1",
  providerConnectionId: "provider-connection",
  providerAccountId: "provider-account",
  snapshotId: "snapshot-1",
  mappingRevision: 1,
  requestId: "request-1",
  approvals: [
    {
      providerTransactionId: "transaction-1",
      revision: 1,
      classification: "purchase",
    },
  ],
};

function get(
  query = "localConnectionId=local-1&providerConnectionId=provider-connection&providerAccountId=provider-account",
  headers: Record<string, string> = {},
) {
  return new Request(`${origin}/api/connections/simplefin/transactions?${query}`, {
    headers: { cookie: "CF_Authorization=owner", ...headers },
  });
}

function post(value: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/connections/simplefin/transactions`, {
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
  let receivedCommit: unknown;
  const service = {
    listStagedTransactions: async () => {
      if (error) throw error;
      return page;
    },
    commitProviderLedgerImport: async (input: unknown) => {
      if (error) throw error;
      receivedCommit = input;
      return { importedSourceIds: ["source-1"], createdCount: 1, replayed: false };
    },
  };
  return {
    api: createProviderTransactionsApi({
      service: service as never,
      householdId: "household-a",
      applicationOrigin: origin,
    }),
    fail: (value: unknown) => {
      error = value;
    },
    commit: () => receivedCommit,
  };
}

test("transaction HTTP boundary enforces origin, auth, exact query/body and no-store", async () => {
  const f = fixture();
  assert.equal((await f.api.list(new Request(origin))).status, 422);
  assert.equal(
    (
      await f.api.list(
        get(
          "localConnectionId=local-1&providerConnectionId=provider-connection&providerAccountId=provider-account",
          { cookie: "" },
        ),
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await f.api.list(
        get(
          "localConnectionId=local-1&providerConnectionId=x&providerAccountId=y&replacementQuery=" +
            "x".repeat(121),
        ),
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await f.api.list(
        get(
          "localConnectionId=local-1&providerConnectionId=provider-connection&providerAccountId=provider-account&providerAccountId=duplicate",
        ),
      )
    ).status,
    422,
  );
  assert.equal(
    (await f.api.list(get(undefined, { origin: "https://elsewhere.test" }))).status,
    403,
  );
  assert.equal(
    (
      await f.api.list(
        get("localConnectionId=local-1&providerConnectionId=x&providerAccountId=y&pageSize=0"),
      )
    ).status,
    422,
  );
  assert.equal((await f.api.commit(post({ ...body, actor: "forged" }))).status, 422);
  assert.equal((await f.api.commit(post({ ...body, mappingRevision: 0 }))).status, 422);
  assert.equal(
    (
      await f.api.commit(
        post({
          ...body,
          approvals: [{ ...body.approvals[0], confirmedSeparateEntry: false }],
        }),
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await f.api.commit(
        post({
          ...body,
          approvals: [
            {
              ...body.approvals[0],
              confirmedSeparateEntry: true,
              replacesSourceId: "source-1",
            },
          ],
        }),
      )
    ).status,
    422,
  );
  assert.equal(
    (await f.api.commit(post({ ...body, approvals: [{ ...body.approvals[0], amount: "99" }] })))
      .status,
    422,
  );
  assert.equal((await f.api.commit(post(body))).headers.get("cache-control"), "no-store");
});

test("transaction HTTP projects staged data and strips no server authority fields", async () => {
  const f = fixture();
  const listed = await f.api.list(get());
  assert.equal(listed.status, 200);
  assert.deepEqual(await listed.json(), page);
  const committed = await f.api.commit(post(body));
  assert.equal(committed.status, 201);
  assert.deepEqual(f.commit(), {
    accessToken: "owner",
    householdId: "household-a",
    ...body,
  });
  assert.doesNotMatch(await committed.text(), /actor|issuer|secret/);
  const acknowledged = await f.api.commit(
    post({
      ...body,
      requestId: "request-new-entry",
      approvals: [{ ...body.approvals[0], confirmedSeparateEntry: true }],
    }),
  );
  assert.equal(acknowledged.status, 201);
  assert.deepEqual(
    (f.commit() as { approvals: readonly Readonly<Record<string, unknown>>[] }).approvals[0],
    { ...body.approvals[0], confirmedSeparateEntry: true },
  );
});

test("transaction HTTP whitelists repository DTO fields", async () => {
  const f = fixture();
  const injected = {
    ...page,
    transactions: [{ ...page.transactions[0], internalPayload: "omit" }],
    replacementCandidates: [{ ...page.replacementCandidates[0], internalPayload: "omit" }],
  };
  const api = createProviderTransactionsApi({
    service: {
      listStagedTransactions: async () => injected,
      commitProviderLedgerImport: async () => ({
        importedSourceIds: [],
        createdCount: 0,
        replayed: true,
      }),
    } as never,
    householdId: "household-a",
    applicationOrigin: origin,
  });
  const response = await api.list(get());
  const result = await response.json();
  assert.equal("internalPayload" in result.transactions[0], false);
  assert.equal(result.transactions[0].importedSourceId, null);
  assert.equal("internalPayload" in result.replacementCandidates[0], false);
  assert.deepEqual(result.replacementCandidates[0].amount, { currency: "USD", minor: "1234" });
  assert.equal(f.commit(), undefined);
});

test("transaction HTTP rejects opening-balance approvals", async () => {
  const f = fixture();
  assert.equal(
    (
      await f.api.commit(
        post({
          ...body,
          approvals: [{ ...body.approvals[0], classification: "opening-balance" }],
        }),
      )
    ).status,
    422,
  );
});

test("typed authentication, staging, fence, and replay errors map to safe statuses", async () => {
  const f = fixture();
  const cases: readonly [unknown, number, "list" | "commit"][] = [
    [new AccessTokenVerificationError("secret"), 401, "list"],
    [new ProviderTransactionAccessDeniedError("secret"), 403, "list"],
    [new ProviderStagedTransactionsAccountNotFoundError("secret"), 404, "list"],
    [new ProviderStagedTransactionsSnapshotNotFoundError("secret"), 404, "list"],
    [new ProviderStagedTransactionsConflictError("secret"), 409, "list"],
    [new ProviderStagedTransactionsCursorError("secret"), 409, "list"],
    [new ProviderLedgerImportConflictError("secret"), 409, "commit"],
    [new ProviderLedgerImportFenceError("secret"), 409, "commit"],
    [new ProviderLedgerImportMalformedError("secret"), 422, "commit"],
    [new Error("secret"), 500, "commit"],
  ];
  for (const [error, expected, method] of cases) {
    f.fail(error);
    const response = method === "list" ? await f.api.list(get()) : await f.api.commit(post(body));
    assert.equal(response.status, expected);
    assert.doesNotMatch(await response.text(), /secret|actor|issuer/);
  }
});
