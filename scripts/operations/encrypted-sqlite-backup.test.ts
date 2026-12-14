import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ConversationId, EntryId } from "@earendil-works/pi-durable";
import { openNodeSqliteDatabase } from "@earendil-works/pi-durable/storage/sqlite/node";
import { SqliteStorage } from "@earendil-works/pi-durable/storage/sqlite";
import { OpenWorkflow, defineWorkflow } from "openworkflow";
import { BackendSqlite } from "openworkflow/sqlite";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { openStorage } from "../../packages/storage/index.ts";
import { migrations } from "../../packages/storage/migrations.ts";
import { backupSqlite, readBackupKey, restoreSqlite } from "./encrypted-sqlite-backup.ts";

const key = "test-only backup key with enough entropy";

function temporaryWorkspace(): {
  readonly directory: string;
  readonly source: string;
  readonly encrypted: string;
  readonly restored: string;
  dispose(): void;
} {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-encrypted-backup-"));
  return {
    directory,
    source: join(directory, "source.sqlite"),
    encrypted: join(directory, "source.ycbak"),
    restored: join(directory, "restored.sqlite"),
    dispose() {
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function createSyntheticDatabase(path: string): void {
  const storage = openStorage({ path });
  storage.createHousehold({
    id: "household-test",
    name: "Synthetic test household",
    createdAt: "2026-09-29T00:00:00.000Z",
  });
  storage.close();
}

test("backs up and restores a synthetic SQLite database without exposing a permissive artifact", async () => {
  const workspace = temporaryWorkspace();
  try {
    createSyntheticDatabase(workspace.source);
    const backend = BackendSqlite.connect(workspace.source, {
      namespaceId: "yacht-club",
    });
    const client = new OpenWorkflow({ backend });
    const workflow = defineWorkflow({ name: "synthetic-backup-check", version: "1" }, async () => ({
      state: "complete",
    }));
    const queued = await client.runWorkflow(workflow.spec, undefined, {
      availableAt: new Date(Date.now() + 86400000),
      idempotencyKey: "synthetic-backup-run",
    });
    await backend.stop();
    const piDatabase = await openNodeSqliteDatabase(workspace.source);
    piDatabase.exec("PRAGMA synchronous=FULL");
    const pi = await SqliteStorage.open(piDatabase);
    const conversationId = await pi.mintId<ConversationId>();
    const entryId = await pi.mintId<EntryId>();
    const entry = {
      id: entryId,
      conversationId,
      kind: "synthetic.backup",
      data: { text: "Synthetic Patch conversation" },
    };
    await pi.commit(
      [
        { type: "conversation", value: { id: conversationId } },
        { type: "entry", value: entry },
      ],
      BACKGROUND_CONTEXT,
    );
    // Snapshot while Pi still owns its live connection, including WAL commits.
    try {
      await backupSqlite({
        sourcePath: workspace.source,
        outputPath: workspace.encrypted,
        key,
      });
    } finally {
      await pi.close(BACKGROUND_CONTEXT);
    }
    assert.equal(statSync(workspace.encrypted).mode & 0o077, 0);
    await restoreSqlite({
      inputPath: workspace.encrypted,
      destinationPath: workspace.restored,
      key,
    });
    assert.equal(statSync(workspace.restored).mode & 0o077, 0);

    const restored = openStorage({ path: workspace.restored });
    assert.equal(restored.getHousehold("household-test")?.name, "Synthetic test household");
    assert.ok(restored.migrationVersions().length > 0);
    assert.ok(restored.durableDispatch().blockedUntil() > Date.now() + 23 * 3600000);
    assert.equal(restored.durableDispatch().prepareDueSyncs(Date.now()), 0);
    restored.close();
    const restoredPi = await SqliteStorage.open(await openNodeSqliteDatabase(workspace.restored));
    try {
      assert.deepEqual(await restoredPi.conversation(conversationId, BACKGROUND_CONTEXT), {
        id: conversationId,
      });
      assert.deepEqual(
        (await restoredPi.entry(conversationId, entryId, BACKGROUND_CONTEXT))?.entry,
        entry,
      );
    } finally {
      await restoredPi.close(BACKGROUND_CONTEXT);
    }
    const restoredBackend = BackendSqlite.connect(workspace.restored, {
      namespaceId: "yacht-club",
    });
    try {
      const run = await restoredBackend.getWorkflowRun({
        workflowRunId: queued.workflowRun.id,
      });
      assert.equal(run?.status, "pending");
      assert.equal(run?.idempotencyKey, "synthetic-backup-run");
    } finally {
      await restoredBackend.stop();
    }
  } finally {
    workspace.dispose();
  }
});

test("rejects a missing table implied by applied migrations without publishing a backup", async () => {
  const workspace = temporaryWorkspace();
  try {
    createSyntheticDatabase(workspace.source);
    const database = new DatabaseSync(workspace.source);
    try {
      database.exec("DROP TABLE durable_dispatch_jobs");
    } finally {
      database.close();
    }

    await assert.rejects(
      backupSqlite({
        sourcePath: workspace.source,
        outputPath: workspace.encrypted,
        key,
      }),
      /missing applied tables: durable_dispatch_jobs/,
    );
    assert.equal(existsSync(workspace.encrypted), false);
  } finally {
    workspace.dispose();
  }
});

test("accepts an older application snapshot and rejects a partial OpenWorkflow schema", async () => {
  const older = temporaryWorkspace();
  try {
    const database = new DatabaseSync(older.source);
    try {
      database.exec(
        "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)",
      );
      database.exec(migrations[0]!.sql);
      database
        .prepare("INSERT INTO schema_migrations VALUES (?, ?, ?)")
        .run(1, migrations[0]!.name, new Date().toISOString());
    } finally {
      database.close();
    }
    await backupSqlite({
      sourcePath: older.source,
      outputPath: older.encrypted,
      key,
    });
    assert.equal(existsSync(older.encrypted), true);
    await restoreSqlite({ inputPath: older.encrypted, destinationPath: older.restored, key });
    const upgraded = openStorage({ path: older.restored });
    try {
      assert.deepEqual(
        upgraded.migrationVersions(),
        migrations.map(({ version }) => version),
      );
      assert.ok(upgraded.durableDispatch().blockedUntil() > Date.now());
    } finally {
      upgraded.close();
    }
  } finally {
    older.dispose();
  }

  const partial = temporaryWorkspace();
  try {
    createSyntheticDatabase(partial.source);
    const backend = BackendSqlite.connect(partial.source, {
      namespaceId: "yacht-club",
    });
    await backend.stop();
    const database = new DatabaseSync(partial.source);
    try {
      database.exec("PRAGMA foreign_keys=OFF; DROP TABLE step_attempts");
    } finally {
      database.close();
    }
    await assert.rejects(
      backupSqlite({
        sourcePath: partial.source,
        outputPath: partial.encrypted,
        key,
      }),
      /missing applied tables: step_attempts/,
    );
    assert.equal(existsSync(partial.encrypted), false);
  } finally {
    partial.dispose();
  }
});

test("refuses tampered or wrongly keyed backups without creating a destination", async () => {
  const workspace = temporaryWorkspace();
  try {
    createSyntheticDatabase(workspace.source);
    await backupSqlite({
      sourcePath: workspace.source,
      outputPath: workspace.encrypted,
      key,
    });

    const tampered = Buffer.from(readFileSync(workspace.encrypted));
    tampered[Math.floor(tampered.length / 2)] ^= 0x01;
    writeFileSync(workspace.encrypted, tampered, { mode: 0o600 });
    await assert.rejects(
      restoreSqlite({
        inputPath: workspace.encrypted,
        destinationPath: workspace.restored,
        key,
      }),
    );
    assert.equal(existsSync(workspace.restored), false);

    const validBackup = join(workspace.directory, "valid.ycbak");
    await backupSqlite({
      sourcePath: workspace.source,
      outputPath: validBackup,
      key,
    });
    await assert.rejects(
      restoreSqlite({
        inputPath: validBackup,
        destinationPath: workspace.restored,
        key: "another test-only backup key with entropy",
      }),
    );
    assert.equal(existsSync(workspace.restored), false);
  } finally {
    workspace.dispose();
  }
});

test("refuses an existing restore target and permissive key files", async () => {
  const workspace = temporaryWorkspace();
  try {
    createSyntheticDatabase(workspace.source);
    await backupSqlite({
      sourcePath: workspace.source,
      outputPath: workspace.encrypted,
      key,
    });
    writeFileSync(workspace.restored, "do not replace", { mode: 0o600 });
    await assert.rejects(
      restoreSqlite({
        inputPath: workspace.encrypted,
        destinationPath: workspace.restored,
        key,
      }),
      /refusing to overwrite/,
    );
    assert.equal(readFileSync(workspace.restored, "utf8"), "do not replace");

    const keyFile = join(workspace.directory, "backup.key");
    writeFileSync(keyFile, `${key}\n`, { mode: 0o600 });
    chmodSync(keyFile, 0o644);
    assert.throws(() => readBackupKey({ keyFile }), /must not be readable by group or others/);
    chmodSync(keyFile, 0o600);
    assert.equal(readBackupKey({ keyFile }), key);
  } finally {
    workspace.dispose();
  }
});

test("rejects a synthetically corrupted foreign-key snapshot before creating an encrypted backup", async () => {
  const workspace = temporaryWorkspace();
  try {
    createSyntheticDatabase(workspace.source);
    const database = new DatabaseSync(workspace.source);
    try {
      database.exec("PRAGMA foreign_keys = OFF");
      database
        .prepare(
          "INSERT INTO accounts (id, household_id, name, kind, currency, external_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          "orphan-account",
          "missing-household",
          "Orphan",
          "depository",
          "USD",
          "synthetic-orphan",
          "2026-09-29T00:00:00.000Z",
        );
    } finally {
      database.close();
    }

    await assert.rejects(
      backupSqlite({
        sourcePath: workspace.source,
        outputPath: workspace.encrypted,
        key,
      }),
      /foreign key check failed/,
    );
    assert.equal(existsSync(workspace.encrypted), false);
  } finally {
    workspace.dispose();
  }
});

test("rejects an incomplete Pi Durable schema before publishing a household backup", async () => {
  const workspace = temporaryWorkspace();
  try {
    createSyntheticDatabase(workspace.source);
    const pi = await SqliteStorage.open(await openNodeSqliteDatabase(workspace.source));
    await pi.close(BACKGROUND_CONTEXT);
    const corrupt = new DatabaseSync(workspace.source);
    corrupt.exec("DROP TABLE document_revisions");
    corrupt.close();
    await assert.rejects(
      backupSqlite({ sourcePath: workspace.source, outputPath: workspace.encrypted, key }),
      /missing applied tables: document_revisions/,
    );
    assert.equal(existsSync(workspace.encrypted), false);
  } finally {
    workspace.dispose();
  }
});

test("sharing, category decisions and durable receipts survive an encrypted restore", async () => {
  const workspace = temporaryWorkspace();
  try {
    createSyntheticDatabase(workspace.source);
    const storage = openStorage({ path: workspace.source });
    const actor = { issuer: "https://synthetic.test", subject: "owner" };
    storage.bootstrapMembership({ householdId: "household-test", ...actor, role: "owner", actor });
    storage
      .forHousehold("household-test")
      .createAccount({
        id: "card",
        name: "Synthetic card",
        kind: "credit",
        currency: "USD",
        actor,
      });
    storage.importLedger({
      householdId: "household-test",
      actor,
      pairs: [],
      transactions: [
        {
          sourceId: "charge",
          accountId: "card",
          postedAt: "2026-10-14T12:00:00Z",
          amount: { currency: "USD", minor: "-1200" },
          classification: "purchase",
          status: "posted",
        },
      ],
    });
    storage
      .householdInvitations()
      .create({
        id: "invite",
        householdId: "household-test",
        role: "read-only",
        tokenDigest: "a".repeat(64),
        createdAt: "2026-10-14T12:00:00.000Z",
        expiresAt: "2026-10-21T12:00:00.000Z",
        actor,
      });
    storage
      .chargeCategories()
      .saveAssignment({
        householdId: "household-test",
        sourceId: "charge",
        sourceRevision: 1,
        sourceKind: "purchase",
        expectedAssignmentRevision: null,
        categoryId: "food",
        provenance: "human",
        actor,
      });
    storage.close();
    await backupSqlite({ sourcePath: workspace.source, outputPath: workspace.encrypted, key });
    await restoreSqlite({
      inputPath: workspace.encrypted,
      destinationPath: workspace.restored,
      key,
    });
    const restored = openStorage({ path: workspace.restored });
    try {
      assert.equal(restored.householdInvitations().list("household-test").length, 1);
      assert.equal(
        restored
          .chargeCategories()
          .getCurrent({ householdId: "household-test", sourceId: "charge", sourceRevision: 1 })
          ?.categoryId,
        "food",
      );
      assert.equal(restored.chargeCategoryJobs().progress("household-test").pending, 1);
    } finally {
      restored.close();
    }
  } finally {
    workspace.dispose();
  }
});
