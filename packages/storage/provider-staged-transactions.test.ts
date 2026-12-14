import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ProviderObservationsStore } from "./provider-observations.ts";
import type { SimpleFinTransaction } from "../server/simplefin.ts";
import {
  ProviderStagedTransactionsAccountNotFoundError,
  ProviderStagedTransactionsConflictError,
  ProviderStagedTransactionsCursorError,
  ProviderStagedTransactionsMalformedError,
  ProviderStagedTransactionsSnapshotNotFoundError,
  ProviderStagedTransactionsStore,
} from "./provider-staged-transactions.ts";
import { openStorage } from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const observedAt = "2026-01-01T00:00:00.000Z";

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-staged-transactions-"));
  const path = join(directory, "app.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "household-a", name: "Synthetic A" });
  storage.createHousehold({ id: "household-b", name: "Synthetic B" });
  storage
    .forHousehold("household-a")
    .createAccount({ id: "ledger-usd", name: "Checking", kind: "depository", currency: "USD" });
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  db.prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)").run(
    "household-a",
    "local-a",
    "simplefin",
    "a".repeat(64),
    "connected",
    "synthetic",
    observedAt,
    observedAt,
    null,
  );
  const stage = (snapshotId: string, transactions: readonly SimpleFinTransaction[]) => {
    new ProviderObservationsStore(db).saveSnapshot({
      householdId: "household-a",
      localConnectionId: "local-a",
      snapshotId,
      observedAt,
      accounts: {
        connections: [{ connectionId: "institution-a", name: "Synthetic institution" }],
        errors: [],
        accounts: [
          {
            id: "provider-account-a",
            connectionId: "institution-a",
            name: "Synthetic checking",
            currency: "USD",
            balance: "100.00",
            balanceDate: 1700000000,
            metadata: {},
            transactions,
          },
        ],
      },
    });
  };
  stage("snapshot-1", [
    {
      id: "a:b",
      amount: "1.2300",
      posted: 1700000000,
      pending: true,
      description: "Pending purchase",
    },
    { id: "a", amount: "2.00", posted: 1700000100, pending: false, description: "Older purchase" },
  ]);
  stage("snapshot-2", [
    {
      id: "a:b",
      amount: "1.25",
      posted: 1700000000,
      pending: false,
      description: "Posted purchase",
    },
  ]);
  db.close();
  return {
    path,
    storage,
    cleanup: () => {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

const input = {
  householdId: "household-a",
  localConnectionId: "local-a",
  providerConnectionId: "institution-a",
  providerAccountId: "provider-account-a",
} as const;

test("projects latest transaction revisions, retains omitted records, preserves exact strings, and pages with opaque scoped cursors", () => {
  const f = fixture();
  try {
    const db = new DatabaseSync(f.path, { enableForeignKeyConstraints: true });
    const store = new ProviderStagedTransactionsStore(db);
    const first = store.list({ ...input, pageSize: 1 });
    assert.equal(first.transactions.length, 1);
    assert.equal(first.transactions[0]?.providerTransactionId, "a");
    assert.equal(first.transactions[0]?.amount, "2.00");
    assert.equal(first.transactions[0]?.pending, false);
    assert.equal(first.snapshotId, "snapshot-2");
    assert.equal(first.mappingRevision, null);
    assert.ok(first.nextCursor);
    const second = store.list({ ...input, pageSize: 1, cursor: first.nextCursor! });
    assert.equal(second.transactions[0]?.providerTransactionId, "a:b");
    assert.equal(second.transactions[0]?.amount, "1.25");
    assert.equal(second.transactions[0]?.postedAt, "2023-11-14T22:13:20.000Z");
    assert.equal(second.transactions[0]?.sourceSnapshotId, "snapshot-2");
    assert.equal(second.transactions[0]?.mappingRevision, null);
    assert.equal(second.transactions[0]?.ledgerAccountId, null);
    assert.equal(second.nextCursor, null);
    db.close();
  } finally {
    f.cleanup();
  }
});

test("rejects missing snapshots, unknown accounts, and cursors from another scope", () => {
  const f = fixture();
  try {
    const db = new DatabaseSync(f.path, { enableForeignKeyConstraints: true });
    const store = new ProviderStagedTransactionsStore(db);
    assert.throws(
      () => store.list({ ...input, snapshotId: "missing" }),
      ProviderStagedTransactionsSnapshotNotFoundError,
    );
    assert.throws(
      () => store.list({ ...input, providerAccountId: "missing" }),
      ProviderStagedTransactionsAccountNotFoundError,
    );
    const cursor = store.list({ ...input, pageSize: 1 }).nextCursor!;
    assert.throws(
      () => store.list({ ...input, providerAccountId: "other", cursor }),
      ProviderStagedTransactionsCursorError,
    );
    assert.throws(() => store.list({ ...input, pageSize: 101 }), RangeError);
    assert.throws(() => store.list({ ...input, replacementQuery: "q".repeat(121) }), TypeError);
    assert.throws(
      () => store.list({ ...input, snapshotId: "snapshot-1" }),
      ProviderStagedTransactionsConflictError,
    );
    db.close();
  } finally {
    f.cleanup();
  }
});

test("rejects continuations after a newer snapshot or mapping revision and rejects malformed source payloads", () => {
  const f = fixture();
  try {
    const db = new DatabaseSync(f.path, { enableForeignKeyConstraints: true });
    const store = new ProviderStagedTransactionsStore(db);
    const first = store.list({ ...input, pageSize: 1 });
    const stage = new ProviderObservationsStore(db);
    stage.saveSnapshot({
      householdId: "household-a",
      localConnectionId: "local-a",
      snapshotId: "snapshot-3",
      observedAt: "2026-01-02T00:00:00.000Z",
      accounts: {
        connections: [{ connectionId: "institution-a", name: "Synthetic institution" }],
        errors: [],
        accounts: [
          {
            id: "provider-account-a",
            connectionId: "institution-a",
            name: "Synthetic checking",
            currency: "USD",
            balance: "100.00",
            balanceDate: 1700000000,
            metadata: {},
            transactions: [],
          },
        ],
      },
    });
    assert.throws(
      () => store.list({ ...input, pageSize: 1, cursor: first.nextCursor! }),
      ProviderStagedTransactionsConflictError,
    );
    const afterSnapshot = store.list({ ...input, pageSize: 1 });
    f.storage.providerAccountMappings(actor).saveMapping({
      householdId: "household-a",
      localConnectionId: "local-a",
      providerConnectionId: "institution-a",
      providerAccountId: "provider-account-a",
      ledgerAccountId: "ledger-usd",
      currency: "USD",
      sourceSnapshotId: "snapshot-3",
      observedAt: "2026-01-02T00:00:00.000Z",
      mappedAt: "2026-01-02T00:00:00.000Z",
      expectedRevision: 0,
      requestId: "mapping-after-sync",
    });
    assert.throws(
      () => store.list({ ...input, pageSize: 1, cursor: afterSnapshot.nextCursor! }),
      ProviderStagedTransactionsConflictError,
    );
    const malformed = new ProviderStagedTransactionsStore(db);
    db.prepare(
      "UPDATE provider_transaction_observations SET payload_json=? WHERE provider_transaction_id=? AND revision=?",
    ).run(
      JSON.stringify({
        id: "a:b",
        amount: "01",
        posted: 1700000000,
        pending: false,
        description: "bad",
        currency: "USD",
      }),
      "a:b",
      2,
    );
    assert.throws(() => malformed.list({ ...input }), ProviderStagedTransactionsMalformedError);
    db.close();
  } finally {
    f.cleanup();
  }
});

test("attaches the current mapping without changing staged source rows", () => {
  const f = fixture();
  try {
    const db = new DatabaseSync(f.path, { enableForeignKeyConstraints: true });
    f.storage.providerAccountMappings(actor).saveMapping({
      householdId: "household-a",
      localConnectionId: "local-a",
      providerConnectionId: "institution-a",
      providerAccountId: "provider-account-a",
      ledgerAccountId: "ledger-usd",
      currency: "USD",
      sourceSnapshotId: "snapshot-2",
      observedAt,
      mappedAt: observedAt,
      expectedRevision: 0,
      requestId: "mapping-1",
    });
    const page = new ProviderStagedTransactionsStore(db).list({ ...input });
    assert.equal(page.transactions[0]?.mappingRevision, 1);
    assert.equal(page.transactions[0]?.ledgerAccountId, "ledger-usd");
    const count = db
      .prepare("SELECT count(*) AS n FROM provider_transaction_observations")
      .get() as { n: number };
    assert.equal(count.n, 3);
    db.close();
  } finally {
    f.cleanup();
  }
});

test("marks new posted rows for explicit resolution while active same-account imports remain candidates across remapping", () => {
  const f = fixture();
  try {
    const db = new DatabaseSync(f.path, { enableForeignKeyConstraints: true });
    const mappings = f.storage.providerAccountMappings(actor);
    mappings.saveMapping({
      householdId: "household-a",
      localConnectionId: "local-a",
      providerConnectionId: "institution-a",
      providerAccountId: "provider-account-a",
      ledgerAccountId: "ledger-usd",
      currency: "USD",
      sourceSnapshotId: "snapshot-2",
      observedAt,
      mappedAt: observedAt,
      expectedRevision: 0,
      requestId: "mapping-before-import",
    });
    const imported = f.storage.commitProviderLedgerImport(
      {
        householdId: "household-a",
        localConnectionId: "local-a",
        providerConnectionId: "institution-a",
        providerAccountId: "provider-account-a",
        snapshotId: "snapshot-2",
        mappingRevision: 1,
        requestId: "existing-import",
        approvals: [{ providerTransactionId: "a", revision: 1, classification: "income" }],
      },
      actor,
    );
    const store = new ProviderStagedTransactionsStore(db);
    const page = store.list({ ...input });
    assert.equal(
      page.transactions.find((transaction) => transaction.providerTransactionId === "a")
        ?.matchReviewRequired,
      false,
    );
    assert.equal(
      page.transactions.find((transaction) => transaction.providerTransactionId === "a:b")
        ?.matchReviewRequired,
      true,
    );

    mappings.saveMapping({
      householdId: "household-a",
      localConnectionId: "local-a",
      providerConnectionId: "institution-a",
      providerAccountId: "provider-account-a",
      ledgerAccountId: "ledger-usd",
      currency: "USD",
      sourceSnapshotId: "snapshot-2",
      observedAt,
      mappedAt: observedAt,
      expectedRevision: 1,
      requestId: "mapping-same-account-again",
    });
    const remapped = store.list({ ...input, replacementQuery: "Older" });
    assert.equal(remapped.mappingRevision, 2);
    assert.equal(
      remapped.transactions.find((transaction) => transaction.providerTransactionId === "a:b")
        ?.matchReviewRequired,
      true,
    );
    assert.equal(
      remapped.replacementCandidates?.some(
        (candidate) => candidate.sourceId === imported.importedSourceIds[0],
      ),
      true,
    );
    db.close();
  } finally {
    f.cleanup();
  }
});

test("staged replacement options expose only active unsuperseded prior imports", () => {
  const f = fixture();
  try {
    const db = new DatabaseSync(f.path, { enableForeignKeyConstraints: true });
    f.storage.providerAccountMappings(actor).saveMapping({
      householdId: "household-a",
      localConnectionId: "local-a",
      providerConnectionId: "institution-a",
      providerAccountId: "provider-account-a",
      ledgerAccountId: "ledger-usd",
      currency: "USD",
      sourceSnapshotId: "snapshot-2",
      observedAt,
      mappedAt: observedAt,
      expectedRevision: 0,
      requestId: "mapping-history",
    });
    const source = (
      sourceId: string,
      postingStatus: "pending" | "posted",
      supersedesSourceId: string | null = null,
    ) =>
      db
        .prepare(
          `INSERT INTO ledger_source_observations
           (household_id,source_id,account_id,posted_at,amount_minor,currency,posting_status,classification,supersedes_source_id,observed_at,observed_by_issuer,observed_by_subject)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          "household-a",
          sourceId,
          "ledger-usd",
          "2023-11-14T22:13:20.000Z",
          postingStatus === "pending" ? "123" : "125",
          "USD",
          postingStatus,
          "purchase",
          supersedesSourceId,
          observedAt,
          actor.issuer,
          actor.subject,
        );
    source("source-pending", "pending");
    source("source-posted", "posted", "source-pending");
    const provenance = db.prepare(
      `INSERT INTO provider_ledger_import_provenance
       (household_id,local_connection_id,provider_connection_id,provider_account_id,provider_transaction_id,observation_revision,source_id,snapshot_id,mapping_revision,request_id,created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    );
    const requestReceipt = db.prepare(
      "INSERT INTO provider_ledger_import_requests(household_id,request_id,payload_hash,actor_issuer,actor_subject,result_json,created_at) VALUES(?,?,?,?,?,?,?)",
    );
    requestReceipt.run(
      "household-a",
      "import-pending",
      "hash-pending",
      actor.issuer,
      actor.subject,
      JSON.stringify({ importedSourceIds: ["source-pending"], createdCount: 1, replayed: false }),
      observedAt,
    );
    requestReceipt.run(
      "household-a",
      "import-posted",
      "hash-posted",
      actor.issuer,
      actor.subject,
      JSON.stringify({ importedSourceIds: ["source-posted"], createdCount: 1, replayed: false }),
      observedAt,
    );
    assert.ok(
      db
        .prepare(
          "SELECT 1 FROM provider_transaction_observations WHERE household_id=? AND connection_id=? AND provider_connection_id=? AND provider_account_id=? AND provider_transaction_id=? AND revision=?",
        )
        .get("household-a", "local-a", "institution-a", "provider-account-a", "a:b", 1),
    );
    assert.ok(
      db
        .prepare(
          "SELECT 1 FROM provider_account_mappings WHERE household_id=? AND local_connection_id=? AND provider_connection_id=? AND provider_account_id=? AND revision=?",
        )
        .get("household-a", "local-a", "institution-a", "provider-account-a", 1),
    );
    provenance.run(
      "household-a",
      "local-a",
      "institution-a",
      "provider-account-a",
      "a:b",
      1,
      "source-pending",
      "snapshot-1",
      1,
      "import-pending",
      observedAt,
    );
    provenance.run(
      "household-a",
      "local-a",
      "institution-a",
      "provider-account-a",
      "a:b",
      2,
      "source-posted",
      "snapshot-2",
      1,
      "import-posted",
      observedAt,
    );

    new ProviderObservationsStore(db).saveSnapshot({
      householdId: "household-a",
      localConnectionId: "local-a",
      snapshotId: "snapshot-3",
      observedAt: "2026-01-02T00:00:00.000Z",
      accounts: {
        connections: [{ connectionId: "institution-a", name: "Synthetic institution" }],
        errors: [],
        accounts: [
          {
            id: "provider-account-a",
            connectionId: "institution-a",
            name: "Synthetic checking",
            currency: "USD",
            balance: "100.00",
            balanceDate: 1700000000,
            metadata: {},
            transactions: [
              {
                id: "a:b",
                amount: "1.30",
                posted: 1700000000,
                pending: false,
                description: "Corrected purchase",
              },
            ],
          },
        ],
      },
    });

    const transaction = new ProviderStagedTransactionsStore(db)
      .list({ ...input })
      .transactions.find((item) => item.providerTransactionId === "a:b");
    assert.equal(transaction?.revision, 3);
    assert.equal(transaction?.importedSourceId, null);
    assert.deepEqual(transaction?.priorImportedSources, [
      {
        sourceId: "source-posted",
        revision: 2,
        postingStatus: "posted",
        ledgerAccountId: "ledger-usd",
      },
    ]);
    const candidates = new ProviderStagedTransactionsStore(db).list({
      ...input,
      replacementQuery: "posted purchase",
    });
    assert.equal(candidates.replacementCandidatesTruncated, false);
    assert.deepEqual(candidates.replacementCandidates, [
      {
        sourceId: "source-posted",
        providerTransactionId: "a:b",
        description: "Posted purchase",
        postedAt: "2023-11-14T22:13:20.000Z",
        amount: { currency: "USD", minor: "125" },
        classification: "purchase",
        postingStatus: "posted",
      },
    ]);
    assert.deepEqual(
      new ProviderStagedTransactionsStore(db).list({ ...input, replacementQuery: "posted%" })
        .replacementCandidates,
      [],
      "search terms are literal and do not treat SQL wildcards specially",
    );
    assert.equal(
      new ProviderStagedTransactionsStore(db).list({ ...input }).replacementCandidates,
      undefined,
      "candidate sources are not fetched unless the caller explicitly searches",
    );
    db.prepare(
      `INSERT INTO ledger_source_observations
       (household_id,source_id,account_id,posted_at,amount_minor,currency,posting_status,classification,supersedes_source_id,observed_at,observed_by_issuer,observed_by_subject)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      "household-a",
      "pair-peer",
      "ledger-usd",
      "2023-11-14T22:13:20.000Z",
      "125",
      "USD",
      "posted",
      "transfer",
      null,
      observedAt,
      actor.issuer,
      actor.subject,
    );
    db.prepare(
      `INSERT INTO ledger_reconciliation_pairs
       (household_id,id,kind,debit_source_id,credit_source_id,decided_at,decided_by_issuer,decided_by_subject)
       VALUES(?,?,?,?,?,?,?,?)`,
    ).run(
      "household-a",
      "pair-1",
      "transfer",
      "source-posted",
      "pair-peer",
      observedAt,
      actor.issuer,
      actor.subject,
    );
    assert.deepEqual(
      new ProviderStagedTransactionsStore(db).list({ ...input, replacementQuery: "" })
        .replacementCandidates,
      [],
      "paired sources cannot be selected for replacement",
    );
    db.close();
  } finally {
    f.cleanup();
  }
});
