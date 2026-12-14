import { migrations } from "./migrations.ts";
import { openStorage } from "./index.ts";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { randomBytes } from "node:crypto";
import {
  PROVIDER_CONNECTIONS_MIGRATION_SQL,
  ProviderConnectionAlreadyExistsError,
  ProviderConnectionsStore,
} from "./provider-connections.ts";
import { PROVIDER_SYNC_MIGRATION_SQL } from "./provider-sync.ts";
import { PROVIDER_SYNC_PROGRESS_SQL } from "./provider-sync-commit.ts";
import { PROVIDER_OBSERVATIONS_MIGRATION_SQL } from "./provider-observations.ts";
import { sealProviderSecret } from "../server/provider-secrets.ts";
const at = "2026-09-29T00:00:00Z";
const key = randomBytes(32);
const fingerprintA = "a".repeat(64);
const fingerprintB = "b".repeat(64);
const identity = (connectionId: string) => ({
  householdId: "h",
  connectionId,
  provider: "simplefin" as const,
});

function database() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-provider-"));
  const path = join(directory, "state.sqlite");
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA foreign_keys = ON; CREATE TABLE households (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);",
  );
  db.exec(PROVIDER_CONNECTIONS_MIGRATION_SQL);
  db.prepare("INSERT INTO households VALUES (?, ?, ?), (?, ?, ?)").run(
    "h1",
    "One",
    "2026-01-01",
    "h2",
    "Two",
    "2026-01-01",
  );
  return { db, path, directory };
}

test("connection lifecycle persists across reopen and metadata omits credentials", () => {
  const fixture = database();
  const store = new ProviderConnectionsStore(fixture.db);
  const claim = store.beginClaim("h1", "c1", fingerprintA, at);
  assert.equal(claim.created, true);
  assert.equal(
    store.completeClaim(
      "h1",
      "c1",
      sealProviderSecret("simplefin-token", identity("c1"), key),
      "2026-09-29T00:01:00Z",
    ).state,
    "connected",
  );
  assert.ok(store.getCredential("h1", "c1"));
  const credential = store.getCredential("h1", "c1");
  assert.equal("encryptedCredential" in store.listConnections("h1")[0]!, false);
  fixture.db.close();
  const reopened = new DatabaseSync(fixture.path);
  assert.equal(new ProviderConnectionsStore(reopened).getCredential("h1", "c1"), credential);
  reopened.close();
  rmSync(fixture.directory, { recursive: true, force: true });
});

test("duplicate claim fingerprint is rejected only within its household", () => {
  const fixture = database();
  const store = new ProviderConnectionsStore(fixture.db);
  store.beginClaim("h1", "c1", fingerprintA, at);
  assert.throws(
    () => store.beginClaim("h1", "c2", fingerprintA, at),
    ProviderConnectionAlreadyExistsError,
  );
  assert.equal(store.beginClaim("h2", "c2", fingerprintA, at).created, true);
  fixture.db.close();
  rmSync(fixture.directory, { recursive: true, force: true });
});

test("failed and disconnected claims cannot be resurrected", () => {
  const fixture = database();
  const store = new ProviderConnectionsStore(fixture.db);
  store.beginClaim("h1", "c1", fingerprintA, at);
  assert.equal(store.failClaim("h1", "c1", at).state, "relink-required");
  assert.equal(store.getCredential("h1", "c1"), null);
  store.beginClaim("h1", "c2", fingerprintB, at);
  assert.equal(store.getCredential("h2", "c2"), null);
  assert.throws(
    () =>
      store.completeClaim(
        "h2",
        "c2",
        sealProviderSecret("wrong-household", identity("c2"), key),
        at,
      ),
    /not found/,
  );
  store.completeClaim("h1", "c2", sealProviderSecret("secret", identity("c2"), key), at);
  assert.equal(store.disconnect("h1", "c2", at).state, "disconnected");
  assert.equal(store.getCredential("h1", "c2"), null);
  assert.equal(
    store.completeClaim("h1", "c2", sealProviderSecret("resurrection", identity("c2"), key), at)
      .state,
    "disconnected",
  );
  fixture.db.close();
  rmSync(fixture.directory, { recursive: true, force: true });
});

