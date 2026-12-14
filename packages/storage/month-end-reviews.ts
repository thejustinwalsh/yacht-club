import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  createMonthEndSurplusProposal,
  type MonthEndReviewResult,
  type MonthEndSurplusProposalInput,
} from "../domain/src/month-end-review.ts";

export const MONTH_END_REVIEW_MIGRATION_SQL = `
CREATE TABLE month_end_reviews (
  household_id TEXT NOT NULL,
  month TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  request_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  expected_revision INTEGER NOT NULL CHECK (expected_revision >= 0),
  created_at TEXT NOT NULL,
  input_json TEXT NOT NULL,
  result_json TEXT NOT NULL,
  PRIMARY KEY (household_id, month, revision),
  UNIQUE (household_id, request_id),
  FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
);
CREATE INDEX month_end_reviews_latest ON month_end_reviews(household_id, month, revision DESC);
CREATE TRIGGER month_end_reviews_immutable_update BEFORE UPDATE ON month_end_reviews
  BEGIN SELECT RAISE(ABORT, 'month-end reviews are immutable'); END;
CREATE TRIGGER month_end_reviews_immutable_delete BEFORE DELETE ON month_end_reviews
  BEGIN SELECT RAISE(ABORT, 'month-end reviews are immutable'); END;`;

export const MONTH_END_REVIEW_INTENT_MIGRATION_SQL = `
ALTER TABLE month_end_reviews ADD COLUMN service_intent_json TEXT;
`;

export type MonthEndReviewActor = Readonly<{
  issuer: string;
  subject: string;
  role: "owner";
  agentId?: string;
  grantId?: string;
}>;
export type SaveMonthEndReviewInput = Readonly<{
  householdId: string;
  requestId: string;
  expectedRevision: number;
  actor: MonthEndReviewActor;
  review: MonthEndSurplusProposalInput;
  createdAt?: string;
  /** Canonical bounded service request used to validate retries against original intent. */
  intentJson?: string;
}>;
export type MonthEndReviewRecord = Readonly<{
  householdId: string;
  month: string;
  revision: number;
  requestId: string;
  createdAt: string;
  input: MonthEndSurplusProposalInput;
  result: MonthEndReviewResult;
}>;

export class MonthEndReviewAuthorizationError extends Error {
  override name = "MonthEndReviewAuthorizationError";
}
export class MonthEndReviewRevisionConflictError extends Error {
  override name = "MonthEndReviewRevisionConflictError";
}
export class MonthEndReviewRequestConflictError extends Error {
  override name = "MonthEndReviewRequestConflictError";
}

