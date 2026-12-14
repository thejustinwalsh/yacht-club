import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openStorage } from "./index.ts";
import { ProviderObservationsStore } from "./provider-observations.ts";
import {
  ProviderLedgerImportConflictError,
  ProviderLedgerImportFenceError,
  ProviderLedgerImportStore,
} from "./provider-ledger-import.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const observedAt = "2026-01-01T00:00:00.000Z";

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-provider-ledger-import-"));
  const path = join(directory, "app.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "household-a", name: "Synthetic A" });
  storage
    .forHousehold("household-a")
    .createAccount({ id: "ledger-usd", name: "Checking", kind: "depository", currency: "USD" });
  const db = (storage as unknown as { database: DatabaseSync }).database;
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
  new ProviderObservationsStore(db).saveSnapshot({
    householdId: "household-a",
    localConnectionId: "local-a",
    snapshotId: "snapshot-1",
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
          transactions: [
            {
              id: "tx-1",
              amount: "-1.25",
              posted: 1700000000,
              pending: true,
              description: "Synthetic purchase",
            },
          ],
        },
      ],
    },
  });
  storage.providerAccountMappings(actor).saveMapping({
    householdId: "household-a",
    localConnectionId: "local-a",
    providerConnectionId: "institution-a",
    providerAccountId: "provider-account-a",
    ledgerAccountId: "ledger-usd",
    currency: "USD",
    sourceSnapshotId: "snapshot-1",
    observedAt,
    mappedAt: observedAt,
    expectedRevision: 0,
    requestId: "mapping-1",
  });
  return {
    db,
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
  snapshotId: "snapshot-1",
  mappingRevision: 1,
  requestId: "import-1",
  actor,
  approvals: [{ providerTransactionId: "tx-1", revision: 1, classification: "purchase" as const }],
};

function count(db: DatabaseSync, table: string): number {
  return Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);
}

test("imports approved staged facts with immutable provenance and replays the receipt", () => {
  const f = fixture();
  try {
    const { actor: _actor, ...withoutActor } = input;
    const result = f.storage.commitProviderLedgerImport(withoutActor, actor);
    assert.equal(result.createdCount, 1);
    assert.equal(result.replayed, false);
    assert.equal(count(f.db, "ledger_source_observations"), 1);
    assert.equal(count(f.db, "provider_ledger_import_provenance"), 1);
    assert.equal(
      f.storage.listStagedTransactions({
        householdId: input.householdId,
        localConnectionId: input.localConnectionId,
        providerConnectionId: input.providerConnectionId,
        providerAccountId: input.providerAccountId,
      }).transactions[0]?.importedSourceId,
      result.importedSourceIds[0],
    );
    const replay = f.storage.commitProviderLedgerImport(withoutActor, actor);
    assert.equal(replay.replayed, true);
  } finally {
    f.cleanup();
  }
});

test("requires an explicit separate-entry confirmation when replacement candidates exist and replays prior receipts first", () => {
  const f = fixture();
  try {
    const store = new ProviderLedgerImportStore(f.db, (value) => f.storage.importLedger(value));
    const original = store.commit(input);
    f.db
      .prepare(`
        INSERT INTO provider_transaction_observations
          (household_id,connection_id,provider_connection_id,provider_account_id,provider_transaction_id,revision,snapshot_id,payload_json)
        VALUES(?,?,?,?,?,?,?,?)
      `)
      .run(
        input.householdId,
        input.localConnectionId,
        input.providerConnectionId,
        input.providerAccountId,
        "tx-2",
        1,
        input.snapshotId,
        JSON.stringify({
          id: "tx-2",
          amount: "-1.75",
          posted: 1700000000,
          pending: false,
          description: "Synthetic second purchase",
          currency: "USD",
        }),
      );
    const separate = {
      ...input,
      requestId: "new-provider-id",
      approvals: [
        { providerTransactionId: "tx-2", revision: 1, classification: "purchase" as const },
      ],
    };
    assert.throws(() => store.commit(separate), ProviderLedgerImportConflictError);
    assert.throws(
      () =>
        store.commit({
          ...separate,
          approvals: [
            {
              ...separate.approvals[0],
              confirmedSeparateEntry: true,
              replacesSourceId: original.importedSourceIds[0],
            },
          ],
        }),
      TypeError,
    );
    const accepted = store.commit({
      ...separate,
      approvals: [{ ...separate.approvals[0], confirmedSeparateEntry: true }],
    });
    assert.equal(accepted.createdCount, 1);
    assert.equal(
      store.commit(input).replayed,
      true,
      "an exact old receipt replays even after a possible candidate is added",
    );
  } finally {
    f.cleanup();
  }
});