test("an uncertain claiming state survives reopen without a credential", () => {
  const fixture = database();
  const store = new ProviderConnectionsStore(fixture.db);
  store.beginClaim("h1", "pending", fingerprintA, at);
  fixture.db.close();
  const reopened = new DatabaseSync(fixture.path);
  const restored = new ProviderConnectionsStore(reopened).listConnections("h1")[0]!;
  assert.equal(restored.state, "claiming");
  assert.equal(new ProviderConnectionsStore(reopened).getCredential("h1", "pending"), null);
  reopened.close();
  rmSync(fixture.directory, { recursive: true, force: true });
});

test("connection metadata projects durable sync freshness without provider fields", () => {
  const fixture = database();
  fixture.db.exec(PROVIDER_SYNC_MIGRATION_SQL + PROVIDER_SYNC_PROGRESS_SQL);
  const store = new ProviderConnectionsStore(fixture.db);
  store.beginClaim("h1", "sync", fingerprintA, at);
  store.completeClaim(
    "h1",
    "sync",
    sealProviderSecret("simplefin-token", identity("sync"), key),
    at,
  );
  const attemptAt = Date.parse("2026-09-29T01:00:00Z");
  fixture.db
    .prepare("INSERT INTO provider_sync_schedules VALUES(?,?,?,?)")
    .run("h1", "sync", attemptAt + 86_400_000, attemptAt);
  fixture.db
    .prepare("INSERT INTO provider_sync_runs VALUES(?,?,?,?,?,?)")
    .run("h1", "sync", "run", 1_700_000_000, 1_700_086_400, "succeeded");
  fixture.db
    .prepare("INSERT INTO provider_sync_attempts VALUES(?,?,?,?,?,?,?,?,?)")
    .run(
      "attempt",
      "h1",
      "sync",
      "run",
      "lease",
      attemptAt,
      attemptAt,
      "succeeded",
      attemptAt + 1_000,
    );
  fixture.db
    .prepare("INSERT INTO provider_sync_progress VALUES(?,?,?)")
    .run("h1", "sync", 1_700_086_400);
  const row = store.listConnections("h1")[0]!;
  assert.deepEqual(row.sync, {
    state: "complete",
    lastAttemptAt: "2026-09-29T01:00:00.000Z",
    lastSuccessfulAt: "2026-09-29T01:00:00.000Z",
    sourceDataThroughAt: "2023-11-15T22:13:20.000Z",
  });
  assert.equal("encryptedCredential" in row, false);
  fixture.db.close();
  rmSync(fixture.directory, { recursive: true, force: true });
});