export class MonthEndReviewStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  save(
    input: SaveMonthEndReviewInput,
  ): Readonly<{ record: MonthEndReviewRecord; replayed: boolean }> {
    if (!input.actor || input.actor.role !== "owner" || !input.actor.issuer || !input.actor.subject)
      throw new MonthEndReviewAuthorizationError("Owner access is required.");
    if (!input.householdId || input.householdId.length > 128)
      throw new Error("Household identifier is invalid.");
    if (!input.requestId || input.requestId.length > 128)
      throw new Error("Request identifier is invalid.");
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
      throw new Error("Expected revision is invalid.");

    if (
      input.intentJson !== undefined &&
      (typeof input.intentJson !== "string" || input.intentJson.length > 131072)
    )
      throw new TypeError("Review intent is invalid.");
    const month = input.review.evidence.month;
    const hash = createHash("sha256")
      .update(
        JSON.stringify({
          householdId: input.householdId,
          requestId: input.requestId,
          review: input.review,
          actor: input.actor,
          expectedRevision: input.expectedRevision,
          ...(input.intentJson === undefined ? {} : { intentJson: input.intentJson }),
        }),
      )
      .digest("hex");
    const nested = this.database.isTransaction;
    this.database.exec(nested ? "SAVEPOINT month_end_review_save" : "BEGIN IMMEDIATE");
    try {
      const prior = this.database
        .prepare("SELECT * FROM month_end_reviews WHERE household_id = ? AND request_id = ?")
        .get(input.householdId, input.requestId) as Record<string, unknown> | undefined;
      if (prior) {
        if (prior.payload_hash !== hash)
          throw new MonthEndReviewRequestConflictError(
            "Request id already contains different actor, revision, or review data.",
          );
        this.database.exec(nested ? "RELEASE month_end_review_save" : "COMMIT");
        return { record: decodeRecord(prior), replayed: true };
      }
      // Calculate only for a new receipt so retries return the exact original result.
      const result = createMonthEndSurplusProposal(input.review);
      const current = this.database
        .prepare(
          "SELECT revision FROM month_end_reviews WHERE household_id = ? AND month = ? ORDER BY revision DESC LIMIT 1",
        )
        .get(input.householdId, month) as { revision: number } | undefined;
      const currentRevision = current?.revision ?? 0;
      if (input.expectedRevision !== currentRevision)
        throw new MonthEndReviewRevisionConflictError("Month-end review revision is stale.");
      const record: MonthEndReviewRecord = {
        householdId: input.householdId,
        month,
        revision: currentRevision + 1,
        requestId: input.requestId,
        createdAt: input.createdAt ?? new Date().toISOString(),
        input: input.review,
        result,
      };
      this.database
        .prepare(`INSERT INTO month_end_reviews
        (household_id,month,revision,request_id,payload_hash,actor_issuer,actor_subject,expected_revision,created_at,input_json,result_json,service_intent_json)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(
          record.householdId,
          record.month,
          record.revision,
          record.requestId,
          hash,
          input.actor.issuer,
          input.actor.subject,
          input.expectedRevision,
          record.createdAt,
          JSON.stringify(record.input),
          JSON.stringify(record.result),
          input.intentJson ?? null,
        );
      this.database.exec(nested ? "RELEASE month_end_review_save" : "COMMIT");
      return { record, replayed: false };
    } catch (error) {
      try {
        this.database.exec(
          nested ? "ROLLBACK TO month_end_review_save; RELEASE month_end_review_save" : "ROLLBACK",
        );
      } catch {
        /* preserve original error */
      }
      throw error;
    }
  }

  receipt(householdId: string, requestId: string) {
    const row = this.database
      .prepare("SELECT * FROM month_end_reviews WHERE household_id = ? AND request_id = ?")
      .get(householdId, requestId);
    if (!row) return null;
    if (
      typeof row.actor_issuer !== "string" ||
      typeof row.actor_subject !== "string" ||
      typeof row.expected_revision !== "number" ||
      (row.service_intent_json !== null && typeof row.service_intent_json !== "string")
    )
      throw new Error("Invalid month-end receipt.");
    return {
      record: decodeRecord(row),
      actor: { issuer: row.actor_issuer, subject: row.actor_subject },
      expectedRevision: row.expected_revision,
      intentJson: row.service_intent_json,
    };
  }

  /** Latest saved closed month, scoped to the caller's household-local current month. */
  latestBefore(householdId: string, currentMonth: string): MonthEndReviewRecord | null {
    if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(currentMonth) || currentMonth.startsWith("0000"))
      throw new TypeError("Current month is invalid.");
    const row = this.database
      .prepare(
        "SELECT * FROM month_end_reviews WHERE household_id = ? AND month < ? ORDER BY month DESC, revision DESC LIMIT 1",
      )
      .get(householdId, currentMonth);
    return row ? decodeRecord(row) : null;
  }

  latest(householdId: string, month: string): MonthEndReviewRecord | null {
    const row = this.database
      .prepare(
        "SELECT * FROM month_end_reviews WHERE household_id = ? AND month = ? ORDER BY revision DESC LIMIT 1",
      )
      .get(householdId, month) as Record<string, unknown> | undefined;
    return row ? decodeRecord(row) : null;
  }

  atRevision(householdId: string, month: string, revision: number): MonthEndReviewRecord | null {
    if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("Revision is invalid.");
    const row = this.database
      .prepare(
        "SELECT * FROM month_end_reviews WHERE household_id = ? AND month = ? AND revision = ?",
      )
      .get(householdId, month, revision) as Record<string, unknown> | undefined;
    return row ? decodeRecord(row) : null;
  }
}

function decodeRecord(row: Record<string, unknown>): MonthEndReviewRecord {
  return {
    householdId: row.household_id as string,
    month: row.month as string,
    revision: row.revision as number,
    requestId: row.request_id as string,
    createdAt: row.created_at as string,
    input: JSON.parse(row.input_json as string) as MonthEndSurplusProposalInput,
    result: JSON.parse(row.result_json as string) as MonthEndReviewResult,
  };
}
