import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { PreparedReserveReviewDraft } from "../domain/src/prepared-reserve-review.ts";
import {
  PreparedReserveReviewStore,
  type PreparedReserveStageInput,
  type PreparedReserveStageResult,
} from "./prepared-reserve-reviews.ts";
import {
  InvalidGoalPolicyError,
  validateGoalPolicySnapshot,
  type GoalPolicySnapshotDto,
} from "../domain/src/goal-policy.ts";

export const GOAL_POLICY_MIGRATION_SQL = `
CREATE TABLE goal_policy_snapshots (
  household_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  as_of_on TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (household_id, revision),
  UNIQUE (household_id, request_id),
  FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
);
CREATE TRIGGER goal_policy_snapshots_immutable_update
  BEFORE UPDATE ON goal_policy_snapshots
  BEGIN SELECT RAISE(ABORT, 'goal policy snapshots are immutable'); END;
CREATE TRIGGER goal_policy_snapshots_immutable_delete
  BEFORE DELETE ON goal_policy_snapshots
  BEGIN SELECT RAISE(ABORT, 'goal policy snapshots are immutable'); END;`;

export type GoalPolicyActor = Readonly<{
  issuer: string;
  subject: string;
  role: "owner";
  agentId?: string;
  grantId?: string;
}>;
export type SaveGoalPolicySnapshotInput = Readonly<{
  householdId: string;
  asOfOn: string;
  goals: GoalPolicySnapshotDto["goals"];
  reserves: GoalPolicySnapshotDto["reserves"];
  coverageInputs: GoalPolicySnapshotDto["coverageInputs"];
  expectedRevision: number;
  requestId: string;
  preparedReserveId?: string;
  actor: GoalPolicyActor;
  createdAt?: string;
}>;
export type SaveGoalPolicySnapshotResult = Readonly<{
  snapshot: GoalPolicySnapshotDto;
  replayed: boolean;
}>;

export class GoalPolicyRequestConflictError extends Error {
  override name = "GoalPolicyRequestConflictError";
}
export class GoalPolicyRevisionConflictError extends Error {
  override name = "GoalPolicyRevisionConflictError";
}
export class GoalPolicyAuthorizationError extends Error {
  override name = "GoalPolicyAuthorizationError";
}

export class GoalPolicyPreparedReserveError extends Error {
  override name = "GoalPolicyPreparedReserveError";
}

