import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  parsePreparedBudgetImportDraft,
  type PreparedBudgetImportDraft,
  type PreparedBudgetReview,
} from "../domain/src/household-draft-preparation.ts";

export const PREPARED_BUDGET_REVIEWS_MIGRATION_SQL = `
ALTER TABLE setup_save_requests
  ADD COLUMN prepared_budget_update_json TEXT NOT NULL DEFAULT '{"action":"preserve"}';
ALTER TABLE setup_save_requests ADD COLUMN prepared_budget_stage_id TEXT;

CREATE TABLE prepared_budget_reviews (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  id TEXT NOT NULL,
  setup_revision INTEGER NOT NULL CHECK (setup_revision >= 1),
  budget_json TEXT,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'applied', 'discarded', 'superseded')),
  created_at TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  applied_strategy_revision INTEGER,
  applied_request_id TEXT,
  PRIMARY KEY (household_id, id),
  CHECK ((status = 'pending' AND budget_json IS NOT NULL) OR (status <> 'pending' AND budget_json IS NULL))
);
CREATE UNIQUE INDEX prepared_budget_reviews_one_pending
  ON prepared_budget_reviews(household_id) WHERE status = 'pending';
CREATE INDEX prepared_budget_reviews_by_status
  ON prepared_budget_reviews(household_id, status, created_at DESC);

CREATE TABLE prepared_budget_review_discards (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL,
  expected_stage_id TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (household_id, request_id)
);
`;

export type PreparedBudgetReviewActor = Readonly<{ issuer: string; subject: string }>;
export type PreparedBudgetStageUpdate = Readonly<{
  expectedStageId: string | null;
  budget: PreparedBudgetImportDraft | null;
}>;
export function preparedBudgetUpdateReceiptJson(
  update: PreparedBudgetStageUpdate | undefined,
): string {
  if (update === undefined) return JSON.stringify({ action: "preserve" });
  const budgetHash =
    update.budget === null
      ? null
      : createHash("sha256")
          .update(JSON.stringify(parsePreparedBudgetImportDraft(update.budget)))
          .digest("hex");
  return JSON.stringify({
    action: update.budget === null ? "discard" : "stage",
    expectedStageId: update.expectedStageId,
    budgetHash,
  });
}
export class PreparedBudgetReviewConflictError extends Error {
  override name = "PreparedBudgetReviewConflictError";
}

type ReviewRow = Readonly<{
  household_id: string;
  id: string;
  setup_revision: number;
  budget_json: string | null;
  fingerprint: string;
  status: string;
}>;

const validId = (value: string) => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);

function reviewFromRow(row: ReviewRow): PreparedBudgetReview | null {
  if (row.status !== "pending" || typeof row.budget_json !== "string") return null;
  return {
    id: row.id,
    setupRevision: row.setup_revision,
    budget: parsePreparedBudgetImportDraft(JSON.parse(row.budget_json)),
  };
}

