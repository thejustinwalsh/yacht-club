import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  parsePreparedReserveReviewDraft,
  type PreparedReserveReviewDraft,
} from "../domain/src/prepared-reserve-review.ts";

export const PREPARED_RESERVE_REVIEWS_MIGRATION_SQL = `
CREATE TABLE prepared_reserve_reviews (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  id TEXT NOT NULL,
  draft_json TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'consumed', 'discarded', 'superseded')),
  created_at TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  consumed_request_id TEXT,
  PRIMARY KEY (household_id, id),
  CHECK ((status = 'pending' AND draft_json IS NOT NULL) OR (status <> 'pending' AND draft_json IS NULL))
);
CREATE UNIQUE INDEX prepared_reserve_reviews_one_pending
  ON prepared_reserve_reviews(household_id) WHERE status = 'pending';
CREATE TABLE prepared_reserve_review_requests (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  resulting_stage_id TEXT,
  action TEXT NOT NULL CHECK (action IN ('stage', 'discard')),
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (household_id, request_id)
);
CREATE TRIGGER prepared_reserve_review_requests_immutable_update
  BEFORE UPDATE ON prepared_reserve_review_requests
  BEGIN SELECT RAISE(ABORT, 'prepared reserve request receipts are immutable'); END;
CREATE TRIGGER prepared_reserve_review_requests_immutable_delete
  BEFORE DELETE ON prepared_reserve_review_requests
  BEGIN SELECT RAISE(ABORT, 'prepared reserve request receipts are immutable'); END;
CREATE TRIGGER prepared_reserve_reviews_immutable_delete
  BEFORE DELETE ON prepared_reserve_reviews
  BEGIN SELECT RAISE(ABORT, 'prepared reserve review history is immutable'); END;
CREATE TRIGGER prepared_reserve_reviews_terminal_update_only
  BEFORE UPDATE ON prepared_reserve_reviews
  WHEN OLD.status <> 'pending' OR NEW.status = 'pending' OR NEW.draft_json IS NOT NULL OR
    NEW.household_id <> OLD.household_id OR NEW.id <> OLD.id OR
    NEW.created_at <> OLD.created_at OR NEW.created_by_issuer <> OLD.created_by_issuer OR
    NEW.created_by_subject <> OLD.created_by_subject
  BEGIN SELECT RAISE(ABORT, 'prepared reserve review history is immutable'); END;`;

export type PreparedReserveReviewActor = Readonly<{ issuer: string; subject: string }>;
export type PreparedReserveStageInput = Readonly<{
  householdId: string;
  expectedStageId: string | null;
  draft: PreparedReserveReviewDraft | null;
  requestId: string;
  actor: PreparedReserveReviewActor;
  createdAt?: string;
}>;
export type PreparedReserveStageResult = Readonly<{
  pending: Readonly<{ id: string; draft: PreparedReserveReviewDraft }> | null;
  replayed: boolean;
}>;

export class PreparedReserveReviewConflictError extends Error {
  override name = "PreparedReserveReviewConflictError";
}

type StageRow = Readonly<{ id: string; draft_json: string | null; status: string }>;
const validId = (value: string) => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);

