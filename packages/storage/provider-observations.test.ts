import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SimpleFinAccounts } from "../server/simplefin.ts";
import {
  PROVIDER_OBSERVATIONS_MIGRATION_SQL,
  ProviderObservationsStore,
  ProviderObservationConflictError,
} from "./provider-observations.ts";
import { PROVIDER_CONNECTIONS_MIGRATION_SQL } from "./provider-connections.ts";

const observedAt = "2026-01-01T00:00:00Z";
const account = (connectionId = "institution-1", amount = "10.00") => ({
  id: "account-1",
  connectionId,
  name: "Synthetic checking",
  currency: "USD",
  balance: amount,
  balanceDate: 1700000000,
  transactions: [
    {
      id: "transaction-1",
      amount: "-1.00",
      posted: 1700000000,
      pending: true,
      description: "Synthetic purchase",
    },
  ],
  metadata: {},
});
const accounts = (): SimpleFinAccounts => ({
  connections: [
    { connectionId: "institution-1", name: "Synthetic institution" },
  ],
  errors: [],
  accounts: [account()],
});
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "yacht-provider-observations-"));
  const path = join(dir, "app.sqlite");
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA foreign_keys=ON; CREATE TABLE households(id TEXT PRIMARY KEY); INSERT INTO households VALUES('h'),('other');" +
      PROVIDER_CONNECTIONS_MIGRATION_SQL +
      PROVIDER_OBSERVATIONS_MIGRATION_SQL,
  );
  for (const h of ["h", "other"])
    db.prepare(
      "INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(
      h,
      "local",
      "simplefin",
      "a".repeat(64),
      "connected",
      "synthetic-ciphertext",
      observedAt,
      observedAt,
      null,
    );
  return {
    db,
    path,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
function save(
  store: ProviderObservationsStore,
  snapshotId: string,
  payload = accounts(),
  householdId = "h",
) {
  return store.saveSnapshot({
    householdId,
    localConnectionId: "local",
    snapshotId,
    observedAt,
    accounts: payload,
  });
}
function count(db: DatabaseSync, table: string) {
  return db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n;
}

test("provider namespaces, household isolation and partial provenance survive reopen", () => {
  const f = fixture();
  try {
    const payload: SimpleFinAccounts = {
      connections: [
        ...accounts().connections,
        { connectionId: "institution-2", name: "Second synthetic institution" },
      ],
      errors: [
        {
          code: "not-ready",
          message: "Synthetic unavailable account",
          connectionId: "institution-2",
          accountId: "missing",
        },
      ],
      accounts: [
        account(),
        account("institution-2", "999999999999999999999.01"),
      ],
    };
    const store = new ProviderObservationsStore(f.db);
    const result = save(store, "response-1", payload);
    assert.equal(result.accountRevisions, 2);
    assert.equal(result.transactionRevisions, 2);
    assert.equal(store.readSnapshot("other", "local", "response-1"), null);
    save(store, "response-1", accounts(), "other");
    f.db.close();
    const reopened = new DatabaseSync(f.path);
    try {
      const read = new ProviderObservationsStore(reopened).readSnapshot(
        "h",
        "local",
        "response-1",
      )!;
      assert.deepEqual(read.errors, payload.errors);
      assert.deepEqual(read.connections, payload.connections);
      assert.equal(read.accounts[1]!.balance, "999999999999999999999.01");
      assert.equal(count(reopened, "provider_transaction_observations"), 3);
    } finally {
      reopened.close();
    }
  } finally {
    if (f.db.isOpen) f.db.close();
    f.cleanup();
  }
});

test("permanent receipt ignores order, rejects conflicting payload and preserves original timestamp", () => {
  const f = fixture();
  try {
    const store = new ProviderObservationsStore(f.db);
    const payload = {
      ...accounts(),
      accounts: [account(), account("institution-2")],
    };
    const first = save(store, "response", payload);
    const replay = store.saveSnapshot({
      householdId: "h",
      localConnectionId: "local",
      snapshotId: "response",
      observedAt: "2026-02-01T00:00:00Z",
      accounts: { ...payload, accounts: [...payload.accounts].reverse() },
    });
    assert.equal(replay.created, false);
    assert.equal(replay.observedAt, first.observedAt);
    assert.equal(replay.snapshotHash, first.snapshotHash);
    assert.throws(
      () => save(store, "response", accounts()),
      ProviderObservationConflictError,
    );
    assert.equal(count(f.db, "provider_observation_snapshots"), 1);
  } finally {
    if (f.db.isOpen) f.db.close();
    f.cleanup();
  }
});

test("overlap does not duplicate revisions; corrections and pending transitions preserve history", () => {
  const f = fixture();
  try {
    const store = new ProviderObservationsStore(f.db);
    save(store, "first");
    assert.equal(save(store, "overlap").transactionRevisions, 0);
    const revised = account();
    revised.transactions[0] = {
      ...revised.transactions[0]!,
      pending: false,
      amount: "-1.25",
    };
    const result = save(store, "correction", {
      ...accounts(),
      accounts: [revised],
    });
    assert.equal(result.accountRevisions, 0);
    assert.equal(result.transactionRevisions, 1);
    save(store, "empty", { connections: [], accounts: [], errors: [] });
    const rows = f.db
      .prepare(
        "SELECT revision,payload_json FROM provider_transaction_observations ORDER BY revision",
      )
      .all();
    assert.equal(rows.length, 2);
    assert.equal(JSON.parse(String(rows[0]!.payload_json)).pending, true);
    assert.equal(JSON.parse(String(rows[1]!.payload_json)).amount, "-1.25");
    assert.equal(count(f.db, "provider_account_observations"), 1);
  } finally {
    if (f.db.isOpen) f.db.close();
    f.cleanup();
  }
});

test("duplicate identities and invalid dates leave no receipts; outer rollback includes all observations", () => {
  const f = fixture();
  try {
    const store = new ProviderObservationsStore(f.db);
    assert.throws(
      () =>
        save(store, "duplicate", {
          ...accounts(),
          accounts: [account(), account()],
        }),
      /Duplicate/,
    );
    assert.throws(
      () =>
        store.saveSnapshot({
          householdId: "h",
          localConnectionId: "local",
          snapshotId: "bad-date",
          observedAt: "2026-02-30T00:00:00Z",
          accounts: accounts(),
        }),
      /timestamp/,
    );
    const duplicateTx = account();
    duplicateTx.transactions.push(duplicateTx.transactions[0]!);
    assert.throws(
      () =>
        save(store, "duplicate-tx", { ...accounts(), accounts: [duplicateTx] }),
      /Duplicate/,
    );
    f.db.exec("BEGIN IMMEDIATE");
    save(store, "rollback");
    f.db.exec("ROLLBACK");
    for (const table of [
      "provider_observation_snapshots",
      "provider_account_observations",
      "provider_transaction_observations",
    ])
      assert.equal(count(f.db, table), 0);
  } finally {
    if (f.db.isOpen) f.db.close();
    f.cleanup();
  }
});
