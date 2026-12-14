import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { openStorage } from "./index.ts";
import { sealProviderSecret } from "../server/provider-secrets.ts";
import { SyncAttemptInvalidError } from "./provider-sync.ts";
import type { SimpleFinAccounts } from "../server/simplefin.ts";
const now = Date.parse("2026-09-29T00:00:00Z"),
  end = now / 1000,
  start = end - 86400;
const actor = { issuer: "yacht-club:worker", subject: "simplefin-sync" };
const payload: SimpleFinAccounts = {
  connections: [],
  errors: [],
  accounts: [
    {
      id: "account",
      connectionId: "institution",
      name: "Synthetic account",
      currency: "USD",
      balance: "120.00",
      balanceDate: end,
      metadata: {},
      transactions: [
        {
          id: "tx",
          amount: "-2.00",
          posted: end,
          pending: false,
          description: "Synthetic item",
        },
      ],
    },
  ],
};
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "yacht-sync-commit-")),
    path = join(dir, "app.sqlite"),
    storage = openStorage({ path });
  storage.createHousehold({ id: "h", name: "Synthetic household" });
  const repo = storage.providerConnections(actor),
    at = new Date(now).toISOString();
  repo.beginClaim("h", "c", "a".repeat(64), at);
  repo.completeClaim(
    "h",
    "c",
    sealProviderSecret(
      "synthetic-access",
      { householdId: "h", connectionId: "c", provider: "simplefin" },
      randomBytes(32),
    ),
    at,
  );
  const db = new DatabaseSync(path);
  return {
    storage,
    db,
    path,
    close() {
      db.close();
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
const count = (db: DatabaseSync, table: string) =>
  Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);

test("complete commit survives reopen with permanent receipt, exact staging and one audit", () => {
  const f = fixture();
  try {
    const attempt = f.storage
      .providerSync()
      .reserveAttempt("h", "c", "daily", start, end, now);
    const input = {
      householdId: "h",
      connectionId: "c",
      runId: "daily",
      attemptId: attempt.attemptId,
      leaseToken: attempt.leaseToken,
      accounts: payload,
      nowMs: now + 1,
    };
    const result = f.storage.commitProviderSync(input, actor);
    assert.equal(result.state, "complete");
    assert.equal(count(f.db, "provider_transaction_observations"), 1);
    assert.equal(
      f.db
        .prepare(
          "SELECT completed_through_sec AS n FROM provider_sync_progress",
        )
        .get()!.n,
      end,
    );
    const reopened = openStorage({ path: f.path });
    try {
      const replay = reopened.commitProviderSync(
        { ...input, nowMs: now + 3 * 86400000 },
        actor,
      );
      assert.equal(replay.replayed, true);
      assert.deepEqual(
        { ...replay.observation, created: true },
        result.observation,
      );
      assert.equal(
        reopened
          .providerSync()
          .reserveAttempt("h", "c", "daily", start, end, now + 3 * 86400000)
          .replayed,
        true,
      );
      assert.equal(
        reopened
          .forHousehold("h")
          .listAuditEvents()
          .filter((e) => e.action === "provider.sync-completed").length,
        1,
      );
    } finally {
      reopened.close();
    }
  } finally {
    f.close();
  }
});

test("partial response stages usable data without advancing progress; a fresh reserved retry can complete", () => {
  const f = fixture();
  try {
    const partial = {
      ...payload,
      errors: [
        {
          code: "temporary",
          message: "Synthetic upstream unavailable",
          connectionId: "other",
        },
      ],
    };
    const a = f.storage
      .providerSync()
      .reserveAttempt("h", "c", "daily", start, end, now);
    const result = f.storage.commitProviderSync(
      {
        householdId: "h",
        connectionId: "c",
        runId: "daily",
        attemptId: a.attemptId,
        leaseToken: a.leaseToken,
        accounts: partial,
        nowMs: now + 1,
      },
      actor,
    );
    assert.equal(result.state, "partial");
    assert.equal(count(f.db, "provider_sync_progress"), 0);
    assert.equal(count(f.db, "provider_transaction_observations"), 1);
    const b = f.storage
      .providerSync()
      .reserveAttempt("h", "c", "daily", start, end, now + 2);
    const complete = f.storage.commitProviderSync(
      {
        householdId: "h",
        connectionId: "c",
        runId: "daily",
        attemptId: b.attemptId,
        leaseToken: b.leaseToken,
        accounts: payload,
        nowMs: now + 3,
      },
      actor,
    );
    assert.equal(complete.state, "complete");
    assert.equal(complete.observation.transactionRevisions, 0);
    assert.equal(count(f.db, "provider_observation_snapshots"), 2);
  } finally {
    f.close();
  }
});

test("expired workers, mismatched scope and disconnected connections cannot stage data", () => {
  const f = fixture();
  try {
    const a = f.storage
      .providerSync()
      .reserveAttempt("h", "c", "daily", start, end, now, 10);
    const b = f.storage
      .providerSync()
      .reserveAttempt("h", "c", "daily", start, end, now + 11);
    const input = {
      householdId: "h",
      connectionId: "c",
      runId: "daily",
      attemptId: a.attemptId,
      leaseToken: a.leaseToken,
      accounts: payload,
      nowMs: now + 12,
    };
    assert.throws(
      () => f.storage.commitProviderSync(input, actor),
      SyncAttemptInvalidError,
    );
    assert.throws(
      () =>
        f.storage.commitProviderSync(
          {
            ...input,
            attemptId: b.attemptId,
            leaseToken: b.leaseToken,
            householdId: "other",
          },
          actor,
        ),
      SyncAttemptInvalidError,
    );
    f.storage
      .providerConnections(actor)
      .disconnect("h", "c", new Date(now + 13).toISOString());
    assert.throws(
      () =>
        f.storage.commitProviderSync(
          {
            ...input,
            attemptId: b.attemptId,
            leaseToken: b.leaseToken,
            nowMs: now + 14,
          },
          actor,
        ),
      SyncAttemptInvalidError,
    );
    assert.equal(count(f.db, "provider_observation_snapshots"), 0);
  } finally {
    f.close();
  }
});

test("audit failure rolls back observations, attempt, checkpoint and schedule together", () => {
  const f = fixture();
  try {
    const a = f.storage
      .providerSync()
      .reserveAttempt("h", "c", "daily", start, end, now);
    f.db.exec(
      "CREATE TRIGGER fail_sync_audit BEFORE INSERT ON audit_events WHEN NEW.action='provider.sync-completed' BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END;",
    );
    assert.throws(
      () =>
        f.storage.commitProviderSync(
          {
            householdId: "h",
            connectionId: "c",
            runId: "daily",
            attemptId: a.attemptId,
            leaseToken: a.leaseToken,
            accounts: payload,
            nowMs: now + 1,
          },
          actor,
        ),
      /synthetic audit failure/,
    );
    assert.equal(count(f.db, "provider_observation_snapshots"), 0);
    assert.equal(count(f.db, "provider_sync_progress"), 0);
    assert.equal(
      f.db.prepare("SELECT state FROM provider_sync_attempts").get()!.state,
      "reserved",
    );
    assert.equal(
      f.db.prepare("SELECT last_success_at FROM provider_sync_schedules").get()!
        .last_success_at,
      null,
    );
  } finally {
    f.close();
  }
});
