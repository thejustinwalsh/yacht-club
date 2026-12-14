import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const DURABLE_DISPATCH_SQL = `
CREATE TABLE durable_dispatch_jobs (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, household_id TEXT NOT NULL, connection_id TEXT NOT NULL,
 occurrence TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0 CHECK(generation BETWEEN 0 AND 3),
 state TEXT NOT NULL CHECK(state IN ('pending','dispatched','succeeded','failed','canceled')),
 available_at INTEGER NOT NULL, engine_run_id TEXT, created_at INTEGER NOT NULL,
 UNIQUE(kind,household_id,connection_id,occurrence),
 FOREIGN KEY(household_id,connection_id) REFERENCES provider_connections(household_id,connection_id) ON DELETE RESTRICT
);
CREATE INDEX durable_dispatch_pending ON durable_dispatch_jobs(state,available_at);
CREATE TABLE IF NOT EXISTS durable_runtime_state (
 key TEXT PRIMARY KEY, blocked_until_ms INTEGER NOT NULL
);`;
const DAY = 86400000;
export type DispatchJob = Readonly<{
  id: string;
  kind: string;
  householdId: string;
  connectionId: string;
  generation: number;
  state: string;
  availableAt: number;
  engineRunId: string | null;
}>;
function time(value: number) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 8_640_000_000_000_000 - DAY
  )
    throw new TypeError("Invalid dispatcher time.");
  return value;
}
function job(row: Record<string, unknown>): DispatchJob {
  return {
    id: String(row.id),
    kind: String(row.kind),
    householdId: String(row.household_id),
    connectionId: String(row.connection_id),
    generation: Number(row.generation),
    state: String(row.state),
    availableAt: Number(row.available_at),
    engineRunId: row.engine_run_id === null ? null : String(row.engine_run_id),
  };
}
/** Deterministic minute spreads daily work without drifting with network duration. */
function nextDaily(householdId: string, connectionId: string, now: number) {
  const offset =
    (createHash("sha256")
      .update(JSON.stringify([householdId, connectionId]))
      .digest()
      .readUInt32BE(0) %
      1440) *
    60000;
  return (Math.floor(now / DAY) + 1) * DAY + offset;
}
export class DurableDispatchStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }
  private transaction<T>(fn: () => T): T {
    if (this.database.isTransaction)
      throw new Error(
        "Dispatch operations require their own short transaction.",
      );
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
  blockedUntil(): number {
    return Number(
      this.database
        .prepare(
          "SELECT max(blocked_until_ms) AS value FROM durable_runtime_state",
        )
        .get()!.value ?? 0,
    );
  }
  /** Creates at most one occurrence per connection; missed dates are coalesced. */
  prepareDueSyncs(nowMs: number): number {
    const now = time(nowMs);
    return this.transaction(() => {
      if (this.blockedUntil() > now) return 0;
      this.database
        .exec(`UPDATE durable_dispatch_jobs SET state='canceled' WHERE state IN ('pending','dispatched') AND NOT EXISTS
    (SELECT 1 FROM provider_connections c WHERE c.household_id=durable_dispatch_jobs.household_id AND c.connection_id=durable_dispatch_jobs.connection_id AND c.state='connected')`);
      const due = this.database
        .prepare(
          `SELECT c.household_id,c.connection_id FROM provider_connections c LEFT JOIN provider_sync_schedules s ON s.household_id=c.household_id AND s.connection_id=c.connection_id
    WHERE c.state='connected' AND (s.next_due_at IS NULL OR s.next_due_at<=?) AND NOT EXISTS
    (SELECT 1 FROM durable_dispatch_jobs j WHERE j.household_id=c.household_id AND j.connection_id=c.connection_id AND j.kind='simplefin-sync' AND j.state IN ('pending','dispatched')) LIMIT 100`,
        )
        .all(now);
      let created = 0;
      for (const row of due) {
        const h = String(row.household_id),
          c = String(row.connection_id);
        const result = this.database
          .prepare(
            `INSERT OR IGNORE INTO durable_dispatch_jobs (id,kind,household_id,connection_id,occurrence,state,available_at,created_at) VALUES (?,'simplefin-sync',?,?,?,'pending',?,?)`,
          )
          .run(randomUUID(), h, c, `daily:${Math.floor(now / DAY)}`, now, now);
        created += Number(result.changes);
      }
      return created;
    });
  }
  pending(nowMs: number): readonly DispatchJob[] {
    const now = time(nowMs);
    if (this.blockedUntil() > now) return [];
    return this.database
      .prepare(
        `SELECT j.* FROM durable_dispatch_jobs j JOIN provider_connections c ON c.household_id=j.household_id AND c.connection_id=j.connection_id WHERE j.state='pending' AND j.available_at<=? AND c.state='connected' ORDER BY j.available_at,j.id LIMIT 100`,
      )
      .all(now)
      .map(job);
  }
  dispatched(): readonly DispatchJob[] {
    return this.database
      .prepare(
        "SELECT * FROM durable_dispatch_jobs WHERE state='dispatched' ORDER BY created_at LIMIT 100",
      )
      .all()
      .map(job);
  }
  recordDispatch(jobId: string, generation: number, engineRunId: string): void {
    if (!engineRunId || engineRunId.length > 256)
      throw new TypeError("Invalid engine run identity.");
    this.database
      .prepare(
        "UPDATE durable_dispatch_jobs SET state='dispatched',engine_run_id=? WHERE id=? AND generation=? AND state='pending'",
      )
      .run(engineRunId, jobId, generation);
  }
  /** Terminal engine result, reconciled against the permanent business receipt. */
  reconcile(jobId: string, generation: number, nowMs: number): void {
    const now = time(nowMs);
    this.transaction(() => {
      const row = this.database
        .prepare(
          "SELECT * FROM durable_dispatch_jobs WHERE id=? AND generation=? AND state IN ('pending','dispatched')",
        )
        .get(jobId, generation);
      if (!row) return;
      const current = job(row);
      const complete = this.database
        .prepare(
          "SELECT 1 FROM provider_sync_runs WHERE household_id=? AND connection_id=? AND run_id=? AND state='succeeded'",
        )
        .get(current.householdId, current.connectionId, current.id);
      if (current.state === "pending" && !complete) return;
      const connection = this.database
        .prepare(
          "SELECT state FROM provider_connections WHERE household_id=? AND connection_id=?",
        )
        .get(current.householdId, current.connectionId);
      const terminal =
        !!complete || generation >= 3 || connection?.state !== "connected";
      if (terminal) {
        this.database
          .prepare("UPDATE durable_dispatch_jobs SET state=? WHERE id=?")
          .run(
            complete
              ? "succeeded"
              : connection?.state !== "connected"
                ? "canceled"
                : "failed",
            jobId,
          );
        if (connection?.state === "connected")
          this.database
            .prepare(
              `INSERT INTO provider_sync_schedules(household_id,connection_id,next_due_at) VALUES(?,?,?) ON CONFLICT(household_id,connection_id) DO UPDATE SET next_due_at=excluded.next_due_at`,
            )
            .run(
              current.householdId,
              current.connectionId,
              nextDaily(current.householdId, current.connectionId, now),
            );
      } else {
        const delay = [3600000, 6 * 3600000, 12 * 3600000][generation]!;
        this.database
          .prepare(
            "UPDATE durable_dispatch_jobs SET state='pending',generation=generation+1,engine_run_id=NULL,available_at=? WHERE id=?",
          )
          .run(now + delay, jobId);
      }
    });
  }
}
