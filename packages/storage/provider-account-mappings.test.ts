import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROVIDER_CONNECTIONS_MIGRATION_SQL } from "./provider-connections.ts";
import {
  PROVIDER_OBSERVATIONS_MIGRATION_SQL,
  ProviderObservationsStore,
} from "./provider-observations.ts";
import {
  PROVIDER_ACCOUNT_MAPPINGS_MIGRATION_SQL,
  ProviderAccountMappingConflictError,
  ProviderAccountMappingRevisionConflictError,
  ProviderAccountMappingStore,
} from "./provider-account-mappings.ts";

const observedAt = "2026-01-01T00:00:00.000Z";
const actor = { issuer: "https://access.example.test", subject: "owner" };

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "yacht-provider-account-mappings-"));
  const path = join(dir, "app.sqlite");
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE households(id TEXT PRIMARY KEY, name TEXT, created_at TEXT);
    INSERT INTO households VALUES ('h','Synthetic H', '${observedAt}'), ('other','Synthetic Other','${observedAt}');
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, household_id TEXT NOT NULL, name TEXT NOT NULL,
      kind TEXT NOT NULL, currency TEXT NOT NULL, external_id TEXT, created_at TEXT NOT NULL,
      UNIQUE (id, household_id), FOREIGN KEY (household_id) REFERENCES households(id)
    );
    CREATE TABLE transactions (
      id TEXT PRIMARY KEY, household_id TEXT NOT NULL, account_id TEXT NOT NULL,
      kind TEXT NOT NULL, amount_minor TEXT NOT NULL, currency TEXT NOT NULL,
      FOREIGN KEY (household_id) REFERENCES households(id),
      FOREIGN KEY (account_id, household_id) REFERENCES accounts(id, household_id)
    );
    INSERT INTO accounts VALUES
      ('checking','h','Checking','depository','USD',NULL,'${observedAt}'),
      ('savings','h','Savings','depository','USD',NULL,'${observedAt}'),
      ('euro','h','Euro','depository','EUR',NULL,'${observedAt}'),
      ('other-checking','other','Other Checking','depository','USD',NULL,'${observedAt}');
    ${PROVIDER_CONNECTIONS_MIGRATION_SQL}
    ${PROVIDER_OBSERVATIONS_MIGRATION_SQL}
    ${PROVIDER_ACCOUNT_MAPPINGS_MIGRATION_SQL}
  `);
  for (const householdId of ["h", "other"]) {
    db.prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)").run(
      householdId,
      "local",
      "simplefin",
      "a".repeat(64),
      "connected",
      "synthetic-ciphertext",
      observedAt,
      observedAt,
      null,
    );
  }
  const observation = new ProviderObservationsStore(db);
  observation.saveSnapshot({
    householdId: "h",
    localConnectionId: "local",
    snapshotId: "snapshot-1",
    observedAt,
    accounts: {
      connections: [{ connectionId: "institution-1", name: "Synthetic institution" }],
      errors: [],
      accounts: [
        {
          id: "provider-account-1",
          connectionId: "institution-1",
          name: "Provider checking",
          currency: "USD",
          balance: "100.00",
          balanceDate: 1700000000,
          metadata: {},
          transactions: [],
        },
      ],
    },
  });
  observation.saveSnapshot({
    householdId: "h",
    localConnectionId: "local",
    snapshotId: "snapshot-3",
    observedAt,
    accounts: {
      connections: [
        { connectionId: "institution-1", name: "Synthetic institution" },
        { connectionId: "institution-2", name: "Second synthetic institution" },
      ],
      errors: [],
      accounts: [
        {
          id: "provider-account-1",
          connectionId: "institution-1",
          name: "Provider checking",
          currency: "USD",
          balance: "100.00",
          balanceDate: 1700000000,
          metadata: {},
          transactions: [],
        },
        {
          id: "provider-account-1",
          connectionId: "institution-2",
          name: "Provider checking (second institution)",
          currency: "USD",
          balance: "100.00",
          balanceDate: 1700000000,
          metadata: {},
          transactions: [],
        },
      ],
    },
  });
  observation.saveSnapshot({
    householdId: "h",
    localConnectionId: "local",
    snapshotId: "snapshot-2",
    observedAt,
    accounts: {
      connections: [{ connectionId: "institution-2", name: "Second synthetic institution" }],
      errors: [],
      accounts: [
        {
          id: "provider-account-1",
          connectionId: "institution-2",
          name: "Provider checking",
          currency: "USD",
          balance: "100.00",
          balanceDate: 1700000000,
          metadata: {},
          transactions: [],
        },
      ],
    },
  });
  return {
    db,
    path,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function input(
  overrides: Partial<Parameters<ProviderAccountMappingStore["saveMapping"]>[0]> = {},
): Parameters<ProviderAccountMappingStore["saveMapping"]>[0] {
  return {
    householdId: "h",
    localConnectionId: "local",
    providerConnectionId: "institution-1",
    providerAccountId: "provider-account-1",
    ledgerAccountId: "checking",
    currency: "USD",
    sourceSnapshotId: "snapshot-3",
    observedAt,
    mappedAt: observedAt,
    actor,
    expectedRevision: 0,
    ...overrides,
    requestId: overrides.requestId ?? "fixture-default",
  };
}

test("saves an explicit mapping with immutable provenance and replays its request", () => {
  const f = fixture();
  try {
    const store = new ProviderAccountMappingStore(f.db);
    const first = store.saveMapping(input({ requestId: "map-1" }));
    assert.equal(first.replayed, false);
    assert.equal(first.mapping.revision, 1);
    assert.equal(first.mapping.ledgerAccountId, "checking");
    assert.equal(first.mapping.supersedesRevision, undefined);
    const replay = store.saveMapping(
      input({ requestId: "map-1", mappedAt: "2026-02-01T00:00:00Z" }),
    );
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.mapping, first.mapping);
    assert.equal(
      store.listRevisions("h", "local", "institution-1", "provider-account-1").length,
      1,
    );
    assert.throws(
      () => store.saveMapping(input({ requestId: "map-1", ledgerAccountId: "savings" })),
      ProviderAccountMappingConflictError,
    );
  } finally {
    f.db.close();
    f.cleanup();
  }
});

test("corrections append a revision, preserve the prior mapping, and never alter ledger rows", () => {
  const f = fixture();
  try {
    const store = new ProviderAccountMappingStore(f.db);
    store.saveMapping(input({ requestId: "map-1" }));
    const corrected = store.saveMapping(
      input({
        expectedRevision: 1,
        ledgerAccountId: "savings",
        sourceSnapshotId: "snapshot-3",
        requestId: "map-2",
        mappedAt: "2026-01-02T00:00:00Z",
      }),
    );
    assert.equal(corrected.mapping.revision, 2);
    assert.equal(corrected.mapping.supersedesRevision, 1);
    assert.equal(
      store.getCurrent("h", "local", "institution-1", "provider-account-1")?.ledgerAccountId,
      "savings",
    );
    assert.deepEqual(
      store
        .listRevisions("h", "local", "institution-1", "provider-account-1")
        .map((item) => item.ledgerAccountId),
      ["checking", "savings"],
    );
    assert.equal(f.db.prepare("SELECT count(*) AS n FROM transactions").get()!.n, 0);
    assert.equal(
      f.db.prepare("SELECT count(*) AS n FROM accounts WHERE household_id='h'").get()!.n,
      3,
    );
    assert.throws(
      () =>
        store.saveMapping(
          input({
            expectedRevision: 1,
            ledgerAccountId: "checking",
            requestId: "map-stale",
          }),
        ),
      ProviderAccountMappingRevisionConflictError,
    );
  } finally {
    f.db.close();
    f.cleanup();
  }
});

test("enforces household ownership, source provenance, and exact currency", () => {
  const f = fixture();
  try {
    const store = new ProviderAccountMappingStore(f.db);
    assert.throws(
      () =>
        store.saveMapping(
          input({
            ledgerAccountId: "euro",
            currency: "EUR",
            requestId: "forged-currency",
          }),
        ),
      /Provider and requested currencies/,
    );
    assert.throws(
      () =>
        store.saveMapping(
          input({
            ledgerAccountId: "checking",
            observedAt: "2026-02-01T00:00:00Z",
            requestId: "forged-time",
          }),
        ),
      /Observed timestamp/,
    );
    assert.throws(
      () =>
        store.saveMapping(
          input({
            ledgerAccountId: "other-checking",
            requestId: "foreign-account",
          }),
        ),
      /does not belong/,
    );
    assert.throws(
      () =>
        store.saveMapping(input({ sourceSnapshotId: "missing", requestId: "missing-snapshot" })),
      /observations changed/,
    );
    assert.equal(store.getCurrent("other", "local", "institution-1", "provider-account-1"), null);
    // Provider account ids may repeat across institutions; the full provider identity remains distinct.
    const second = store.saveMapping(
      input({
        providerConnectionId: "institution-2",
        requestId: "institution-2-map",
      }),
    );
    assert.equal(second.mapping.providerConnectionId, "institution-2");
  } finally {
    f.db.close();
    f.cleanup();
  }
});

test("append-only triggers protect mapping provenance", () => {
  const f = fixture();
  try {
    const store = new ProviderAccountMappingStore(f.db);
    store.saveMapping(input({ requestId: "immutable-map" }));
    assert.throws(() => f.db.exec("DELETE FROM provider_account_mappings"), /immutable/);
    assert.throws(
      () => f.db.exec("UPDATE provider_account_mappings SET ledger_account_id='savings'"),
      /immutable/,
    );
  } finally {
    f.db.close();
    f.cleanup();
  }
});

test("replays before connection and latest-snapshot fences, but fences new writes", () => {
  const f = fixture();
  try {
    const store = new ProviderAccountMappingStore(f.db);
    const first = store.saveMapping(input({ requestId: "replay-after-sync" }));
    new ProviderObservationsStore(f.db).saveSnapshot({
      householdId: "h",
      localConnectionId: "local",
      snapshotId: "snapshot-4",
      observedAt: "2026-01-02T00:00:00.000Z",
      accounts: {
        connections: [{ connectionId: "institution-1", name: "Synthetic institution" }],
        errors: [],
        accounts: [
          {
            id: "provider-account-1",
            connectionId: "institution-1",
            name: "Provider checking",
            currency: "USD",
            balance: "101.00",
            balanceDate: 1700000000,
            metadata: {},
            transactions: [],
          },
        ],
      },
    });
    f.db
      .prepare(
        "UPDATE provider_connections SET state='disconnected', encrypted_credential=NULL WHERE household_id=? AND connection_id=?",
      )
      .run("h", "local");
    const replay = store.saveMapping(
      input({ requestId: "replay-after-sync", mappedAt: "2026-02-01T00:00:00Z" }),
    );
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.mapping, first.mapping);
    assert.throws(
      () => store.saveMapping(input({ requestId: "new-while-disconnected" })),
      /not connected/,
    );
    f.db
      .prepare(
        "UPDATE provider_connections SET state='connected', encrypted_credential=? WHERE household_id=? AND connection_id=?",
      )
      .run("synthetic-ciphertext", "h", "local");
    assert.throws(
      () =>
        store.saveMapping(input({ sourceSnapshotId: "snapshot-1", requestId: "stale-snapshot" })),
      /observations changed/,
    );
  } finally {
    f.db.close();
    f.cleanup();
  }
});
