import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStorage } from "../storage/index.ts";
import { ProviderObservationsStore } from "../storage/provider-observations.ts";
import {
  createProviderMappingService,
  ProviderMappingAccessDeniedError,
  ProviderMappingAccountNotFoundError,
  ProviderMappingConnectionError,
  ProviderMappingSnapshotConflictError,
} from "./provider-mapping-service.ts";

const observedAt = "2026-01-01T00:00:00.000Z";
const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const reader = { issuer, subject: "reader" };

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-provider-mapping-service-"));
  const path = join(directory, "app.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "household-a", name: "Synthetic A" });
  storage.bootstrapMembership({
    householdId: "household-a",
    issuer,
    subject: "owner",
    role: "owner",
    actor: owner,
  });
  storage.bootstrapMembership({
    householdId: "household-a",
    issuer,
    subject: "reader",
    role: "read-only",
    actor: owner,
  });
  storage.forHousehold("household-a").createAccount({
    id: "checking-a",
    name: "Checking",
    kind: "depository",
    currency: "USD",
  });
  storage.forHousehold("household-a").createAccount({
    id: "euro-a",
    name: "Euro",
    kind: "depository",
    currency: "EUR",
  });
  const raw = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  raw
    .prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)")
    .run(
      "household-a",
      "local",
      "simplefin",
      "a".repeat(64),
      "connected",
      "synthetic-ciphertext",
      observedAt,
      observedAt,
      null,
    );
  new ProviderObservationsStore(raw).saveSnapshot({
    householdId: "household-a",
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
          name: "Checking",
          currency: "USD",
          balance: "100.00",
          balanceDate: 1700000000,
          metadata: {},
          transactions: [],
        },
      ],
    },
  });
  const verifier = {
    authenticate: async (token: string) => (token === "owner-token" ? owner : reader),
  };
  const service = createProviderMappingService({
    verifier,
    memberships: storage,
    store: storage,
    now: () => "2026-02-01T00:00:00.000Z",
  });
  return {
    storage,
    raw,
    path,
    service,
    cleanup: () => {
      raw.close();
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

const request = {
  accessToken: "owner-token",
  householdId: "household-a",
  localConnectionId: "local",
  providerConnectionId: "institution-1",
  providerAccountId: "provider-account-1",
  snapshotId: "snapshot-1",
  ledgerAccountId: "checking-a",
  expectedRevision: 0,
  requestId: "mapping-1",
};

test("owner list/save uses staged currency and observation, audits through real storage, and replays stable timing", async () => {
  const f = fixture();
  try {
    const staged = await f.service.listStaged(request);
    assert.equal(staged.latestSnapshotId, "snapshot-1");
    assert.equal(staged.accounts[0]?.mapping, null);
    const first = await f.service.save(request);
    assert.equal(first.mapping.currency, "USD");
    assert.equal(first.mapping.observedAt, observedAt);
    assert.equal(first.mapping.mappedAt, "2026-02-01T00:00:00.000Z");
    const replay = await f.service.save(request);
    assert.equal(replay.replayed, true);
    assert.equal(replay.mapping.mappedAt, first.mapping.mappedAt);
    assert.equal(
      f.storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "provider.account-mapped").length,
      1,
    );
  } finally {
    f.cleanup();
  }
});

test("readers, unknown accounts, stale snapshots, disconnected connections, and currency conflicts are rejected", async () => {
  const f = fixture();
  try {
    await assert.rejects(
      () => f.service.listStaged({ ...request, accessToken: "reader-token" }),
      ProviderMappingAccessDeniedError,
    );
    await assert.rejects(
      () => f.service.save({ ...request, accessToken: "reader-token" }),
      ProviderMappingAccessDeniedError,
    );
    await assert.rejects(
      () =>
        f.service.save({
          ...request,
          providerAccountId: "unknown",
          requestId: "unknown",
        }),
      ProviderMappingAccountNotFoundError,
    );
    await assert.rejects(
      () =>
        f.service.save({
          ...request,
          snapshotId: "old-snapshot",
          requestId: "old",
        }),
      ProviderMappingSnapshotConflictError,
    );
    f.raw
      .prepare(
        "UPDATE provider_connections SET state='disconnected', encrypted_credential=NULL WHERE household_id=? AND connection_id=?",
      )
      .run("household-a", "local");
    await assert.rejects(
      () => f.service.save({ ...request, requestId: "disconnected" }),
      ProviderMappingConnectionError,
    );
    // The service derives USD from the staged provider. A EUR target therefore
    // reaches the audited storage boundary and is rejected without a mapping.
    f.raw
      .prepare(
        "UPDATE provider_connections SET state='connected', encrypted_credential=? WHERE household_id=? AND connection_id=?",
      )
      .run("synthetic-ciphertext", "household-a", "local");
    await assert.rejects(
      () =>
        f.service.save({
          ...request,
          ledgerAccountId: "euro-a",
          requestId: "wrong-currency",
        }),
      /currencies must match/,
    );
    assert.equal(
      f.storage
        .providerAccountMappings(owner)
        .listRevisions("household-a", "local", "institution-1", "provider-account-1").length,
      0,
    );
  } finally {
    f.cleanup();
  }
});

test("replays an authorized mapping after a newer snapshot and disconnect without stale prechecks", async () => {
  const f = fixture();
  try {
    const first = await f.service.save(request);
    new ProviderObservationsStore(f.raw).saveSnapshot({
      householdId: "household-a",
      localConnectionId: "local",
      snapshotId: "snapshot-2",
      observedAt: "2026-01-02T00:00:00.000Z",
      accounts: {
        connections: [{ connectionId: "institution-1", name: "Synthetic institution" }],
        errors: [],
        accounts: [
          {
            id: "provider-account-1",
            connectionId: "institution-1",
            name: "Checking",
            currency: "USD",
            balance: "101.00",
            balanceDate: 1700000000,
            metadata: {},
            transactions: [],
          },
        ],
      },
    });
    f.raw
      .prepare(
        "UPDATE provider_connections SET state='disconnected', encrypted_credential=NULL WHERE household_id=? AND connection_id=?",
      )
      .run("household-a", "local");
    const replay = await f.service.save(request);
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.mapping, first.mapping);
    await assert.rejects(
      () =>
        f.service.save({
          ...request,
          ledgerAccountId: "euro-a",
        }),
      /different payload/,
    );
  } finally {
    f.cleanup();
  }
});
