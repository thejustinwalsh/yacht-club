import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProviderObservationsStore } from "./provider-observations.ts";
import { openStorage } from "./index.ts";

const observedAt = "2026-01-01T00:00:00.000Z";
const actor = { issuer: "https://access.example.test", subject: "owner" };

function temporary() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-provider-mapping-integration-"));
  return {
    path: join(directory, "app.sqlite"),
    cleanup: () => rmSync(directory, { recursive: true, force: true }),
  };
}

function stageSnapshot(path: string) {
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  try {
    db.prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)").run(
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
    new ProviderObservationsStore(db).saveSnapshot({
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
  } finally {
    db.close();
  }
}

function setup(path: string) {
  const storage = openStorage({ path });
  storage.createHousehold({ id: "household-a", name: "Synthetic A" });
  storage.createHousehold({ id: "household-b", name: "Synthetic B" });
  storage.forHousehold("household-a").createAccount({
    id: "checking-a",
    name: "Checking",
    kind: "depository",
    currency: "USD",
  });
  stageSnapshot(path);
  return storage;
}

function mappingInput(requestId: string, expectedRevision = 0, mappedAt = observedAt) {
  return {
    householdId: "household-a",
    localConnectionId: "local",
    providerConnectionId: "institution-1",
    providerAccountId: "provider-account-1",
    ledgerAccountId: "checking-a",
    currency: "USD",
    sourceSnapshotId: "snapshot-1",
    observedAt,
    mappedAt,
    expectedRevision,
    requestId,
  };
}

test("real openStorage wrapper audits once, replays later mappedAt, and survives reopen", () => {
  const t = temporary();
  const storage = setup(t.path);
  try {
    const before = storage.listAccounts("household-a");
    const mappings = storage.providerAccountMappings(actor);
    const first = mappings.saveMapping(mappingInput("mapping-1"));
    assert.equal(first.replayed, false);
    assert.equal(first.mapping.revision, 1);
    const staged = storage.listStaged("household-a", "local");
    assert.equal(staged.latestSnapshotId, "snapshot-1");
    assert.equal(staged.accounts.length, 1);
    assert.equal(staged.accounts[0]?.mapping?.ledgerAccountId, "checking-a");
    assert.equal(staged.accounts[0]?.balance, "100.00");
    const sourceDb = new DatabaseSync(t.path);
    try {
      sourceDb
        .prepare("INSERT INTO provider_sync_progress VALUES(?,?,?)")
        .run("household-a", "local", 1700000000);
      assert.equal(
        storage.listStaged("household-a", "local").sync.state,
        "none",
        "an older checkpoint does not prove the latest snapshot completed",
      );
    } finally {
      sourceDb.close();
    }
    assert.throws(() => storage.listStaged("household-b", "local"), /not found/);
    assert.equal(
      mappings.listRevisions("household-a", "local", "institution-1", "provider-account-1").length,
      1,
    );
    assert.equal(
      storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "provider.account-mapped").length,
      1,
    );

    const replay = mappings.saveMapping(mappingInput("mapping-1", 0, "2026-02-01T00:00:00Z"));
    assert.equal(replay.replayed, true);
    assert.equal(replay.mapping.mappedAt, first.mapping.mappedAt);
    assert.equal(
      mappings.listRevisions("household-a", "local", "institution-1", "provider-account-1").length,
      1,
    );
    assert.equal(
      storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "provider.account-mapped").length,
      1,
    );
    assert.deepEqual(storage.listAccounts("household-a"), before);
  } finally {
    storage.close();
  }
  try {
    const reopened = openStorage({ path: t.path });
    try {
      const current = reopened
        .providerAccountMappings(actor)
        .getCurrent("household-a", "local", "institution-1", "provider-account-1");
      assert.equal(current?.revision, 1);
      assert.equal(current?.ledgerAccountId, "checking-a");
      assert.equal(reopened.listStaged("household-a", "local").accounts[0]?.mapping?.revision, 1);
    } finally {
      reopened.close();
    }
  } finally {
    t.cleanup();
  }
});

test("audit failure rolls back a correction and leaves the previous mapping intact", () => {
  const t = temporary();
  const storage = setup(t.path);
  try {
    const mappings = storage.providerAccountMappings(actor);
    mappings.saveMapping(mappingInput("mapping-1"));
    const raw = new DatabaseSync(t.path, { enableForeignKeyConstraints: true });
    try {
      raw.exec(`CREATE TRIGGER reject_provider_mapping_audit
        BEFORE INSERT ON audit_events
        WHEN NEW.action = 'provider.account-mapped'
        BEGIN SELECT RAISE(ABORT, 'synthetic audit rejection'); END;`);
      assert.throws(
        () => mappings.saveMapping(mappingInput("mapping-2", 1, "2026-02-02T00:00:00Z")),
        /synthetic audit rejection/,
      );
      assert.equal(
        mappings.getCurrent("household-a", "local", "institution-1", "provider-account-1")
          ?.revision,
        1,
      );
      assert.equal(
        mappings.listRevisions("household-a", "local", "institution-1", "provider-account-1")
          .length,
        1,
      );
      assert.equal(
        storage
          .forHousehold("household-a")
          .listAuditEvents()
          .filter((event) => event.action === "provider.account-mapped").length,
        1,
      );
      raw.exec("DROP TRIGGER reject_provider_mapping_audit");
    } finally {
      raw.close();
    }
    const corrected = mappings.saveMapping(mappingInput("mapping-2", 1, "2026-02-02T00:00:00Z"));
    assert.equal(corrected.mapping.revision, 2);
    assert.equal(
      mappings.listRevisions("household-a", "local", "institution-1", "provider-account-1").length,
      2,
    );
    assert.equal(
      storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "provider.account-mapped").length,
      2,
    );
  } finally {
    storage.close();
    t.cleanup();
  }
});
