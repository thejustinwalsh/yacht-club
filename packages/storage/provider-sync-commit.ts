import type { DatabaseSync } from "node:sqlite";
import type { SimpleFinAccounts } from "../server/simplefin.ts";
import {
  ProviderObservationsStore,
  type ProviderSnapshotReceipt,
} from "./provider-observations.ts";
import { ProviderSyncStore, SyncAttemptInvalidError } from "./provider-sync.ts";

export const PROVIDER_SYNC_PROGRESS_SQL = `
CREATE TABLE provider_sync_progress (
 household_id TEXT NOT NULL, connection_id TEXT NOT NULL, completed_through_sec INTEGER NOT NULL,
 PRIMARY KEY(household_id,connection_id),
 FOREIGN KEY(household_id,connection_id) REFERENCES provider_connections(household_id,connection_id) ON DELETE RESTRICT
);`;
export type CommitProviderSyncInput = Readonly<{
  householdId: string;
  connectionId: string;
  runId: string;
  attemptId: string;
  leaseToken: string;
  accounts: SimpleFinAccounts;
  nowMs: number;
}>;
export type CommitProviderSyncResult = Readonly<{
  state: "complete" | "partial";
  replayed: boolean;
  observation: ProviderSnapshotReceipt;
}>;

/** Owns the fence and all staged writes together. Caller may include audit in an outer transaction. */
export class ProviderSyncCommitStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }
  commit(input: CommitProviderSyncInput): CommitProviderSyncResult {
    const nested = this.database.isTransaction;
    this.database.exec(
      nested ? "SAVEPOINT provider_sync_commit" : "BEGIN IMMEDIATE",
    );
    try {
      const attempt = this.database
        .prepare(
          `SELECT a.state,r.window_start_sec,r.window_end_sec,s.snapshot_id
     FROM provider_sync_attempts a JOIN provider_sync_runs r ON r.household_id=a.household_id AND r.connection_id=a.connection_id AND r.run_id=a.run_id
     LEFT JOIN provider_observation_snapshots s ON s.household_id=a.household_id AND s.connection_id=a.connection_id AND s.snapshot_id=a.attempt_id
     WHERE a.attempt_id=? AND a.lease_token=? AND a.household_id=? AND a.connection_id=? AND a.run_id=?`,
        )
        .get(
          input.attemptId,
          input.leaseToken,
          input.householdId,
          input.connectionId,
          input.runId,
        ) as
        | {
            state: string;
            window_start_sec: number;
            window_end_sec: number;
            snapshot_id: string | null;
          }
        | undefined;
      if (!attempt)
        throw new SyncAttemptInvalidError(
          "The sync attempt does not belong to this request.",
        );
      const complete = input.accounts.errors.length === 0;
      const replayed = attempt.snapshot_id !== null;
      if (!replayed) {
        // Checks expiry, enabled connection, token and reserved state before accepting records.
        new ProviderSyncStore(this.database).finishAttempt(
          input.attemptId,
          input.leaseToken,
          input.nowMs,
          complete,
        );
      } else if ((complete ? "succeeded" : "failed") !== attempt.state) {
        throw new SyncAttemptInvalidError(
          "The sync receipt has a different outcome.",
        );
      }
      const observation = new ProviderObservationsStore(
        this.database,
      ).saveSnapshot({
        householdId: input.householdId,
        localConnectionId: input.connectionId,
        snapshotId: input.attemptId,
        observedAt: new Date(input.nowMs).toISOString(),
        accounts: input.accounts,
      });
      if (complete && !replayed) {
        // Backfills or disjoint windows cannot jump the contiguous completeness cursor.
        this.database
          .prepare(
            `INSERT INTO provider_sync_progress VALUES(?,?,?)
      ON CONFLICT(household_id,connection_id) DO UPDATE SET completed_through_sec=max(completed_through_sec,excluded.completed_through_sec)
      WHERE ? <= provider_sync_progress.completed_through_sec`,
          )
          .run(
            input.householdId,
            input.connectionId,
            attempt.window_end_sec,
            attempt.window_start_sec,
          );
      }
      this.database.exec(nested ? "RELEASE provider_sync_commit" : "COMMIT");
      return {
        state: complete ? "complete" : "partial",
        replayed,
        observation,
      };
    } catch (error) {
      this.database.exec(
        nested ? "ROLLBACK TO provider_sync_commit" : "ROLLBACK",
      );
      if (nested) this.database.exec("RELEASE provider_sync_commit");
      throw error;
    }
  }
}