/** Persisted, bounded working copy for an incomplete reserve review. */
export class PreparedReserveReviewStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  getPending(
    householdId: string,
  ): Readonly<{ id: string; draft: PreparedReserveReviewDraft }> | null {
    const row = this.database
      .prepare(
        "SELECT id, draft_json, status FROM prepared_reserve_reviews WHERE household_id = ? AND status = 'pending'",
      )
      .get(householdId) as StageRow | undefined;
    return row ? this.parsePending(row) : null;
  }

  stage(input: PreparedReserveStageInput): PreparedReserveStageResult {
    if (
      !validId(input.householdId) ||
      !validId(input.requestId) ||
      !input.actor ||
      !input.actor.issuer ||
      !input.actor.subject ||
      input.actor.issuer.length > 256 ||
      input.actor.subject.length > 256 ||
      (input.expectedStageId !== null && !validId(input.expectedStageId))
    )
      throw new TypeError("Prepared reserve request is invalid.");
    const normalized = input.draft === null ? null : parsePreparedReserveReviewDraft(input.draft);
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          householdId: input.householdId,
          expectedStageId: input.expectedStageId,
          draft: normalized,
          actor: input.actor,
        }),
      )
      .digest("hex");
    const nested = this.database.isTransaction;
    this.database.exec(nested ? "SAVEPOINT prepared_reserve_stage" : "BEGIN IMMEDIATE");
    try {
      const prior = this.database
        .prepare(
          "SELECT fingerprint FROM prepared_reserve_review_requests WHERE household_id = ? AND request_id = ?",
        )
        .get(input.householdId, input.requestId) as { fingerprint: string } | undefined;
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new PreparedReserveReviewConflictError(
            "Request id was already used for another reserve review.",
          );
        const replayedPending = this.getPending(input.householdId);
        this.database.exec(nested ? "RELEASE prepared_reserve_stage" : "COMMIT");
        return { pending: replayedPending, replayed: true };
      }
      const current = this.getPending(input.householdId);
      if ((current?.id ?? null) !== input.expectedStageId)
        throw new PreparedReserveReviewConflictError(
          "The prepared reserve review changed. Reload it before continuing.",
        );
      const now = input.createdAt ?? new Date().toISOString();
      if (current)
        this.finish(
          input.householdId,
          current.id,
          normalized === null ? "discarded" : "superseded",
        );
      const stageId = normalized ? randomUUID() : null;
      if (normalized) {
        const draftJson = JSON.stringify(normalized);
        if (Buffer.byteLength(draftJson, "utf8") > 64_000)
          throw new TypeError("Prepared reserve review is too large.");
        this.database
          .prepare(
            `INSERT INTO prepared_reserve_reviews
            (household_id, id, draft_json, status, created_at, created_by_issuer, created_by_subject)
           VALUES (?, ?, ?, 'pending', ?, ?, ?)`,
          )
          .run(input.householdId, stageId, draftJson, now, input.actor.issuer, input.actor.subject);
      }
      this.database
        .prepare(
          `INSERT INTO prepared_reserve_review_requests
          (household_id, request_id, fingerprint, resulting_stage_id, action, actor_issuer, actor_subject, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.householdId,
          input.requestId,
          fingerprint,
          stageId,
          normalized ? "stage" : "discard",
          input.actor.issuer,
          input.actor.subject,
          now,
        );
      this.database.exec(nested ? "RELEASE prepared_reserve_stage" : "COMMIT");
      return {
        pending: normalized && stageId ? { id: stageId, draft: normalized } : null,
        replayed: false,
      };
    } catch (error) {
      try {
        this.database.exec(
          nested
            ? "ROLLBACK TO prepared_reserve_stage; RELEASE prepared_reserve_stage"
            : "ROLLBACK",
        );
      } catch {
        /* preserve original */
      }
      throw error;
    }
  }

  /** Consume only the exact pending stage, inside the goal snapshot transaction. */
  consume(
    input: Readonly<{ householdId: string; preparedReserveId: string; requestId: string }>,
  ): void {
    const row = this.database
      .prepare(
        "SELECT id FROM prepared_reserve_reviews WHERE household_id = ? AND id = ? AND status = 'pending'",
      )
      .get(input.householdId, input.preparedReserveId) as { id: string } | undefined;
    if (!row)
      throw new PreparedReserveReviewConflictError(
        "The prepared reserve review is no longer pending.",
      );
    this.finish(input.householdId, row.id, "consumed", input.requestId);
  }

  private finish(
    householdId: string,
    id: string,
    status: "consumed" | "discarded" | "superseded",
    requestId?: string,
  ) {
    this.database
      .prepare(
        "UPDATE prepared_reserve_reviews SET status = ?, draft_json = NULL, consumed_request_id = ? WHERE household_id = ? AND id = ? AND status = 'pending'",
      )
      .run(status, requestId ?? null, householdId, id);
  }

  private parsePending(row: StageRow): Readonly<{ id: string; draft: PreparedReserveReviewDraft }> {
    if (row.status !== "pending" || row.draft_json === null)
      throw new Error("Persisted reserve review is malformed.");
    const draft = parsePreparedReserveReviewDraft(JSON.parse(row.draft_json));
    return { id: row.id, draft };
  }
}