export class GoalPolicyStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  saveSnapshot(input: SaveGoalPolicySnapshotInput): SaveGoalPolicySnapshotResult {
    // The authorized service must verify this actor's membership before calling
    // storage. The role field is a trusted boundary assertion, not authentication.
    if (
      !input.actor ||
      input.actor.role !== "owner" ||
      input.actor.issuer.length === 0 ||
      input.actor.subject.length === 0
    )
      throw new GoalPolicyAuthorizationError("Owner access is required.");
    if (input.requestId.length === 0 || input.requestId.length > 128)
      throw new InvalidGoalPolicyError("Request identifier is invalid.");
    const snapshot: GoalPolicySnapshotDto = {
      householdId: input.householdId,
      revision: 1,
      asOfOn: input.asOfOn as GoalPolicySnapshotDto["asOfOn"],
      goals: input.goals,
      reserves: input.reserves,
      coverageInputs: input.coverageInputs,
    };
    validateGoalPolicySnapshot(snapshot);
    if (input.preparedReserveId !== undefined && !validToken(input.preparedReserveId))
      throw new InvalidGoalPolicyError("Prepared reserve identifier is invalid.");
    const payload = JSON.stringify({
      asOfOn: snapshot.asOfOn,
      goals: snapshot.goals,
      reserves: snapshot.reserves,
      coverageInputs: snapshot.coverageInputs,
    });
    const hash = createHash("sha256")
      .update(
        JSON.stringify({
          payload,
          actor: input.actor,
          expectedRevision: input.expectedRevision,
          ...(input.preparedReserveId === undefined
            ? {}
            : { preparedReserveId: input.preparedReserveId }),
        }),
      )
      .digest("hex");
    const nested = this.database.isTransaction;
    this.database.exec(nested ? "SAVEPOINT goal_policy_save" : "BEGIN IMMEDIATE");
    try {
      const existing = this.database
        .prepare(
          "SELECT revision, payload_hash FROM goal_policy_snapshots WHERE household_id = ? AND request_id = ?",
        )
        .get(input.householdId, input.requestId) as
        | { revision: number; payload_hash: string }
        | undefined;
      if (existing) {
        if (existing.payload_hash !== hash)
          throw new GoalPolicyRequestConflictError(
            "Request id already contains different actor, revision, or goal policy data.",
          );
        this.database.exec(nested ? "RELEASE goal_policy_save" : "COMMIT");
        return { snapshot: { ...snapshot, revision: existing.revision }, replayed: true };
      }
      const prepared =
        input.preparedReserveId === undefined
          ? null
          : new PreparedReserveReviewStore(this.database).getPending(input.householdId);
      if (input.preparedReserveId !== undefined && prepared?.id !== input.preparedReserveId)
        throw new GoalPolicyPreparedReserveError(
          "The prepared reserve review is no longer pending.",
        );
      if (prepared && input.preparedReserveId)
        assertPreparedReservePreserved(snapshot, prepared.draft);
      const current = this.database
        .prepare(
          "SELECT revision FROM goal_policy_snapshots WHERE household_id = ? ORDER BY revision DESC LIMIT 1",
        )
        .get(input.householdId) as { revision: number } | undefined;
      const currentRevision = current?.revision ?? 0;
      if (input.expectedRevision !== currentRevision)
        throw new GoalPolicyRevisionConflictError("Goal policy revision is stale.");
      const committed = { ...snapshot, revision: currentRevision + 1 };
      const now = input.createdAt ?? new Date().toISOString();
      this.database
        .prepare(
          "INSERT INTO goal_policy_snapshots (household_id, revision, as_of_on, payload_json, payload_hash, actor_issuer, actor_subject, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          input.householdId,
          committed.revision,
          committed.asOfOn,
          payload,
          hash,
          input.actor.issuer,
          input.actor.subject,
          input.requestId,
          now,
        );
      if (input.preparedReserveId !== undefined) {
        new PreparedReserveReviewStore(this.database).consume({
          householdId: input.householdId,
          preparedReserveId: input.preparedReserveId,
          requestId: input.requestId,
        });
      }
      this.database.exec(nested ? "RELEASE goal_policy_save" : "COMMIT");
      return { snapshot: committed, replayed: false };
    } catch (error) {
      try {
        this.database.exec(
          nested ? "ROLLBACK TO goal_policy_save; RELEASE goal_policy_save" : "ROLLBACK",
        );
      } catch {
        /* preserve original error */
      }
      throw error;
    }
  }

  latestSnapshot(householdId: string): GoalPolicySnapshotDto | null {
    const row = this.database
      .prepare(
        "SELECT revision, as_of_on, payload_json FROM goal_policy_snapshots WHERE household_id = ? ORDER BY revision DESC LIMIT 1",
      )
      .get(householdId) as { revision: number; as_of_on: string; payload_json: string } | undefined;
    if (!row) return null;
    const payload = JSON.parse(row.payload_json) as Omit<
      GoalPolicySnapshotDto,
      "householdId" | "revision"
    >;
    const snapshot = { householdId, revision: row.revision, ...payload } as GoalPolicySnapshotDto;
    validateGoalPolicySnapshot(snapshot);
    return snapshot;
  }

  pendingReserveReview(householdId: string) {
    return new PreparedReserveReviewStore(this.database).getPending(householdId);
  }

  stageReserve(input: PreparedReserveStageInput): PreparedReserveStageResult {
    return new PreparedReserveReviewStore(this.database).stage(input);
  }
}

function assertPreparedReservePreserved(
  snapshot: GoalPolicySnapshotDto,
  draft: PreparedReserveReviewDraft,
): void {
  const reserve = snapshot.reserves.find((item) => item.id === draft.id);
  if (!reserve || !reserve.targetBasis || reserve.targetBasis.kind !== "essential-expenses")
    throw new GoalPolicyPreparedReserveError(
      "Saved policy must include the prepared reserve basis.",
    );
  if (draft.months !== null && reserve.targetBasis.months !== draft.months)
    throw new GoalPolicyPreparedReserveError("The prepared reserve months must be preserved.");
  if (reserve.targetBasis.source !== draft.source)
    throw new GoalPolicyPreparedReserveError("The prepared reserve source must be preserved.");
}

function validToken(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
}
