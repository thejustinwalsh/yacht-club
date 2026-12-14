import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ProviderDataHealthStore } from "./provider-data-health.ts";
import { ProviderObservationsStore } from "./provider-observations.ts";
import { openStorage } from "./index.ts";
import type {
  SimpleFinAccount,
  SimpleFinErrorItem,
  SimpleFinTransaction,
} from "../server/simplefin.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const nowMs = Date.parse("2026-01-02T00:00:00.000Z");

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-provider-health-"));
  const path = join(directory, "app.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "household-a", name: "Synthetic A" });
  storage.createHousehold({ id: "household-b", name: "Synthetic B" });
  storage.forHousehold("household-a").createAccount({
    id: "ledger-a",
    name: "Checking",
    kind: "depository",
    currency: "USD",
  });
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  const connection = (householdId: string, connectionId: string, state = "connected") =>
    db
      .prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)")
      .run(
        householdId,
        connectionId,
        "simplefin",
        `${householdId}-${connectionId}`.padEnd(64, "x"),
        state,
        state === "connected" ? "synthetic-encrypted" : null,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
        state === "disconnected" ? "2026-01-01T00:00:00.000Z" : null,
      );
  const stage = (
    householdId: string,
    connectionId: string,
    snapshotId: string,
    observedAt: string,
    options: {
      errors?: SimpleFinErrorItem[];
      accounts?: SimpleFinAccount[];
      transactions?: SimpleFinTransaction[];
    } = {},
  ) =>
    new ProviderObservationsStore(db).saveSnapshot({
      householdId,
      localConnectionId: connectionId,
      snapshotId,
      observedAt,
      accounts: {
        connections: [{ connectionId: "institution", name: "Synthetic bank" }],
        errors: options.errors ?? [],
        accounts: [
          {
            id: "provider-account",
            connectionId: "institution",
            name: "Synthetic checking",
            currency: "USD",
            balance: "10.00",
            balanceDate: 1_700_000_000,
            metadata: {},
            transactions: options.transactions ?? [],
          },
          ...(options.accounts ?? []),
        ],
      },
    });
  return {
    storage,
    db,
    connection,
    stage,
    cleanup() {
      db.close();
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

test("health counts latest unresolved rows within one household and current mapping", () => {
  const f = fixture();
  try {
    f.connection("household-a", "local-a");
    f.connection("household-b", "local-b");
    f.stage("household-a", "local-a", "a-1", "2026-01-01T10:00:00.000Z", {
      transactions: [
        { id: "tx-1", amount: "1.00", posted: 1700000000, pending: true, description: "First" },
      ],
    });
    f.stage("household-a", "local-a", "a-2", "2026-01-01T11:00:00.000Z", {
      transactions: [
        { id: "tx-1", amount: "1.00", posted: 1700000000, pending: false, description: "Posted" },
        { id: "tx-2", amount: "2.00", posted: 1700000100, pending: true, description: "Pending" },
      ],
    });
    f.stage("household-b", "local-b", "b-1", "2026-01-01T12:00:00.000Z", {
      transactions: [
        { id: "other", amount: "99.00", posted: 1700000000, pending: false, description: "Other" },
      ],
    });
    f.storage.providerAccountMappings(actor).saveMapping({
      householdId: "household-a",
      localConnectionId: "local-a",
      providerConnectionId: "institution",
      providerAccountId: "provider-account",
      ledgerAccountId: "ledger-a",
      currency: "USD",
      sourceSnapshotId: "a-2",
      observedAt: "2026-01-01T11:00:00.000Z",
      mappedAt: "2026-01-01T11:00:00.000Z",
      expectedRevision: 0,
      requestId: "mapping-a",
    });
    const revision = f.db
      .prepare(
        `SELECT revision FROM provider_transaction_observations
         WHERE household_id='household-a' AND connection_id='local-a'
           AND provider_connection_id='institution' AND provider_account_id='provider-account'
           AND provider_transaction_id='tx-1' ORDER BY revision DESC LIMIT 1`,
      )
      .get() as { revision: number };
    f.db
      .prepare(
        `INSERT INTO ledger_source_observations
       (household_id,source_id,account_id,posted_at,amount_minor,currency,posting_status,classification,supersedes_source_id,observed_at,observed_by_issuer,observed_by_subject)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        "household-a",
        "imported-source",
        "ledger-a",
        "2023-11-14T22:13:20.000Z",
        "100",
        "USD",
        "posted",
        "purchase",
        null,
        "2026-01-01T11:00:00.000Z",
        actor.issuer,
        actor.subject,
      );
    f.db
      .prepare(
        `INSERT INTO provider_ledger_import_requests
       (household_id,request_id,payload_hash,actor_issuer,actor_subject,result_json,created_at)
       VALUES(?,?,?,?,?,?,?)`,
      )
      .run(
        "household-a",
        "import-request",
        "synthetic-hash",
        actor.issuer,
        actor.subject,
        JSON.stringify({
          importedSourceIds: ["imported-source"],
          createdCount: 1,
          replayed: false,
        }),
        "2026-01-01T11:00:00.000Z",
      );
    f.db
      .prepare(
        `INSERT INTO provider_ledger_import_provenance
       (household_id,local_connection_id,provider_connection_id,provider_account_id,provider_transaction_id,observation_revision,source_id,snapshot_id,mapping_revision,request_id,created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        "household-a",
        "local-a",
        "institution",
        "provider-account",
        "tx-1",
        revision.revision,
        "imported-source",
        "a-2",
        1,
        "import-request",
        "2026-01-01T11:00:00.000Z",
      );
    const health = new ProviderDataHealthStore(f.db).read("household-a", nowMs);
    assert.equal(health.connectedConnectionCount, 1);
    assert.equal(health.attentionConnectionCount, 0);
    assert.equal(health.unmappedAccountCount, 0);
    assert.equal(health.unreviewedTransactionCount, 1);
    assert.equal(health.mappedAccountCount, 1);
    assert.equal(health.staleMappedAccountCount, 1);
    assert.equal(health.latestSyncAt, "2026-01-01T11:00:00.000Z");
    assert.equal(health.evaluatedAt, new Date(nowMs).toISOString());
  } finally {
    f.cleanup();
  }
});

test("disconnected connections are omitted from active attention and unresolved data counts", () => {
  const f = fixture();
  try {
    f.connection("household-a", "local-disconnected", "disconnected");
    f.stage("household-a", "local-disconnected", "disconnected-1", "2026-01-01T10:00:00.000Z", {
      transactions: [
        { id: "old-tx", amount: "1.00", posted: 1700000000, pending: false, description: "Old" },
      ],
    });
    const health = new ProviderDataHealthStore(f.db).read("household-a", nowMs);
    assert.equal(health.connectedConnectionCount, 0);
    assert.equal(health.attentionConnectionCount, 0);
    assert.equal(health.unmappedAccountCount, 0);
    assert.equal(health.unreviewedTransactionCount, 0);
    assert.equal(health.latestSyncAt, null);
  } finally {
    f.cleanup();
  }
});

test("partial sync, missing mappings, never-synced households, and household isolation are explicit", () => {
  const f = fixture();
  try {
    f.connection("household-a", "local-a");
    f.stage("household-a", "local-a", "partial-1", "2026-01-01T10:00:00.000Z", {
      errors: [{ code: "synthetic-error", message: "synthetic provider error" }],
      transactions: [
        { id: "tx", amount: "1.00", posted: 1700000000, pending: false, description: "Review" },
      ],
    });
    const store = new ProviderDataHealthStore(f.db);
    const partial = store.read("household-a", nowMs);
    assert.equal(partial.attentionConnectionCount, 1);
    assert.equal(partial.unmappedAccountCount, 1);
    assert.equal(partial.unreviewedTransactionCount, 1);
    assert.equal(partial.mappedAccountCount, 0);
    const empty = store.read("household-b", nowMs);
    assert.equal(empty.connectedConnectionCount, 0);
    assert.equal(empty.attentionConnectionCount, 0);
    assert.equal(empty.unmappedAccountCount, 0);
    assert.equal(empty.unreviewedTransactionCount, 0);
    assert.equal(empty.latestSyncAt, null);
    assert.equal(empty.mappedAccountCount, 0);
    assert.equal(empty.staleMappedAccountCount, 0);
  } finally {
    f.cleanup();
  }
});
