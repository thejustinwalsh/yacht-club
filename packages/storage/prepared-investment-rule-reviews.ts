import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  parsePreparedInvestmentRuleCandidates,
  type PreparedInvestmentRuleCandidate,
} from "../domain/src/prepared-investment-rule-candidates.ts";

export const PREPARED_INVESTMENT_RULE_REVIEWS_MIGRATION_SQL = `
CREATE TABLE prepared_investment_rule_reviews (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  id TEXT NOT NULL,
  candidates_json TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'discarded', 'superseded')),
  created_at TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  PRIMARY KEY (household_id, id),
  CHECK ((status = 'pending' AND candidates_json IS NOT NULL) OR (status <> 'pending' AND candidates_json IS NULL))
);
CREATE UNIQUE INDEX prepared_investment_rule_reviews_one_pending
  ON prepared_investment_rule_reviews(household_id) WHERE status = 'pending';
CREATE TABLE prepared_investment_rule_review_requests (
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
CREATE TRIGGER prepared_investment_rule_review_requests_immutable_update
  BEFORE UPDATE ON prepared_investment_rule_review_requests
  BEGIN SELECT RAISE(ABORT, 'prepared investment rule request receipts are immutable'); END;
CREATE TRIGGER prepared_investment_rule_review_requests_immutable_delete
  BEFORE DELETE ON prepared_investment_rule_review_requests
  BEGIN SELECT RAISE(ABORT, 'prepared investment rule request receipts are immutable'); END;
CREATE TRIGGER prepared_investment_rule_reviews_immutable_delete
  BEFORE DELETE ON prepared_investment_rule_reviews
  BEGIN SELECT RAISE(ABORT, 'prepared investment rule review history is immutable'); END;
CREATE TRIGGER prepared_investment_rule_reviews_terminal_update_only
  BEFORE UPDATE ON prepared_investment_rule_reviews
  WHEN OLD.status <> 'pending' OR NEW.status = 'pending' OR NEW.candidates_json IS NOT NULL OR
    NEW.household_id <> OLD.household_id OR NEW.id <> OLD.id OR
    NEW.created_at <> OLD.created_at OR NEW.created_by_issuer <> OLD.created_by_issuer OR
    NEW.created_by_subject <> OLD.created_by_subject
  BEGIN SELECT RAISE(ABORT, 'prepared investment rule review history is immutable'); END;`;

export type PreparedInvestmentRuleReviewActor = Readonly<{ issuer: string; subject: string }>;
export type PreparedInvestmentRuleReview = Readonly<{
  id: string;
  candidates: readonly PreparedInvestmentRuleCandidate[];
}>;
export type PreparedInvestmentRuleReviewInput = Readonly<{
  householdId: string;
  expectedStageId: string | null;
  candidates: readonly PreparedInvestmentRuleCandidate[] | null;
  requestId: string;
  actor: PreparedInvestmentRuleReviewActor;
  createdAt?: string;
}>;
export type PreparedInvestmentRuleReviewResult = Readonly<{
  pending: PreparedInvestmentRuleReview | null;
  replayed: boolean;
}>;

export class PreparedInvestmentRuleReviewConflictError extends Error {
  override name = "PreparedInvestmentRuleReviewConflictError";
}
export class PreparedInvestmentRuleReviewForbiddenError extends Error {
  override name = "PreparedInvestmentRuleReviewForbiddenError";
}

type StageRow = Readonly<{ id: string; candidates_json: string | null; status: string }>;
const validId = (value: string) => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);