test("connection metadata distinguishes durable queue, lease, partial and failure evidence", () => {
  const fixture = database();
  fixture.db.exec(
    PROVIDER_SYNC_MIGRATION_SQL + PROVIDER_SYNC_PROGRESS_SQL + PROVIDER_OBSERVATIONS_MIGRATION_SQL,
  );
  const store = new ProviderConnectionsStore(fixture.db);
  const now = Date.now();
  let fingerprintIndex = 0;
  const add = (id: string) => {
    fingerprintIndex += 1;
    store.beginClaim("h1", id, `${"a".repeat(63)}${fingerprintIndex.toString(16)}`, at);
    store.completeClaim("h1", id, sealProviderSecret("simplefin-token", identity(id), key), at);
  };
  const schedule = (id: string) =>
    fixture.db
      .prepare("INSERT INTO provider_sync_schedules VALUES(?,?,?,?)")
      .run("h1", id, now - 1, null);
  const run = (id: string, runId: string, end: number, state: string) =>
    fixture.db
      .prepare("INSERT INTO provider_sync_runs VALUES(?,?,?,?,?,?)")
      .run("h1", id, runId, 0, end, state);
  const attempt = (
    id: string,
    attemptId: string,
    runId: string,
    state: string,
    reservedAt: number,
    leaseUntil: number,
  ) =>
    fixture.db
      .prepare("INSERT INTO provider_sync_attempts VALUES(?,?,?,?,?,?,?,?,?)")
      .run(attemptId, "h1", id, runId, `${attemptId}-lease`, reservedAt, leaseUntil, state, null);

  add("queued");
  schedule("queued");
  add("running");
  run("running", "running-run", 10, "active");
  attempt("running", "running-attempt", "running-run", "reserved", now, now + 60_000);
  add("expired");
  run("expired", "expired-run", 10, "active");
  attempt("expired", "expired-attempt", "expired-run", "reserved", now - 120_000, now - 60_000);
  add("failed");
  run("failed", "failed-run", 10, "succeeded");
  attempt("failed", "failed-attempt", "failed-run", "failed", now - 10_000, now - 1_000);
  add("partial");
  run("partial", "partial-run", 10, "succeeded");
  attempt("partial", "partial-attempt", "partial-run", "failed", now - 9_000, now - 1_000);
  fixture.db
    .prepare("INSERT INTO provider_observation_snapshots VALUES(?,?,?,?,?,?)")
    .run(
      "h1",
      "partial",
      "partial-attempt",
      at,
      "hash",
      '{"accounts":[],"errors":[{"code":"partial"}]}',
    );
  add("remaining");
  run("remaining", "remaining-run", 10, "succeeded");
  attempt("remaining", "remaining-attempt", "remaining-run", "succeeded", now - 8_000, now - 1_000);
  fixture.db.prepare("INSERT INTO provider_sync_progress VALUES(?,?,?)").run("h1", "remaining", 5);
  add("newer");
  run("newer", "newer-complete", 10, "succeeded");
  attempt("newer", "newer-attempt", "newer-complete", "succeeded", now - 7_000, now - 1_000);
  fixture.db.prepare("INSERT INTO provider_sync_progress VALUES(?,?,?)").run("h1", "newer", 10);
  run("newer", "newer-active", 20, "active");
  add("disconnected");
  run("disconnected", "disconnected-run", 10, "active");
  attempt(
    "disconnected",
    "disconnected-attempt",
    "disconnected-run",
    "reserved",
    now,
    now + 60_000,
  );
  store.disconnect("h1", "disconnected", at);

  const statuses = Object.fromEntries(
    store.listConnections("h1").map((row) => [row.connectionId, row.sync?.state]),
  );
  assert.deepEqual(statuses, {
    queued: "queued",
    running: "running",
    expired: "unavailable",
    failed: "failed",
    partial: "partial",
    remaining: "partial",
    newer: "queued",
    disconnected: "unavailable",
  });
  fixture.db.close();
  rmSync(fixture.directory, { recursive: true, force: true });
});

test("application migration and audit commit together, including rollback on audit failure", () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-provider-audit-"));
  const path = join(directory, "household.sqlite");
  const storage = openStorage({ path });
  const observer = new DatabaseSync(path);
  try {
    storage.createHousehold({ id: "h", name: "Synthetic" });
    const repository = storage.providerConnections({
      issuer: "test",
      subject: "owner",
    });
    repository.beginClaim("h", "c", "a".repeat(64), "2026-09-30T00:00:00Z");
    const audit = storage
      .forHousehold("h")
      .listAuditEvents()
      .find((event) => event.action === "provider.claim-started");
    assert.ok(audit);
    observer.exec(
      `CREATE TRIGGER reject_provider_audit BEFORE INSERT ON audit_events WHEN NEW.action = 'provider.claim-started' BEGIN SELECT RAISE(ABORT, 'test audit failure'); END;`,
    );
    assert.throws(
      () => repository.beginClaim("h", "failed", "b".repeat(64), "2026-09-30T00:00:00Z"),
      /test audit failure/,
    );
    assert.equal(repository.listConnections("h").length, 1);
    assert.deepEqual(
      storage.migrationVersions(),
      migrations.map((migration) => migration.version),
    );
  } finally {
    observer.close();
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