test("binds the write to the connected snapshot and mapping fences", () => {
  const f = fixture();
  try {
    assert.throws(
      () =>
        new ProviderLedgerImportStore(f.db, (value) => f.storage.importLedger(value)).commit({
          ...input,
          snapshotId: "other",
        }),
      ProviderLedgerImportFenceError,
    );
    assert.throws(
      () =>
        new ProviderLedgerImportStore(f.db, (value) => f.storage.importLedger(value)).commit({
          ...input,
          mappingRevision: 2,
        }),
      ProviderLedgerImportFenceError,
    );
  } finally {
    f.cleanup();
  }
});

test("rejects an older approval when a newer staged revision exists", () => {
  const f = fixture();
  try {
    f.db
      .prepare(
        `INSERT INTO provider_transaction_observations
       (household_id,connection_id,provider_connection_id,provider_account_id,provider_transaction_id,revision,snapshot_id,payload_json)
       VALUES(?,?,?,?,?,?,?,?)`,
      )
      .run(
        "household-a",
        "local-a",
        "institution-a",
        "provider-account-a",
        "tx-1",
        2,
        "snapshot-1",
        JSON.stringify({
          id: "tx-1",
          amount: "-1.25",
          posted: 1700000000,
          pending: false,
          description: "Posted purchase",
          currency: "USD",
        }),
      );
    assert.throws(
      () =>
        new ProviderLedgerImportStore(f.db, (value) => f.storage.importLedger(value)).commit(input),
      ProviderLedgerImportFenceError,
    );
  } finally {
    f.cleanup();
  }
});

test("rolls back ledger writes when the injected importer fails", () => {
  const f = fixture();
  try {
    assert.throws(
      () =>
        new ProviderLedgerImportStore(f.db, (value) => {
          f.storage.importLedger(value);
          assert.equal(count(f.db, "ledger_source_observations"), 1);
          throw new Error("synthetic importer failure");
        }).commit(input),
      /synthetic importer failure/,
    );
    assert.equal(count(f.db, "ledger_source_observations"), 0);
    assert.equal(count(f.db, "provider_ledger_import_requests"), 0);
    assert.equal(count(f.db, "ledger_import_requests"), 0);
    assert.equal(count(f.db, "provider_ledger_import_provenance"), 0);
  } finally {
    f.cleanup();
  }
});

test("rejects changed request actors and unsupported approval fields", () => {
  const f = fixture();
  try {
    const store = new ProviderLedgerImportStore(f.db, (value) => f.storage.importLedger(value));
    store.commit(input);
    assert.throws(
      () => store.commit({ ...input, actor: { issuer: actor.issuer, subject: "other" } }),
      ProviderLedgerImportConflictError,
    );
    assert.throws(
      () =>
        store.commit({
          ...input,
          approvals: [{ ...input.approvals[0], nope: true } as never],
          requestId: "import-2",
        }),
      /unsupported fields/,
    );
  } finally {
    f.cleanup();
  }
});