/** Persisted owner-reviewed intent only. This store never activates sell rules. */
export class PreparedInvestmentRuleReviewStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  getPending(householdId: string): PreparedInvestmentRuleReview | null {
    const row = this.database
      .prepare(
        "SELECT id, candidates_json, status FROM prepared_investment_rule_reviews WHERE household_id = ? AND status = 'pending'",
      )
      .get(householdId) as StageRow | undefined;
    return row ? this.parsePending(row) : null;
  }

  stage(input: PreparedInvestmentRuleReviewInput): PreparedInvestmentRuleReviewResult {
    if (
      !validId(input.householdId) ||
      !validId(input.requestId) ||
      !input.actor?.issuer ||
      !input.actor.subject ||
      input.actor.issuer.length > 256 ||
      input.actor.subject.length > 256 ||
      (input.expectedStageId !== null && !validId(input.expectedStageId))
    )
      throw new TypeError("Prepared investment rule review request is invalid.");
    const normalized =
      input.candidates === null ? null : parsePreparedInvestmentRuleCandidates(input.candidates);
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          householdId: input.householdId,
          expectedStageId: input.expectedStageId,
          candidates: normalized,
          actor: input.actor,
        }),
      )
      .digest("hex");
    const nested = this.database.isTransaction;
    this.database.exec(
      nested ? "SAVEPOINT prepared_investment_rule_review_stage" : "BEGIN IMMEDIATE",
    );
    try {
      const prior = this.database
        .prepare(
          "SELECT fingerprint FROM prepared_investment_rule_review_requests WHERE household_id = ? AND request_id = ?",
        )
        .get(input.householdId, input.requestId) as { fingerprint: string } | undefined;
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new PreparedInvestmentRuleReviewConflictError(
            "Request id was already used for another investment rule review.",
          );
        const current = this.getPending(input.householdId);
        this.database.exec(nested ? "RELEASE prepared_investment_rule_review_stage" : "COMMIT");
        return { pending: current, replayed: true };
      }
      const current = this.getPending(input.householdId);
      if ((current?.id ?? null) !== input.expectedStageId)
        throw new PreparedInvestmentRuleReviewConflictError(
          "The prepared investment rule review changed. Reload it before continuing.",
        );
      const now = input.createdAt ?? new Date().toISOString();
      if (current)
        this.finish(
          input.householdId,
          current.id,
          normalized === null ? "discarded" : "superseded",
        );
      const id = normalized ? randomUUID() : null;
      if (normalized) {
        const json = JSON.stringify(normalized);
        if (Buffer.byteLength(json, "utf8") > 64_000)
          throw new TypeError("Prepared investment rule review is too large.");
        this.database
          .prepare(`INSERT INTO prepared_investment_rule_reviews
          (household_id, id, candidates_json, status, created_at, created_by_issuer, created_by_subject)
          VALUES (?, ?, ?, 'pending', ?, ?, ?)`)
          .run(input.householdId, id, json, now, input.actor.issuer, input.actor.subject);
      }
      this.database
        .prepare(`INSERT INTO prepared_investment_rule_review_requests
        (household_id, request_id, fingerprint, resulting_stage_id, action, actor_issuer, actor_subject, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          input.householdId,
          input.requestId,
          fingerprint,
          id,
          normalized ? "stage" : "discard",
          input.actor.issuer,
          input.actor.subject,
          now,
        );
      this.database.exec(nested ? "RELEASE prepared_investment_rule_review_stage" : "COMMIT");
      return { pending: normalized && id ? { id, candidates: normalized } : null, replayed: false };
    } catch (error) {
      try {
        this.database.exec(
          nested
            ? "ROLLBACK TO prepared_investment_rule_review_stage; RELEASE prepared_investment_rule_review_stage"
            : "ROLLBACK",
        );
      } catch {
        /* preserve original */
      }
      throw error;
    }
  }

  private finish(householdId: string, id: string, status: "discarded" | "superseded") {
    this.database
      .prepare(
        "UPDATE prepared_investment_rule_reviews SET status = ?, candidates_json = NULL WHERE household_id = ? AND id = ? AND status = 'pending'",
      )
      .run(status, householdId, id);
  }

  private parsePending(row: StageRow): PreparedInvestmentRuleReview {
    if (row.status !== "pending" || row.candidates_json === null)
      throw new Error("Persisted investment rule review is malformed.");
    return {
      id: row.id,
      candidates: parsePreparedInvestmentRuleCandidates(JSON.parse(row.candidates_json)),
    };
  }
}
