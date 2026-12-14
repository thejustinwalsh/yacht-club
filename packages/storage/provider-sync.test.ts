import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { PROVIDER_CONNECTIONS_MIGRATION_SQL } from "./provider-connections.ts";
import {
  PROVIDER_SYNC_MIGRATION_SQL,
  ProviderSyncStore,
  SyncAttemptConflictError,
  SyncAttemptInvalidError,
  SyncBudgetExceededError,
} from "./provider-sync.ts";

function fixture(path = ":memory:") {
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA foreign_keys=ON; CREATE TABLE households (id TEXT PRIMARY KEY); INSERT INTO households VALUES ('h1'), ('h2');",
  );
  db.exec(PROVIDER_CONNECTIONS_MIGRATION_SQL);
  db.prepare(
    "INSERT INTO provider_connections (household_id, connection_id, provider, token_fingerprint, state, encrypted_credential, created_at, updated_at) VALUES (?, ?, 'simplefin', ?, 'connected', ?, ?, ?), (?, ?, 'simplefin', ?, 'connected', ?, ?, ?)",
  ).run(
    "h1",
    "c1",
    "a".repeat(64),
    "synthetic",
    "2026-01-01T00:00:00Z",
    "2026-01-01T00:00:00Z",
    "h2",
    "c2",
    "b".repeat(64),
    "synthetic",
    "2026-01-01T00:00:00Z",
    "2026-01-01T00:00:00Z",
  );
  db.exec(PROVIDER_SYNC_MIGRATION_SQL);
  return db;
}

test("reserves and finishes attempts with a durable daily schedule", () => {
  const db = fixture(),
    store = new ProviderSyncStore(db),
    now = 1_800_000_000_000;
  const attempt = store.reserveAttempt(
    "h1",
    "c1",
    "run-1",
    1800000000,
    1800086400,
    now,
  );
  assert.equal(
    store.finishAttempt(attempt.attemptId, attempt.leaseToken, now + 1, true)
      .nextDueAt,
    now + 1 + 86_400_000,
  );
  assert.equal(
    store.reserveAttempt("h1", "c1", "run-1", 1800000000, 1800086400, now + 2)
      .replayed,
    true,
  );
  db.close();
});

test("restore hold fences direct reservation and completion without consuming another attempt", () => {
  const db = fixture(), store = new ProviderSyncStore(db), now = 1_800_000_000_000;
  try {
    const attempt = store.reserveAttempt("h1", "c1", "before-restore", 1800000000, 1800086400, now);
    db.exec("CREATE TABLE durable_runtime_state (key TEXT PRIMARY KEY, blocked_until_ms INTEGER NOT NULL)");
    db.prepare("INSERT INTO durable_runtime_state VALUES ('restore', ?)").run(now + 86400000);
    assert.throws(() => store.reserveAttempt("h2", "c2", "held", 1800000000, 1800086400, now + 1));
    assert.throws(() => store.finishAttempt(attempt.attemptId, attempt.leaseToken, now + 1, true));
    assert.equal(db.prepare("SELECT count(*) AS n FROM provider_sync_attempts").get()!.n, 1);
    assert.equal(store.getRun("h1", "c1", "before-restore")?.state, "active");
    const released = store.reserveAttempt("h2", "c2", "held", 1800000000, 1800086400, now + 86400000);
    assert.equal(released.replayed, false);
  } finally { db.close(); }
});

test("counts failures in the rolling budget and does not refund them", () => {
  const db = fixture(),
    store = new ProviderSyncStore(db),
    now = 1_800_000_000_000;
  for (let index = 0; index < 24; index += 1) {
    const attempt = store.reserveAttempt(
      "h1",
      "c1",
      `run-${index}`,
      1800000000,
      1800086400,
      now + index * 20_000,
    );
    store.finishAttempt(
      attempt.attemptId,
      attempt.leaseToken,
      now + index * 20_000 + 1,
      false,
    );
  }
  assert.throws(
    () =>
      store.reserveAttempt(
        "h1",
        "c1",
        "run-final",
        1800000000,
        1800086400,
        now + 23 * 20_000 + 2,
      ),
    SyncBudgetExceededError,
  );
  db.close();
});