test("posted correction chains require the active explicit replacement and preserve the receipt", () => {
  const f = fixture();
  try {
    const store = new ProviderLedgerImportStore(f.db, (value) => f.storage.importLedger(value));
    const pending = store.commit(input);
    const addRevision = (revision: number) =>
      f.db
        .prepare(`
      INSERT INTO provider_transaction_observations
        (household_id,connection_id,provider_connection_id,provider_account_id,provider_transaction_id,revision,snapshot_id,payload_json)
      VALUES(?,?,?,?,?,?,?,?)
    `)
        .run(
          input.householdId,
          input.localConnectionId,
          input.providerConnectionId,
          input.providerAccountId,
          "tx-1",
          revision,
          input.snapshotId,
          JSON.stringify({
            id: "tx-1",
            amount: "-1.50",
            posted: 1700000000,
            pending: false,
            description: "Synthetic settled purchase",
            currency: "USD",
          }),
        );
    addRevision(2);
    const posted = {
      ...input,
      requestId: "posted-2",
      approvals: [{ ...input.approvals[0], revision: 2 }],
    };
    assert.throws(() => store.commit(posted), ProviderLedgerImportConflictError);
    assert.throws(
      () =>
        store.commit({
          ...posted,
          approvals: [{ ...posted.approvals[0], confirmedSeparateEntry: true }],
        }),
      ProviderLedgerImportConflictError,
      "separate-entry confirmation cannot bypass a same-ID correction replacement",
    );
    const result = store.commit({
      ...posted,
      approvals: [
        {
          ...posted.approvals[0],
          replacesSourceId: pending.importedSourceIds[0],
        },
      ],
    });
    assert.equal(result.createdCount, 1);
    assert.equal(count(f.db, "ledger_source_observations"), 2);
    f.db
      .prepare(
        `INSERT INTO provider_transaction_observations
          (household_id,connection_id,provider_connection_id,provider_account_id,provider_transaction_id,revision,snapshot_id,payload_json)
         VALUES(?,?,?,?,?,?,?,?)`,
      )
      .run(
        input.householdId,
        input.localConnectionId,
        input.providerConnectionId,
        input.providerAccountId,
        "tx-pending-reissue",
        1,
        input.snapshotId,
        JSON.stringify({
          id: "tx-pending-reissue",
          amount: "-1.50",
          posted: 1700000000,
          pending: true,
          description: "Still pending purchase",
          currency: "USD",
        }),
      );
    assert.throws(
      () =>
        store.commit({
          ...input,
          requestId: "pending-cannot-replace-posted",
          approvals: [
            {
              providerTransactionId: "tx-pending-reissue",
              revision: 1,
              classification: "purchase",
              replacesSourceId: result.importedSourceIds[0]!,
            },
          ],
        }),
      ProviderLedgerImportConflictError,
    );
    assert.equal(
      f.storage
        .listLedgerSources(input.householdId)
        .find((row) => row.sourceId === result.importedSourceIds[0])?.supersedesSourceId,
      pending.importedSourceIds[0],
    );
    assert.throws(
      () => store.commit({ ...posted, requestId: "duplicate" }),
      ProviderLedgerImportConflictError,
    );
    addRevision(3);
    const thirdRevision = {
      ...posted,
      requestId: "posted-3",
      approvals: [
        {
          ...posted.approvals[0],
          revision: 3,
        },
      ],
    };
    assert.throws(() => store.commit(thirdRevision), ProviderLedgerImportConflictError);
    const correction = store.commit({
      ...thirdRevision,
      approvals: [
        {
          ...thirdRevision.approvals[0],
          replacesSourceId: result.importedSourceIds[0],
        },
      ],
    });
    assert.equal(correction.createdCount, 1);
    assert.equal(
      f.storage
        .listLedgerSources(input.householdId)
        .find((row) => row.sourceId === correction.importedSourceIds[0])?.supersedesSourceId,
      result.importedSourceIds[0],
    );
    assert.equal(
      store.commit({
        ...thirdRevision,
        approvals: [
          {
            ...thirdRevision.approvals[0],
            replacesSourceId: result.importedSourceIds[0],
          },
        ],
      }).replayed,
      true,
    );
    f.db
      .prepare(
        `INSERT INTO provider_transaction_observations
          (household_id,connection_id,provider_connection_id,provider_account_id,provider_transaction_id,revision,snapshot_id,payload_json)
         VALUES(?,?,?,?,?,?,?,?)`,
      )
      .run(
        input.householdId,
        input.localConnectionId,
        input.providerConnectionId,
        input.providerAccountId,
        "tx-reissued",
        1,
        input.snapshotId,
        JSON.stringify({
          id: "tx-reissued",
          amount: "-1.60",
          posted: 1700000000,
          pending: false,
          description: "Reissued settled purchase",
          currency: "USD",
        }),
      );
    const reissued = store.commit({
      ...input,
      requestId: "reissued-posted",
      approvals: [
        {
          providerTransactionId: "tx-reissued",
          revision: 1,
          classification: "purchase",
          replacesSourceId: correction.importedSourceIds[0]!,
        },
      ],
    });
    assert.equal(
      f.storage
        .listLedgerSources(input.householdId)
        .find((row) => row.sourceId === reissued.importedSourceIds[0])?.supersedesSourceId,
      correction.importedSourceIds[0],
    );
    addRevision(4);
    assert.throws(
      () =>
        store.commit({
          ...posted,
          requestId: "stale-target",
          approvals: [
            { ...posted.approvals[0], revision: 4, replacesSourceId: result.importedSourceIds[0] },
          ],
        }),
      ProviderLedgerImportConflictError,
    );
    assert.equal(count(f.db, "ledger_source_observations"), 4);
    assert.equal(count(f.db, "provider_ledger_import_requests"), 4);
  } finally {
    f.cleanup();
  }
});

