import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROVIDER_CONNECTIONS_MIGRATION_SQL } from "./provider-connections.ts";
import { PROVIDER_SYNC_MIGRATION_SQL } from "./provider-sync.ts";
import {
  PROVIDER_OBSERVATIONS_MIGRATION_SQL,
  ProviderObservationsStore,
} from "./provider-observations.ts";
import {
  PROVIDER_ACCOUNT_MAPPINGS_MIGRATION_SQL,
  ProviderAccountMappingStore,
} from "./provider-account-mappings.ts";
import { ProviderAccountBalancesStore } from "./provider-account-balances.ts";

const nowMs = Date.parse("2026-01-03T12:00:00.000Z");
const receivedAt = "2026-01-03T11:00:00.000Z";
const actor = { issuer: "https://access.synthetic.test", subject: "synthetic-owner" };

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "yacht-provider-account-balances-"));
  const db = new DatabaseSync(join(dir, "app.sqlite"), { enableForeignKeyConstraints: true });
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE households(id TEXT PRIMARY KEY, name TEXT, created_at TEXT);
    INSERT INTO households VALUES ('h','Synthetic H','${receivedAt}');
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, household_id TEXT NOT NULL, name TEXT NOT NULL,
      kind TEXT NOT NULL, currency TEXT NOT NULL, external_id TEXT, created_at TEXT NOT NULL,
      UNIQUE (id, household_id), FOREIGN KEY (household_id) REFERENCES households(id)
    );
    INSERT INTO accounts VALUES
      ('checking','h','Checking','depository','USD',NULL,'${receivedAt}'),
      ('unmapped','h','Unmapped','depository','USD',NULL,'${receivedAt}'),
      ('euro','h','Euro','depository','EUR',NULL,'${receivedAt}');
    ${PROVIDER_CONNECTIONS_MIGRATION_SQL}
    ${PROVIDER_SYNC_MIGRATION_SQL}
    ${PROVIDER_OBSERVATIONS_MIGRATION_SQL}
    ${PROVIDER_ACCOUNT_MAPPINGS_MIGRATION_SQL}
  `);
  const observations = new ProviderObservationsStore(db);
  const mappingStore = new ProviderAccountMappingStore(db);
  const addConnection = (localConnectionId: string, state = "connected") => {
    db.prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)").run(
      "h",
      localConnectionId,
      "simplefin",
      localConnectionId[0]!.repeat(64),
      state,
      state === "connected" ? "synthetic-ciphertext" : null,
      receivedAt,
      receivedAt,
      state === "disconnected" ? receivedAt : null,
    );
  };
  const saveSnapshot = (input: {
    localConnectionId: string;
    snapshotId: string;
    accounts: {
      id: string;
      connectionId?: string;
      currency?: string;
      balance: string;
      availableBalance?: string;
      balanceDate?: number;
    }[];
    errors?: { code: string; message: string }[];
  }) => {
    const providerConnectionId = input.accounts[0]?.connectionId ?? "institution";
    observations.saveSnapshot({
      householdId: "h",
      localConnectionId: input.localConnectionId,
      snapshotId: input.snapshotId,
      observedAt: receivedAt,
      accounts: {
        connections: [{ connectionId: providerConnectionId, name: "Synthetic institution" }],
        errors: input.errors ?? [],
        accounts: input.accounts.map((account) => ({
          id: account.id,
          connectionId: account.connectionId ?? providerConnectionId,
          name: "Synthetic provider account",
          currency: account.currency ?? "USD",
          balance: account.balance,
          ...(account.availableBalance === undefined
            ? {}
            : { availableBalance: account.availableBalance }),
          balanceDate: account.balanceDate ?? Math.floor((nowMs - 60_000) / 1000),
          metadata: { shouldNeverEscape: "private provider metadata" },
          transactions: [],
        })),
      },
    });
  };
  const map = (input: {
    localConnectionId: string;
    providerConnectionId?: string;
    providerAccountId: string;
    accountId?: string;
    currency?: string;
    snapshotId: string;
  }) =>
    mappingStore.saveMapping({
      householdId: "h",
      localConnectionId: input.localConnectionId,
      providerConnectionId: input.providerConnectionId ?? "institution",
      providerAccountId: input.providerAccountId,
      ledgerAccountId: input.accountId ?? "checking",
      currency: input.currency ?? "USD",
      sourceSnapshotId: input.snapshotId,
      observedAt: receivedAt,
      mappedAt: receivedAt,
      actor,
      expectedRevision: 0,
      requestId: `map-${input.localConnectionId}-${input.providerAccountId}`,
    });
  return {
    db,
    observations,
    mappingStore,
    addConnection,
    saveSnapshot,
    map,
    close() {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("projects exact latest provider money with separate source and receipt times without exposing metadata", () => {
  const f = fixture();
  try {
    f.addConnection("local");
    f.saveSnapshot({
      localConnectionId: "local",
      snapshotId: "snapshot-1",
      accounts: [
        { id: "provider-checking", balance: "12345678901234567890.10", availableBalance: "-0.25" },
      ],
    });
    f.db
      .prepare("INSERT INTO provider_sync_attempts VALUES(?,?,?,?,?,?,?,?,?)")
      .run(
        "snapshot-1",
        "h",
        "local",
        "run-1",
        "synthetic-lease",
        nowMs,
        nowMs + 60_000,
        "succeeded",
        nowMs,
      );
    f.map({
      localConnectionId: "local",
      providerAccountId: "provider-checking",
      snapshotId: "snapshot-1",
    });
    const before = Number(
      f.db.prepare("SELECT count(*) AS n FROM provider_observation_snapshots").get()!.n,
    );
    const result = new ProviderAccountBalancesStore(f.db).read("h", { nowMs });
    assert.deepEqual(result.accounts, [
      {
        accountId: "checking",
        currency: "USD",
        balance: { currency: "USD", minor: "1234567890123456789010" },
        availableBalance: { currency: "USD", minor: "-25" },
        balanceObservedAt: new Date(nowMs - 60_000).toISOString(),
        receivedAt,
        provenance: [
          {
            localConnectionId: "local",
            providerConnectionId: "institution",
            providerAccountId: "provider-checking",
            snapshotId: "snapshot-1",
          },
        ],
        connectionState: "connected",
        mappingStatus: "mapped",
        syncState: "complete",
        freshness: "fresh",
        reasons: [],
      },
    ]);
    assert.equal(
      result.accounts.some((account) => JSON.stringify(account).includes("shouldNeverEscape")),
      false,
    );
    assert.equal(
      Number(f.db.prepare("SELECT count(*) AS n FROM provider_observation_snapshots").get()!.n),
      before,
    );
    assert.equal(f.db.isTransaction, false);
  } finally {
    f.close();
  }
});

test("retains stale or disconnected observations with explicit reasons and excludes unmapped accounts", () => {
  const f = fixture();
  try {
    f.addConnection("local");
    f.saveSnapshot({
      localConnectionId: "local",
      snapshotId: "snapshot-1",
      accounts: [
        {
          id: "provider-checking",
          balance: "25.00",
          balanceDate: Math.floor((nowMs - 48 * 60 * 60 * 1000) / 1000),
        },
      ],
    });
    f.map({
      localConnectionId: "local",
      providerAccountId: "provider-checking",
      snapshotId: "snapshot-1",
    });
    f.db
      .prepare(
        "UPDATE provider_connections SET state='disconnected',encrypted_credential=NULL WHERE household_id='h' AND connection_id='local'",
      )
      .run();
    const result = new ProviderAccountBalancesStore(f.db).read("h", { nowMs });
    assert.equal(result.accounts.length, 1);
    assert.equal(result.accounts[0]?.balance?.minor, "2500");
    assert.equal(result.accounts[0]?.freshness, "stale");
    assert.deepEqual(result.accounts[0]?.reasons, ["disconnected", "stale-observation"]);
  } finally {
    f.close();
  }
});

test("does not choose or add multiple mapped origins and marks currency mismatches", () => {
  const f = fixture();
  try {
    f.addConnection("first");
    f.addConnection("second");
    f.saveSnapshot({
      localConnectionId: "first",
      snapshotId: "snapshot-a",
      accounts: [{ id: "a", balance: "10.00" }],
    });
    f.saveSnapshot({
      localConnectionId: "second",
      snapshotId: "snapshot-b",
      accounts: [{ id: "b", balance: "20.00" }],
    });
    f.map({ localConnectionId: "first", providerAccountId: "a", snapshotId: "snapshot-a" });
    f.map({ localConnectionId: "second", providerAccountId: "b", snapshotId: "snapshot-b" });
    const result = new ProviderAccountBalancesStore(f.db).read("h", { nowMs });
    assert.equal(result.accounts[0]?.balance, null);
    assert.equal(result.accounts[0]?.mappingStatus, "ambiguous");
    assert.equal(result.accounts[0]?.reasons.includes("ambiguous-mapping"), true);
    assert.equal(result.accounts[0]?.provenance.length, 2);
  } finally {
    f.close();
  }

  const mismatch = fixture();
  try {
    mismatch.addConnection("local");
    mismatch.saveSnapshot({
      localConnectionId: "local",
      snapshotId: "snapshot-eur",
      accounts: [{ id: "provider-euro", balance: "12.34" }],
    });
    mismatch.map({
      localConnectionId: "local",
      providerAccountId: "provider-euro",
      accountId: "checking",
      currency: "USD",
      snapshotId: "snapshot-eur",
    });
    mismatch.db.prepare("UPDATE accounts SET currency='EUR' WHERE id='checking'").run();
    const result = new ProviderAccountBalancesStore(mismatch.db).read("h", { nowMs });
    assert.deepEqual(result.accounts[0]?.balance, { currency: "USD", minor: "1234" });
    assert.equal(result.accounts[0]?.reasons.includes("currency-mismatch"), true);
  } finally {
    mismatch.close();
  }
});

test("missing and future balance times remain unknown rather than being called fresh", () => {
  const f = fixture();
  try {
    f.addConnection("local");
    f.saveSnapshot({
      localConnectionId: "local",
      snapshotId: "snapshot-future",
      accounts: [
        {
          id: "provider-checking",
          balance: "10.00",
          balanceDate: Math.floor((nowMs + 60_000) / 1000),
        },
      ],
      errors: [{ code: "partial", message: "Synthetic partial response" }],
    });
    f.map({
      localConnectionId: "local",
      providerAccountId: "provider-checking",
      snapshotId: "snapshot-future",
    });
    const result = new ProviderAccountBalancesStore(f.db).read("h", { nowMs });
    assert.equal(result.accounts[0]?.freshness, "unknown");
    assert.equal(result.accounts[0]?.syncState, "partial");
    assert.ok(result.accounts[0]?.reasons.includes("future-observation"));
    assert.ok(result.accounts[0]?.reasons.includes("partial-sync"));
    assert.equal(result.accounts[0]?.balance?.minor, "1000");
  } finally {
    f.close();
  }
});

test("a provider account omitted from the authoritative latest snapshot is unavailable, never zero", () => {
  const f = fixture();
  try {
    f.addConnection("local");
    f.saveSnapshot({
      localConnectionId: "local",
      snapshotId: "snapshot-1",
      accounts: [{ id: "provider-checking", balance: "10.00" }],
    });
    f.map({
      localConnectionId: "local",
      providerAccountId: "provider-checking",
      snapshotId: "snapshot-1",
    });
    f.saveSnapshot({ localConnectionId: "local", snapshotId: "snapshot-2", accounts: [] });
    const result = new ProviderAccountBalancesStore(f.db).read("h", { nowMs });
    assert.equal(result.accounts[0]?.balance, null);
    assert.equal(result.accounts[0]?.balanceObservedAt, null);
    assert.equal(result.accounts[0]?.provenance[0]?.snapshotId, "snapshot-2");
    assert.ok(result.accounts[0]?.reasons.includes("missing-observation"));
  } finally {
    f.close();
  }
});