export class PreparedBudgetReviewStore {
  private readonly database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.database = database;
  }

  getPending(householdId: string): PreparedBudgetReview | null {
    const row = this.database
      .prepare(
        "SELECT household_id, id, setup_revision, budget_json, fingerprint, status FROM prepared_budget_reviews WHERE household_id = ? AND status = 'pending'",
      )
      .get(householdId) as ReviewRow | undefined;
    return row ? reviewFromRow(row) : null;
  }

  getPendingById(householdId: string, id: string): PreparedBudgetReview | null {
    if (!validId(id)) return null;
    const row = this.database
      .prepare(
        "SELECT household_id, id, setup_revision, budget_json, fingerprint, status FROM prepared_budget_reviews WHERE household_id = ? AND id = ? AND status = 'pending'",
      )
      .get(householdId, id) as ReviewRow | undefined;
    return row ? reviewFromRow(row) : null;
  }

  applyStageUpdate(
    input: Readonly<{
      householdId: string;
      setupRevision: number;
      update: PreparedBudgetStageUpdate;
      actor: PreparedBudgetReviewActor;
      createdAt: string;
    }>,
  ): PreparedBudgetReview | null {
    const current = this.getPending(input.householdId);
    if ((current?.id ?? null) !== input.update.expectedStageId)
      throw new PreparedBudgetReviewConflictError(
        "The prepared budget review changed. Reload it before continuing.",
      );
    if (input.update.budget === null) {
      if (current) this.finish(current.id, input.householdId, "discarded");
      return null;
    }
    const budget = parsePreparedBudgetImportDraft(input.update.budget);
    const budgetJson = JSON.stringify(budget);
    if (Buffer.byteLength(budgetJson, "utf8") > 1_000_000)
      throw new TypeError("Prepared budget review is too large.");
    if (current) this.finish(current.id, input.householdId, "superseded");
    const id = randomUUID();
    const fingerprint = createHash("sha256").update(budgetJson).digest("hex");
    this.database
      .prepare(
        `INSERT INTO prepared_budget_reviews
          (household_id, id, setup_revision, budget_json, fingerprint, status, created_at, created_by_issuer, created_by_subject)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      )
      .run(
        input.householdId,
        id,
        input.setupRevision,
        budgetJson,
        fingerprint,
        input.createdAt,
        input.actor.issuer,
        input.actor.subject,
      );
    this.prune(input.householdId);
    return { id, setupRevision: input.setupRevision, budget };
  }

  discard(
    input: Readonly<{
      householdId: string;
      expectedStageId: string;
      requestId: string;
      actor: PreparedBudgetReviewActor;
      createdAt: string;
    }>,
  ): boolean {
    const prior = this.database
      .prepare(
        "SELECT expected_stage_id, actor_issuer, actor_subject FROM prepared_budget_review_discards WHERE household_id = ? AND request_id = ?",
      )
      .get(input.householdId, input.requestId) as
      | { expected_stage_id: string; actor_issuer: string; actor_subject: string }
      | undefined;
    if (prior) {
      if (
        prior.expected_stage_id !== input.expectedStageId ||
        prior.actor_issuer !== input.actor.issuer ||
        prior.actor_subject !== input.actor.subject
      )
        throw new PreparedBudgetReviewConflictError(
          "Discard request ID was already used for a different review.",
        );
      return false;
    }
    const pending = this.getPending(input.householdId);
    if (!pending || pending.id !== input.expectedStageId)
      throw new PreparedBudgetReviewConflictError(
        "The prepared budget review changed. Reload it before discarding.",
      );
    this.finish(input.expectedStageId, input.householdId, "discarded");
    this.database
      .prepare(
        `INSERT INTO prepared_budget_review_discards
          (household_id, request_id, expected_stage_id, actor_issuer, actor_subject, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.householdId,
        input.requestId,
        input.expectedStageId,
        input.actor.issuer,
        input.actor.subject,
        input.createdAt,
      );
    return true;
  }

  consume(
    input: Readonly<{
      householdId: string;
      expectedStageId: string;
      strategyRevision: number;
      requestId: string;
    }>,
  ): void {
    const pending = this.getPending(input.householdId);
    if (!pending || pending.id !== input.expectedStageId)
      throw new PreparedBudgetReviewConflictError(
        "The prepared budget review changed. Refresh before saving the budget.",
      );
    const completed = this.database
      .prepare(
        "SELECT MAX(setup_revision) AS setup_revision FROM household_plan_snapshots WHERE household_id = ?",
      )
      .get(input.householdId) as { setup_revision: number | null } | undefined;
    const currentDraft = this.database
      .prepare("SELECT revision FROM setup_drafts WHERE household_id = ?")
      .get(input.householdId) as { revision: number } | undefined;
    if (
      !completed ||
      completed.setup_revision !== pending.setupRevision ||
      !currentDraft ||
      currentDraft.revision !== pending.setupRevision
    )
      throw new PreparedBudgetReviewConflictError(
        "Complete the current setup revision before saving its prepared budget review.",
      );
    const result = this.database
      .prepare(
        `UPDATE prepared_budget_reviews SET status = 'applied', budget_json = NULL,
            applied_strategy_revision = ?, applied_request_id = ?
         WHERE household_id = ? AND id = ? AND status = 'pending'`,
      )
      .run(input.strategyRevision, input.requestId, input.householdId, input.expectedStageId);
    if (result.changes !== 1)
      throw new PreparedBudgetReviewConflictError(
        "The prepared budget review changed. Refresh before saving the budget.",
      );
    this.prune(input.householdId);
  }

  private finish(id: string, householdId: string, status: "discarded" | "superseded") {
    this.database
      .prepare(
        "UPDATE prepared_budget_reviews SET status = ?, budget_json = NULL WHERE household_id = ? AND id = ? AND status = 'pending'",
      )
      .run(status, householdId, id);
  }

  private prune(householdId: string) {
    this.database
      .prepare(
        `DELETE FROM prepared_budget_reviews WHERE household_id = ? AND status <> 'pending'
         AND id NOT IN (SELECT id FROM prepared_budget_reviews WHERE household_id = ? ORDER BY created_at DESC LIMIT 128)`,
      )
      .run(householdId, householdId);
    this.database
      .prepare(
        `DELETE FROM prepared_budget_review_discards WHERE household_id = ?
         AND request_id NOT IN (SELECT request_id FROM prepared_budget_review_discards WHERE household_id = ? ORDER BY created_at DESC LIMIT 128)`,
      )
      .run(householdId, householdId);
  }
}