test("one import cannot fork an active provider source into two replacements", () => {
  const f = fixture();
  try {
    const store = new ProviderLedgerImportStore(f.db, (value) => f.storage.importLedger(value));
    const prior = store.commit(input);
    for (const transactionId of ["tx-reissue-a", "tx-reissue-b"])
      f.db
        .prepare(
          `INSERT INTO provider_transaction_observations
            (household_id,connection_id,provider_connection_id,provider_account_id,provider_transaction_id,revision,snapshot_id,payload_json)
           VALUES(?,?,?,?,?,?,?,?)`,
        )
        .run(
          input.householdId,
          input.localConnectionId,
          input.providerConnectionId,
          input.providerAccountId,
          transactionId,
          1,
          input.snapshotId,
          JSON.stringify({
            id: transactionId,
            amount: "-1.50",
            posted: 1700000000,
            pending: false,
            description: "Reissued purchase",
            currency: "USD",
          }),
        );
    assert.throws(
      () =>
        store.commit({
          ...input,
          requestId: "fork",
          approvals: [
            {
              providerTransactionId: "tx-reissue-a",
              revision: 1,
              classification: "purchase",
              replacesSourceId: prior.importedSourceIds[0]!,
            },
            {
              providerTransactionId: "tx-reissue-b",
              revision: 1,
              classification: "purchase",
              replacesSourceId: prior.importedSourceIds[0]!,
            },
          ],
        }),
      ProviderLedgerImportConflictError,
    );
    assert.equal(count(f.db, "ledger_source_observations"), 1);
    assert.equal(count(f.db, "provider_ledger_import_requests"), 1);
    assert.equal(count(f.db, "provider_ledger_import_provenance"), 1);
  } finally {
    f.cleanup();
  }
});

test("a failed posted correction rolls back ledger, provenance, and its receipt", () => {
  const f = fixture();
  try {
    const store = new ProviderLedgerImportStore(f.db, (value) => f.storage.importLedger(value));
    const pending = store.commit(input);
    f.db
      .prepare(
        `INSERT INTO provider_transaction_observations
          (household_id,connection_id,provider_connection_id,provider_account_id,provider_transaction_id,revision,snapshot_id,payload_json)
         VALUES(?,?,?,?,?,?,?,?)`,
      )
      .run(
        input.householdId,
        input.localConnectionId,
        input.providerConnectionId,
        input.providerAccountId,
        "tx-1",
        2,
        input.snapshotId,
        JSON.stringify({
          id: "tx-1",
          amount: "-1.50",
          posted: 1700000000,
          pending: false,
          description: "Settled purchase",
          currency: "USD",
        }),
      );
    const failingStore = new ProviderLedgerImportStore(f.db, (value) => {
      f.storage.importLedger(value);
      assert.equal(count(f.db, "ledger_source_observations"), 2);
      throw new Error("correction commit failed");
    });
    assert.throws(
      () =>
        failingStore.commit({
          ...input,
          requestId: "failed-correction",
          approvals: [
            {
              ...input.approvals[0]!,
              revision: 2,
              replacesSourceId: pending.importedSourceIds[0],
            },
          ],
        }),
      /correction commit failed/,
    );
    assert.equal(count(f.db, "ledger_source_observations"), 1);
    assert.equal(count(f.db, "provider_ledger_import_requests"), 1);
    assert.equal(count(f.db, "provider_ledger_import_provenance"), 1);
  } finally {
    f.cleanup();
  }
});