test("active leases fence duplicate work and disconnect invalidates finishing", () => {
  const db = fixture(),
    store = new ProviderSyncStore(db),
    now = 1_800_000_000_000;
  const attempt = store.reserveAttempt(
    "h1",
    "c1",
    "run-1",
    1800000000,
    1800086400,
    now,
  );
  assert.throws(
    () =>
      store.reserveAttempt(
        "h1",
        "c1",
        "run-2",
        1800000000,
        1800086400,
        now + 1,
      ),
    SyncAttemptConflictError,
  );
  db.prepare(
    "UPDATE provider_connections SET state = 'disconnected', encrypted_credential = NULL WHERE household_id = 'h1' AND connection_id = 'c1'",
  ).run();
  assert.throws(
    () =>
      store.finishAttempt(attempt.attemptId, attempt.leaseToken, now + 2, true),
    SyncAttemptInvalidError,
  );
  db.close();
});

test("file reopen preserves receipts and budgets across two connections", () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-sync-"));
  const path = join(dir, "state.sqlite");
  let db = fixture(path);
  const now = 1_800_000_000_000;
  try {
    let store = new ProviderSyncStore(db);
    const done = store.reserveAttempt(
      "h1",
      "c1",
      "done",
      1800000000,
      1800086400,
      now,
    );
    store.finishAttempt(done.attemptId, done.leaseToken, now + 1, true);
    const active = store.reserveAttempt(
      "h1",
      "c1",
      "active",
      1800000000,
      1800086400,
      now + 2,
      1000,
    );
    db.close();
    db = new DatabaseSync(path);
    store = new ProviderSyncStore(db);
    const other = new DatabaseSync(path);
    try {
      assert.throws(
        () =>
          new ProviderSyncStore(other).reserveAttempt(
            "h1",
            "c1",
            "overlap",
            1800000000,
            1800086400,
            now + 3,
          ),
        SyncAttemptConflictError,
      );
      assert.throws(
        () =>
          store.finishAttempt(
            active.attemptId,
            active.leaseToken,
            now + 1002,
            true,
          ),
        SyncAttemptInvalidError,
      );
      const takeover = new ProviderSyncStore(other).reserveAttempt(
        "h1",
        "c1",
        "active",
        1800000000,
        1800086400,
        now + 1002,
      );
      store.finishAttempt(
        takeover.attemptId,
        takeover.leaseToken,
        now + 1003,
        false,
      );
      assert.equal(
        store.reserveAttempt(
          "h1",
          "c1",
          "done",
          1800000000,
          1800086400,
          now + 2 * 86400000,
        ).replayed,
        true,
      );
      assert.equal(
        Number(
          db.prepare("SELECT count(*) AS n FROM provider_sync_attempts").get()!
            .n,
        ),
        3,
      );
      assert.throws(
        () =>
          store.reserveAttempt(
            "h2",
            "c1",
            "foreign",
            1800000000,
            1800086400,
            now + 2000,
          ),
        SyncAttemptInvalidError,
      );
    } finally {
      other.close();
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("completion joins and rolls back with the financial transaction", () => {
  const db = fixture();
  const store = new ProviderSyncStore(db);
  const now = 1_800_000_000_000;
  try {
    const attempt = store.reserveAttempt(
      "h1",
      "c1",
      "r",
      1800000000,
      1800086400,
      now,
    );
    db.exec("BEGIN IMMEDIATE");
    store.finishAttempt(attempt.attemptId, attempt.leaseToken, now + 1, true);
    db.exec("ROLLBACK");
    assert.equal(
      db.prepare("SELECT state FROM provider_sync_attempts").get()!.state,
      "reserved",
    );
    store.finishAttempt(attempt.attemptId, attempt.leaseToken, now + 2, true);
    assert.equal(
      store.reserveAttempt("h1", "c1", "r", 1800000000, 1800086400, now + 3)
        .replayed,
      true,
    );
  } finally {
    db.close();
  }
});

test("binds a run to its immutable window before replay or reservation", () => {
  const db = fixture();
  const store = new ProviderSyncStore(db);
  const now = 1_800_000_000_000;
  store.reserveAttempt("h1", "c1", "windowed", 1800000000, 1800086400, now);
  assert.throws(() => store.reserveAttempt("h1", "c1", "windowed", 1800000001, 1800086401, now + 1), SyncAttemptInvalidError);
  assert.throws(() => store.reserveAttempt("h1", "c1", "too-long", 0, 7_776_001, now), RangeError);
  db.close();
});
