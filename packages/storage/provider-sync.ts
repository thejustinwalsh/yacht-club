import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const PROVIDER_SYNC_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS provider_sync_schedules (
  household_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  next_due_at INTEGER NOT NULL,
  last_success_at INTEGER,
  PRIMARY KEY (household_id, connection_id),
  FOREIGN KEY (household_id, connection_id) REFERENCES provider_connections(household_id, connection_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS provider_sync_attempts (
  attempt_id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  lease_token TEXT NOT NULL,
  reserved_at INTEGER NOT NULL,
  lease_until INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('reserved', 'succeeded', 'failed')),
  finished_at INTEGER,
  FOREIGN KEY (household_id, connection_id) REFERENCES provider_connections(household_id, connection_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS provider_sync_runs (
  household_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  window_start_sec INTEGER NOT NULL,
  window_end_sec INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('active', 'succeeded')),
  PRIMARY KEY (household_id, connection_id, run_id),
  FOREIGN KEY (household_id, connection_id) REFERENCES provider_connections(household_id, connection_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS provider_sync_attempts_window ON provider_sync_attempts(household_id, connection_id, reserved_at);
`;

const DAY_MS = 86_400_000;
const MAX_ATTEMPTS = 24;
export type SyncAttemptResult = Readonly<{
  attemptId: string;
  leaseToken: string;
  leaseUntil: number;
  replayed: boolean;
}>;
export type SyncFinishResult = Readonly<{
  state: "succeeded" | "failed";
  nextDueAt: number | null;
}>;
export class SyncBudgetExceededError extends Error {
  override name = "SyncBudgetExceededError";
}
export class SyncAttemptConflictError extends Error {
  override name = "SyncAttemptConflictError";
}
export class SyncAttemptInvalidError extends Error {
  override name = "SyncAttemptInvalidError";
}

function id(value: string, label: string) {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 128 ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function epoch(value: number, label: string) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 8_640_000_000_000_000
  )
    throw new TypeError(
      `${label} must be a non-negative epoch millisecond value.`,
    );
  return value;
}

export class ProviderSyncStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  getRun(
    householdId: string,
    connectionId: string,
    runId: string,
  ): Readonly<{
    windowStartSec: number;
    windowEndSec: number;
    state: "active" | "succeeded";
  }> | null {
    const row = this.database
      .prepare(
        "SELECT window_start_sec,window_end_sec,state FROM provider_sync_runs WHERE household_id=? AND connection_id=? AND run_id=?",
      )
      .get(
        id(householdId, "Household id"),
        id(connectionId, "Connection id"),
        id(runId, "Run id"),
      ) as
      | {
          window_start_sec: number;
          window_end_sec: number;
          state: "active" | "succeeded";
        }
      | undefined;
    return row
      ? {
          windowStartSec: row.window_start_sec,
          windowEndSec: row.window_end_sec,
          state: row.state,
        }
      : null;
  }

  completedThrough(householdId: string, connectionId: string): number | null {
    const row = this.database
      .prepare(
        "SELECT completed_through_sec FROM provider_sync_progress WHERE household_id=? AND connection_id=?",
      )
      .get(
        id(householdId, "Household id"),
        id(connectionId, "Connection id"),
      ) as { completed_through_sec: number } | undefined;
    return row?.completed_through_sec ?? null;
  }

  private assertRecoveryReady(now: number): void {
    // Isolated legacy stores may not yet have the migration; restored files do.
    if (
      !this.database
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='durable_runtime_state'",
        )
        .get()
    )
      return;
    const row = this.database
      .prepare(
        "SELECT max(blocked_until_ms) AS until FROM durable_runtime_state",
      )
      .get()!;
    if (Number(row.until ?? 0) > now)
      throw new SyncAttemptInvalidError(
        "Provider reads are held after database recovery.",
      );
  }

  reserveAttempt(
    householdId: string,
    connectionId: string,
    runId: string,
    windowStartSec: number,
    windowEndSec: number,
    nowMs: number,
    leaseMs = 300_000,
  ): SyncAttemptResult {
    const household = id(householdId, "Household id"),
      connection = id(connectionId, "Connection id"),
      run = id(runId, "Run id"),
      now = epoch(nowMs, "Current time");
    if (
      !Number.isSafeInteger(windowStartSec) ||
      !Number.isSafeInteger(windowEndSec) ||
      windowStartSec < 0 ||
      windowEndSec < windowStartSec ||
      windowEndSec - windowStartSec > 7_776_000
    )
      throw new RangeError(
        "Sync window must be a non-negative Unix-second interval no longer than 90 days.",
      );
    if (
      !Number.isSafeInteger(leaseMs) ||
      leaseMs < 1 ||
      leaseMs > DAY_MS ||
      now > 8_640_000_000_000_000 - leaseMs
    )
      throw new RangeError("Lease duration is invalid.");
    if (this.database.isTransaction)
      throw new SyncAttemptInvalidError(
        "Reserve a request outside a financial transaction before network I/O.",
      );
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.assertRecoveryReady(now);
      const connectionRow = this.database
        .prepare(
          "SELECT state FROM provider_connections WHERE household_id = ? AND connection_id = ?",
        )
        .get(household, connection) as { state?: unknown } | undefined;
      if (!connectionRow || connectionRow.state !== "connected")
        throw new SyncAttemptInvalidError(
          "Only connected provider connections can sync.",
        );
      this.database
        .prepare(
          "INSERT OR IGNORE INTO provider_sync_runs (household_id, connection_id, run_id, window_start_sec, window_end_sec, state) VALUES (?, ?, ?, ?, ?, 'active')",
        )
        .run(household, connection, run, windowStartSec, windowEndSec);
      const runRow = this.database
        .prepare(
          "SELECT window_start_sec, window_end_sec FROM provider_sync_runs WHERE household_id = ? AND connection_id = ? AND run_id = ?",
        )
        .get(household, connection, run) as {
        window_start_sec: number;
        window_end_sec: number;
      };
      if (
        runRow.window_start_sec !== windowStartSec ||
        runRow.window_end_sec !== windowEndSec
      )
        throw new SyncAttemptInvalidError(
          "A sync run cannot change its request window.",
        );
      const prior = this.database
        .prepare(
          "SELECT attempt_id, lease_token, lease_until, state FROM provider_sync_attempts WHERE household_id = ? AND connection_id = ? AND run_id = ? ORDER BY reserved_at DESC LIMIT 1",
        )
        .get(household, connection, run) as
        | {
            attempt_id?: string;
            lease_token?: string;
            lease_until?: number;
            state?: string;
          }
        | undefined;
      if (prior?.state === "succeeded") {
        this.database.exec("COMMIT");
        return {
          attemptId: String(prior.attempt_id),
          leaseToken: String(prior.lease_token),
          leaseUntil: Number(prior.lease_until),
          replayed: true,
        };
      }
      const schedule = this.database
        .prepare(
          "SELECT next_due_at FROM provider_sync_schedules WHERE household_id = ? AND connection_id = ?",
        )
        .get(household, connection) as { next_due_at?: number } | undefined;
      if (!schedule)
        this.database
          .prepare(
            "INSERT INTO provider_sync_schedules (household_id, connection_id, next_due_at, last_success_at) VALUES (?, ?, ?, NULL)",
          )
          .run(household, connection, now);
      const count = this.database
        .prepare(
          "SELECT COUNT(*) AS count FROM provider_sync_attempts WHERE household_id = ? AND connection_id = ? AND reserved_at > ?",
        )
        .get(household, connection, now - DAY_MS) as { count: number };
      if (Number(count.count) >= MAX_ATTEMPTS)
        throw new SyncBudgetExceededError(
          "The provider request budget is exhausted for the rolling 24-hour window.",
        );
      const active = this.database
        .prepare(
          "SELECT attempt_id FROM provider_sync_attempts WHERE household_id = ? AND connection_id = ? AND state = 'reserved' AND lease_until > ? LIMIT 1",
        )
        .get(household, connection, now);
      if (active)
        throw new SyncAttemptConflictError(
          "A provider sync attempt is already leased.",
        );
      const attemptId = randomUUID(),
        leaseToken = randomUUID(),
        leaseUntil = now + leaseMs;
      this.database
        .prepare(
          "INSERT INTO provider_sync_attempts (attempt_id, household_id, connection_id, run_id, lease_token, reserved_at, lease_until, state, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'reserved', NULL)",
        )
        .run(
          attemptId,
          household,
          connection,
          run,
          leaseToken,
          now,
          leaseUntil,
        );
      this.database.exec("COMMIT");
      return { attemptId, leaseToken, leaseUntil, replayed: false };
    } catch (error) {
      try {
        this.database.exec("ROLLBACK");
      } catch {
        /* preserve original failure */
      }
      throw error;
    }
  }

  finishAttempt(
    attemptId: string,
    leaseToken: string,
    nowMs: number,
    success: boolean,
  ): SyncFinishResult {
    if (typeof success !== "boolean")
      throw new TypeError("Sync success must be boolean.");
    const attempt = id(attemptId, "Attempt id"),
      token = id(leaseToken, "Lease token"),
      now = epoch(nowMs, "Current time");
    const nested = this.database.isTransaction;
    this.database.exec(
      nested ? "SAVEPOINT provider_sync_finish" : "BEGIN IMMEDIATE",
    );
    try {
      this.assertRecoveryReady(now);
      const row = this.database
        .prepare(
          "SELECT a.household_id, a.connection_id, a.lease_until, a.state, c.state AS connection_state FROM provider_sync_attempts a JOIN provider_connections c ON c.household_id = a.household_id AND c.connection_id = a.connection_id WHERE a.attempt_id = ? AND a.lease_token = ?",
        )
        .get(attempt, token) as
        | {
            household_id?: string;
            connection_id?: string;
            lease_until?: number;
            state?: string;
            connection_state?: string;
          }
        | undefined;
      if (
        !row ||
        row.state !== "reserved" ||
        row.connection_state !== "connected" ||
        Number(row.lease_until) <= now
      )
        throw new SyncAttemptInvalidError(
          "The sync attempt lease is no longer valid.",
        );
      if (success && now > 8_640_000_000_000_000 - DAY_MS)
        throw new RangeError("Sync schedule timestamp is out of range.");
      const nextDueAt = success ? now + DAY_MS : null;
      this.database
        .prepare(
          "UPDATE provider_sync_attempts SET state = ?, finished_at = ? WHERE attempt_id = ? AND lease_token = ? AND state = 'reserved'",
        )
        .run(success ? "succeeded" : "failed", now, attempt, token);
      if (success)
        this.database
          .prepare(
            "UPDATE provider_sync_schedules SET next_due_at = ?, last_success_at = ? WHERE household_id = ? AND connection_id = ?",
          )
          .run(now + DAY_MS, now, row.household_id!, row.connection_id!);
      if (success)
        this.database
          .prepare(
            "UPDATE provider_sync_runs SET state = 'succeeded' WHERE household_id = ? AND connection_id = ? AND run_id = (SELECT run_id FROM provider_sync_attempts WHERE attempt_id = ?)",
          )
          .run(row.household_id!, row.connection_id!, attempt);
      this.database.exec(nested ? "RELEASE provider_sync_finish" : "COMMIT");
      return { state: success ? "succeeded" : "failed", nextDueAt };
    } catch (error) {
      try {
        this.database.exec(
          nested ? "ROLLBACK TO provider_sync_finish" : "ROLLBACK",
        );
        if (nested) this.database.exec("RELEASE provider_sync_finish");
      } catch {
        /* preserve original failure */
      }
      throw error;
    }
  }
}