test("rejects a correction when mapping now points to a different ledger account", () => {
  const f = fixture();
  try {
    f.storage.forHousehold(input.householdId).createAccount({
      id: "ledger-other",
      name: "Other checking",
      kind: "depository",
      currency: "USD",
    });
    const store = new ProviderLedgerImportStore(f.db, (value) => f.storage.importLedger(value));
    const pending = store.commit(input);
    f.storage.providerAccountMappings(actor).saveMapping({
      householdId: input.householdId,
      localConnectionId: input.localConnectionId,
      providerConnectionId: input.providerConnectionId,
      providerAccountId: input.providerAccountId,
      ledgerAccountId: "ledger-other",
      currency: "USD",
      sourceSnapshotId: input.snapshotId,
      observedAt,
      mappedAt: observedAt,
      expectedRevision: 1,
      requestId: "mapping-2",
    });
    f.db
      .prepare(
        `INSERT INTO provider_transaction_observations
          (household_id,connection_id,provider_connection_id,provider_account_id,provider_transaction_id,revision,snapshot_id,payload_json)
         VALUES(?,?,?,?,?,?,?,?)`,
      )
      .run(
        input.householdId,
        input.localConnectionId,
        input.providerConnectionId,
        input.providerAccountId,
        "tx-1",
        2,
        input.snapshotId,
        JSON.stringify({
          id: "tx-1",
          amount: "-1.50",
          posted: 1700000000,
          pending: false,
          description: "Settled purchase",
          currency: "USD",
        }),
      );
    assert.throws(
      () =>
        store.commit({
          ...input,
          mappingRevision: 2,
          requestId: "wrong-account-correction",
          approvals: [
            {
              ...input.approvals[0]!,
              revision: 2,
              replacesSourceId: pending.importedSourceIds[0],
            },
          ],
        }),
      ProviderLedgerImportConflictError,
    );
    assert.equal(count(f.db, "ledger_source_observations"), 1);
    assert.equal(count(f.db, "provider_ledger_import_requests"), 1);
  } finally {
    f.cleanup();
  }
});

test("agent provenance audits and credential rotation replay preserve grant binding", () => {
  const f = fixture();
  try {
    const agent = {
      issuer: actor.issuer,
      subject: "agent-subject",
      agentId: "agent-1",
      grantId: "grant-1",
      credentialId: "credential-1",
    };
    const { actor: _actor, ...withoutActor } = input;
    const first = f.storage.commitProviderLedgerImport(withoutActor, agent);
    assert.equal(first.replayed, false);
    const audit = f.storage
      .forHousehold("household-a")
      .listAuditEvents()
      .find((event) => event.action === "ledger.imported");
    assert.deepEqual(audit?.actor, agent);
    const rotated = { ...agent, credentialId: "credential-2" };
    assert.equal(f.storage.commitProviderLedgerImport(withoutActor, rotated).replayed, true);
    assert.throws(
      () =>
        f.storage.commitProviderLedgerImport(withoutActor, {
          ...agent,
          credentialId: undefined,
        } as never),
      TypeError,
    );
    assert.throws(
      () =>
        f.storage.commitProviderLedgerImport(withoutActor, {
          ...agent,
          agentId: "bad/id",
          credentialId: "credential-4",
        }),
      TypeError,
    );
    assert.throws(
      () =>
        f.storage.commitProviderLedgerImport(withoutActor, {
          ...agent,
          agentId: "agent-2",
          grantId: "grant-2",
          credentialId: "credential-3",
        }),
      ProviderLedgerImportConflictError,
    );
    assert.equal(
      f.storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "ledger.imported").length,
      1,
    );
  } finally {
    f.cleanup();
  }
});
