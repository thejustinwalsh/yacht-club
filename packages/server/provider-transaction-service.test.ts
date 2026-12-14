import assert from "node:assert/strict";
import test from "node:test";

import {
  createProviderTransactionService,
  ProviderTransactionAccessDeniedError,
  type ProviderTransactionRepository,
} from "./provider-transaction-service.ts";

const owner = { issuer: "https://access.example.test", subject: "owner" };
const page = {
  snapshotId: "snapshot-1",
  mappingRevision: 1,
  nextCursor: null,
  replacementCandidatesTruncated: false,
  replacementCandidates: [],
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
      matchReviewRequired: false,
    },
  ],
} as const;

function serviceFor(repository: ProviderTransactionRepository, token = "owner") {
  return createProviderTransactionService({
    verifier: {
      async authenticate(value) {
        if (value !== token) throw new Error("invalid token");
        return { issuer: owner.issuer, subject: value };
      },
    },
    memberships: {
      getMembership({ subject, householdId }) {
        if (subject === "owner" && householdId === "household-a") {
          return { householdId, role: "owner" };
        }
        if (subject === "reader" && householdId === "household-a") {
          return { householdId, role: "read-only" };
        }
        return null;
      },
    },
    repository,
  });
}

function request(overrides: Record<string, unknown> = {}) {
  return {
    accessToken: "owner",
    householdId: "household-a",
    localConnectionId: "local-1",
    providerConnectionId: "provider-connection",
    providerAccountId: "provider-account",
    ...overrides,
  };
}

test("owner reads staged transactions with server-scoped repository input", async () => {
  let received: unknown;
  const repository: ProviderTransactionRepository = {
    listStagedTransactions(input) {
      received = input;
      return page;
    },
    commitProviderLedgerImport() {
      throw new Error("not called");
    },
  };

  const result = await serviceFor(repository).listStagedTransactions({
    ...request(),
    snapshotId: "snapshot-1",
    cursor: "cursor-1",
    pageSize: 25,
  });
  assert.deepEqual(result, page);
  assert.deepEqual(received, {
    householdId: "household-a",
    localConnectionId: "local-1",
    providerConnectionId: "provider-connection",
    providerAccountId: "provider-account",
    snapshotId: "snapshot-1",
    cursor: "cursor-1",
    pageSize: 25,
  });
  await serviceFor(repository).listStagedTransactions({ ...request(), replacementQuery: "rent%" });
  assert.deepEqual(received, {
    householdId: "household-a",
    localConnectionId: "local-1",
    providerConnectionId: "provider-connection",
    providerAccountId: "provider-account",
    replacementQuery: "rent%",
  });
});

test("authorization happens before staged reads or commits", async () => {
  let reads = 0;
  let writes = 0;
  const repository: ProviderTransactionRepository = {
    listStagedTransactions() {
      reads += 1;
      return page;
    },
    commitProviderLedgerImport() {
      writes += 1;
      return { importedSourceIds: [], createdCount: 0, replayed: false };
    },
  };
  const service = serviceFor(repository);
  await assert.rejects(
    service.listStagedTransactions(request({ householdId: "household-b" })),
    ProviderTransactionAccessDeniedError,
  );
  await assert.rejects(
    serviceFor(repository, "reader").listStagedTransactions(request({ accessToken: "reader" })),
    ProviderTransactionAccessDeniedError,
  );
  await assert.rejects(
    service.commitProviderLedgerImport({
      ...request({ householdId: "household-b" }),
      snapshotId: "snapshot-1",
      mappingRevision: 1,
      requestId: "request-1",
      approvals: [
        { providerTransactionId: "transaction-1", revision: 1, classification: "purchase" },
      ],
    }),
    ProviderTransactionAccessDeniedError,
  );
  assert.equal(reads, 0);
  assert.equal(writes, 0);
});

test("commit passes only transaction references and explicit classifications with verified actor", async () => {
  let received: unknown;
  let receivedActor: unknown;
  const result = {
    importedSourceIds: ["source-1"],
    createdCount: 1,
    replayed: true,
  };
  const repository: ProviderTransactionRepository = {
    listStagedTransactions() {
      return page;
    },
    commitProviderLedgerImport(input, actor) {
      received = input;
      receivedActor = actor;
      return result;
    },
  };
  const returned = await serviceFor(repository).commitProviderLedgerImport({
    ...request(),
    snapshotId: "snapshot-1",
    mappingRevision: 1,
    requestId: "request-1",
    approvals: [{ providerTransactionId: "transaction-1", revision: 1, classification: "refund" }],
  });
  assert.equal(returned, result);
  assert.deepEqual(received, {
    householdId: "household-a",
    localConnectionId: "local-1",
    providerConnectionId: "provider-connection",
    providerAccountId: "provider-account",
    snapshotId: "snapshot-1",
    mappingRevision: 1,
    requestId: "request-1",
    approvals: [{ providerTransactionId: "transaction-1", revision: 1, classification: "refund" }],
  });
  assert.deepEqual(receivedActor, owner);
});

test("mapping, stale snapshot, and replay errors propagate unchanged", async () => {
  const mappingError = new Error("mapping conflict");
  const staleError = new Error("snapshot stale");
  const replayError = new Error("request replay conflict");
  const repository: ProviderTransactionRepository = {
    listStagedTransactions() {
      throw staleError;
    },
    commitProviderLedgerImport(input) {
      if (input.requestId === "mapping") throw mappingError;
      if (input.requestId === "replay") throw replayError;
      throw staleError;
    },
  };
  const service = serviceFor(repository);
  await assert.rejects(service.listStagedTransactions(request()), (error) => error === staleError);
  for (const [requestId, expected] of [
    ["mapping", mappingError],
    ["replay", replayError],
  ] as const) {
    await assert.rejects(
      service.commitProviderLedgerImport({
        ...request(),
        snapshotId: "snapshot-1",
        mappingRevision: 1,
        requestId,
        approvals: [
          { providerTransactionId: "transaction-1", revision: 1, classification: "purchase" },
        ],
      }),
      (error) => error === expected,
    );
  }
});
