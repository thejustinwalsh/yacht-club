import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/** Installed by the repository migration alongside charge-category assignments. */
export const CHARGE_CATEGORY_JOBS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS charge_category_jobs (
  job_id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_revision INTEGER NOT NULL CHECK (source_revision = 1),
  rule_version TEXT NOT NULL,
  model_version TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending','running','retry','completed','review','stale')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  dispatch_generation INTEGER NOT NULL DEFAULT 0 CHECK (dispatch_generation >= 0),
  fencing_token INTEGER NOT NULL DEFAULT 0 CHECK (fencing_token >= 0),
  lease_id TEXT,
  lease_expires_at INTEGER,
  available_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  outcome TEXT,
  failure_code TEXT,
  UNIQUE (household_id, source_id, source_revision, rule_version, model_version),
  CHECK ((state = 'running' AND lease_id IS NOT NULL AND lease_expires_at IS NOT NULL)
      OR (state <> 'running' AND lease_id IS NULL AND lease_expires_at IS NULL)),
  CHECK (outcome IS NULL OR outcome IN ('categorized','abstained','stale')),
  CHECK (failure_code IS NULL OR failure_code IN ('source_changed','permission_revoked','model_unavailable','invalid_output','unknown'))
);
CREATE INDEX IF NOT EXISTS charge_category_jobs_dispatch
  ON charge_category_jobs(state, available_at, created_at);
CREATE INDEX IF NOT EXISTS charge_category_jobs_review
  ON charge_category_jobs(household_id, state, updated_at DESC)
  WHERE state = 'review';
`;

export type ChargeCategoryJobState =
  | "pending"
  | "running"
  | "retry"
  | "completed"
  | "review"
  | "stale";
export type ChargeCategoryJobOutcome = "categorized" | "abstained" | "stale";
export type ChargeCategoryJobFailureCode =
  | "source_changed"
  | "permission_revoked"
  | "model_unavailable"
  | "invalid_output"
  | "unknown";

export type ChargeCategoryJobIdentity = Readonly<{
  householdId: string;
  /** Canonical posted purchase/refund ledger source, never a staged provider row. */
  sourceId: string;
  sourceRevision: 1;
  /** Version of the household matching/rule configuration at enqueue time. */
  ruleVersion: string;
  /** Configured household model version; null means model assistance is off. */
  modelVersion: string | null;
}>;

export type ChargeCategoryJob = ChargeCategoryJobIdentity &
  Readonly<{
    jobId: string;
    state: ChargeCategoryJobState;
    attempts: number;
    dispatchGeneration: number;
    fencingToken: number;
    availableAt: number;
    createdAt: number;
    updatedAt: number;
    outcome: ChargeCategoryJobOutcome | null;
    failureCode: ChargeCategoryJobFailureCode | null;
    leaseId: string | null;
    leaseExpiresAt: number | null;
  }>;

export type ChargeCategoryJobClaim = ChargeCategoryJobIdentity &
  Readonly<{
    jobId: string;
    attempts: number;
    dispatchGeneration: number;
    fencingToken: number;
    leaseId: string;
    leaseExpiresAt: number;
  }>;

export type ChargeCategoryJobProgress = Readonly<{
  pending: number;
  running: number;
  retry: number;
  completed: number;
  review: number;
  stale: number;
}>;

export type ChargeCategoryJobStoreOptions = Readonly<{
  /** Reuses the owning storage transaction and its savepoint behavior. */
  transaction?: <T>(work: () => T) => T;
  now?: () => number;
  createLeaseId?: () => string;
  maxAttempts?: number;
  baseRetryDelayMs?: number;
  maxRetryDelayMs?: number;
}>;

type Row = Record<string, unknown>;

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_BASE_RETRY_DELAY_MS = 5_000;
const DEFAULT_MAX_RETRY_DELAY_MS = 60 * 60 * 1_000;
const DEFAULT_LEASE_MS = 2 * 60 * 1_000;
const MAX_BATCH = 50;
const MAX_REVIEW_PAGE = 100;

/**
 * Permanent business receipts and fenced leases for charge attribution work.
 * No financial payload, model prompt, answer, credential, or user token is stored.
 */
export class ChargeCategoryJobStore {
  private readonly database: DatabaseSync;
  private readonly transactionHook?: <T>(work: () => T) => T;
  private readonly nowHook: () => number;
  private readonly createLeaseId: () => string;
  private readonly maxAttempts: number;
  private readonly baseRetryDelayMs: number;
  private readonly maxRetryDelayMs: number;

  constructor(database: DatabaseSync, options: ChargeCategoryJobStoreOptions = {}) {
    this.database = database;
    this.transactionHook = options.transaction;
    this.nowHook = options.now ?? Date.now;
    this.createLeaseId = options.createLeaseId ?? randomUUID;
    this.maxAttempts = boundedInteger(
      options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
      1,
      20,
      "Maximum attempts",
    );
    this.baseRetryDelayMs = boundedInteger(
      options.baseRetryDelayMs ?? DEFAULT_BASE_RETRY_DELAY_MS,
      1,
      60 * 60 * 1_000,
      "Retry delay",
    );
    this.maxRetryDelayMs = boundedInteger(
      options.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS,
      this.baseRetryDelayMs,
      24 * 60 * 60 * 1_000,
      "Maximum retry delay",
    );
  }

  /**
   * Enqueue is safe inside the canonical import commit transaction. A duplicate
   * returns the original permanent receipt, even after the engine TTL expires.
   */
  enqueue(input: ChargeCategoryJobIdentity, now = this.nowHook()): ChargeCategoryJob {
    const identity = normalizeIdentity(input);
    const timestamp = millis(now);
    const jobId = this.createLeaseId();
    this.database
      .prepare(`INSERT OR IGNORE INTO charge_category_jobs
      (job_id, household_id, source_id, source_revision, rule_version, model_version,
       state, attempts, dispatch_generation, fencing_token, available_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 0, 0, ?, ?, ?)`)
      .run(
        jobId,
        identity.householdId,
        identity.sourceId,
        identity.sourceRevision,
        identity.ruleVersion,
        identity.modelVersion ?? "",
        timestamp,
        timestamp,
        timestamp,
      );
    const row = this.database
      .prepare(`SELECT * FROM charge_category_jobs
      WHERE household_id = ? AND source_id = ? AND source_revision = ? AND rule_version = ? AND model_version = ?`)
      .get(
        identity.householdId,
        identity.sourceId,
        identity.sourceRevision,
        identity.ruleVersion,
        identity.modelVersion ?? "",
      ) as Row | undefined;
    if (!row) throw new Error("Charge category job receipt could not be recovered.");
    return jobFromRow(row);
  }

  /**
   * Returns a bounded dispatch page. Expired leases are fenced and returned to
   * the queue with a new generation, allowing a fresh OpenWorkflow run after a
   * hard process crash. The old run cannot commit because its fence is obsolete.
   */
  pending(now = this.nowHook(), limit = MAX_BATCH): readonly ChargeCategoryJob[] {
    const timestamp = millis(now);
    const pageSize = boundedInteger(limit, 1, MAX_BATCH, "Dispatch batch size");
    this.transaction(() => {
      const expired = this.database
        .prepare(`SELECT job_id, attempts FROM charge_category_jobs
        WHERE state='running' AND lease_expires_at <= ? LIMIT ?`)
        .all(timestamp, pageSize) as Row[];
      for (const row of expired) {
        const terminal = Number(row.attempts) >= this.maxAttempts;
        this.database
          .prepare(`UPDATE charge_category_jobs SET state=?, lease_id=NULL, lease_expires_at=NULL,
          available_at=?, dispatch_generation=dispatch_generation+1, updated_at=?,
          failure_code=CASE WHEN ? THEN 'unknown' ELSE failure_code END
          WHERE job_id=? AND state='running' AND lease_expires_at<=?`)
          .run(
            terminal ? "review" : "retry",
            timestamp,
            timestamp,
            terminal ? 1 : 0,
            String(row.job_id),
            timestamp,
          );
      }
    });
    return (
      this.database
        .prepare(`SELECT * FROM charge_category_jobs
      WHERE state IN ('pending','retry') AND available_at <= ?
      ORDER BY available_at, created_at, job_id LIMIT ?`)
        .all(timestamp, pageSize) as Row[]
    ).map(jobFromRow);
  }

  /** Claims one due job. Every acquisition increments an irreversible fence. */
  claim(
    jobId: string,
    now = this.nowHook(),
    leaseMs = DEFAULT_LEASE_MS,
  ): ChargeCategoryJobClaim | null {
    const id = opaqueId(jobId, "Job id");
    const timestamp = millis(now);
    const duration = boundedInteger(leaseMs, 1_000, 60 * 60 * 1_000, "Lease duration");
    return this.transaction(() => {
      const leaseId = opaqueId(this.createLeaseId(), "Lease id");
      const result = this.database
        .prepare(`UPDATE charge_category_jobs SET state='running', attempts=attempts+1,
        fencing_token=fencing_token+1, lease_id=?, lease_expires_at=?, updated_at=?, failure_code=NULL
        WHERE job_id=? AND state IN ('pending','retry') AND available_at<=? AND attempts<?`)
        .run(leaseId, timestamp + duration, timestamp, id, timestamp, this.maxAttempts);
      if (Number(result.changes) !== 1) return null;
      const row = this.database
        .prepare("SELECT * FROM charge_category_jobs WHERE job_id=?")
        .get(id) as Row | undefined;
      if (!row) return null;
      const job = jobFromRow(row);
      if (job.state !== "running" || !job.leaseId || job.leaseExpiresAt === null) return null;
      return Object.freeze({
        ...jobIdentity(job),
        jobId: job.jobId,
        attempts: job.attempts,
        dispatchGeneration: job.dispatchGeneration,
        fencingToken: job.fencingToken,
        leaseId: job.leaseId,
        leaseExpiresAt: job.leaseExpiresAt,
      });
    });
  }

  /** Runs a synchronous domain commit while the claim's lease/fence is locked. */
  withCurrentLease<T>(claim: ChargeCategoryJobClaim, now: number, commit: () => T): T | null {
    const normalized = normalizeClaim(claim);
    const timestamp = millis(now);
    return this.transaction(() => {
      if (!this.isCurrentLease(normalized, timestamp)) return null;
      const result = commit();
      if (isPromiseLike(result)) throw new TypeError("Lease-guarded commits must be synchronous.");
      return result;
    });
  }

  /** Finalizes a completed or abstained receipt. Stale source receipts are terminal too. */
  complete(
    claim: ChargeCategoryJobClaim,
    outcome: ChargeCategoryJobOutcome,
    now = this.nowHook(),
  ): boolean {
    if (outcome !== "categorized" && outcome !== "abstained" && outcome !== "stale")
      throw new TypeError("Charge category job outcome is invalid.");
    const normalized = normalizeClaim(claim);
    const timestamp = millis(now);
    return this.transaction(() => {
      if (!this.isCurrentLease(normalized, timestamp)) return false;
      const state =
        outcome === "stale" ? "stale" : outcome === "abstained" ? "review" : "completed";
      const result = this.database
        .prepare(`UPDATE charge_category_jobs SET state=?, outcome=?, failure_code=NULL,
        lease_id=NULL, lease_expires_at=NULL, updated_at=? WHERE job_id=? AND state='running'
        AND fencing_token=? AND lease_id=? AND lease_expires_at>?`)
        .run(
          state,
          outcome,
          timestamp,
          normalized.jobId,
          normalized.fencingToken,
          normalized.leaseId,
          timestamp,
        );
      return Number(result.changes) === 1;
    });
  }

  /** Schedules bounded exponential retries; exhausted jobs remain visible for review. */
  fail(
    claim: ChargeCategoryJobClaim,
    failureCode: ChargeCategoryJobFailureCode = "unknown",
    now = this.nowHook(),
  ): Readonly<{ accepted: boolean; state: "retry" | "review" | null; availableAt: number | null }> {
    if (
      !(
        "source_changed permission_revoked model_unavailable invalid_output unknown".split(
          " ",
        ) as string[]
      ).includes(failureCode)
    )
      throw new TypeError("Charge category job failure code is invalid.");
    const normalized = normalizeClaim(claim);
    const timestamp = millis(now);
    return this.transaction(() => {
      if (!this.isCurrentLease(normalized, timestamp))
        return Object.freeze({ accepted: false, state: null, availableAt: null });
      const exhausted = normalized.attempts >= this.maxAttempts;
      const delay = Math.min(
        this.maxRetryDelayMs,
        this.baseRetryDelayMs * 2 ** Math.max(0, normalized.attempts - 1),
      );
      const availableAt = exhausted ? timestamp : timestamp + delay;
      const state = exhausted ? "review" : "retry";
      const result = this.database
        .prepare(`UPDATE charge_category_jobs SET state=?, failure_code=?,
        lease_id=NULL, lease_expires_at=NULL, available_at=?, dispatch_generation=dispatch_generation+1, updated_at=?
        WHERE job_id=? AND state='running' AND fencing_token=? AND lease_id=? AND lease_expires_at>?`)
        .run(
          state,
          failureCode,
          availableAt,
          timestamp,
          normalized.jobId,
          normalized.fencingToken,
          normalized.leaseId,
          timestamp,
        );
      return Object.freeze({
        accepted: Number(result.changes) === 1,
        state: Number(result.changes) === 1 ? state : null,
        availableAt: Number(result.changes) === 1 ? availableAt : null,
      });
    });
  }

  /**
   * Reconciles automation receipts after the authorized human assignment has
   * committed. A non-empty human category finishes open jobs and bumps every
   * fence; an explicit unassigned correction parks open work in review without
   * scheduling another automated attempt.
   */
  resolveHumanReview(
    input: Readonly<{
      householdId: string;
      sourceId: string;
      sourceRevision: 1;
      categorized: boolean;
    }>,
    now = this.nowHook(),
  ): number {
    if (input?.sourceRevision !== 1)
      throw new TypeError("Human charge review requires canonical source revision 1.");
    if (typeof input.categorized !== "boolean")
      throw new TypeError("Human category resolution is invalid.");
    const householdId = opaqueId(input.householdId, "Household id");
    const sourceId = opaqueId(input.sourceId, "Source id");
    const timestamp = millis(now);
    return this.transaction(() => {
      const state = input.categorized ? "completed" : "review";
      const outcome = input.categorized ? "categorized" : null;
      const result = this.database
        .prepare(`UPDATE charge_category_jobs SET state=?, outcome=?, failure_code=NULL,
          lease_id=NULL, lease_expires_at=NULL, fencing_token=fencing_token+1,
          dispatch_generation=dispatch_generation+1, available_at=?, updated_at=?
          WHERE household_id=? AND source_id=? AND source_revision=1
          AND (state IN ('pending','retry','running') OR
            (state='review' AND (?=1 OR outcome IS NOT NULL OR failure_code IS NOT NULL)) OR
            (state='completed' AND ?=0 AND outcome='categorized'))`)
        .run(
          state,
          outcome,
          timestamp,
          timestamp,
          householdId,
          sourceId,
          input.categorized ? 1 : 0,
          input.categorized ? 1 : 0,
        );
      return Number(result.changes);
    });
  }

  get(jobId: string): ChargeCategoryJob | null {
    const row = this.database
      .prepare("SELECT * FROM charge_category_jobs WHERE job_id=?")
      .get(opaqueId(jobId, "Job id")) as Row | undefined;
    return row ? jobFromRow(row) : null;
  }

  listReview(householdId: string, limit = MAX_REVIEW_PAGE): readonly ChargeCategoryJob[] {
    const household = opaqueId(householdId, "Household id");
    const pageSize = boundedInteger(limit, 1, MAX_REVIEW_PAGE, "Review page size");
    return (
      this.database
        .prepare(`SELECT * FROM charge_category_jobs WHERE household_id=? AND state='review'
      ORDER BY updated_at DESC, job_id LIMIT ?`)
        .all(household, pageSize) as Row[]
    ).map(jobFromRow);
  }

  progress(householdId: string): ChargeCategoryJobProgress {
    const household = opaqueId(householdId, "Household id");
    const row = this.database
      .prepare(`SELECT
      SUM(state='pending') pending, SUM(state='running') running, SUM(state='retry') retry,
      SUM(state='completed') completed, SUM(state='review') review, SUM(state='stale') stale
      FROM charge_category_jobs WHERE household_id=?`)
      .get(household) as Row | undefined;
    return Object.freeze({
      pending: count(row?.pending),
      running: count(row?.running),
      retry: count(row?.retry),
      completed: count(row?.completed),
      review: count(row?.review),
      stale: count(row?.stale),
    });
  }

  private isCurrentLease(claim: ChargeCategoryJobClaim, now: number): boolean {
    const row = this.database
      .prepare(`SELECT 1 FROM charge_category_jobs WHERE job_id=? AND household_id=?
      AND source_id=? AND source_revision=? AND rule_version=? AND model_version=? AND state='running'
      AND fencing_token=? AND lease_id=? AND lease_expires_at>?`)
      .get(
        claim.jobId,
        claim.householdId,
        claim.sourceId,
        claim.sourceRevision,
        claim.ruleVersion,
        claim.modelVersion ?? "",
        claim.fencingToken,
        claim.leaseId,
        now,
      );
    return row !== undefined;
  }

  private transaction<T>(work: () => T): T {
    if (this.transactionHook) return this.transactionHook(work);
    const savepoint = this.database.isTransaction;
    const name = "charge_category_job_tx";
    this.database.exec(savepoint ? `SAVEPOINT ${name}` : "BEGIN IMMEDIATE");
    try {
      const value = work();
      this.database.exec(savepoint ? `RELEASE SAVEPOINT ${name}` : "COMMIT");
      return value;
    } catch (error) {
      this.database.exec(
        savepoint ? `ROLLBACK TO SAVEPOINT ${name}; RELEASE SAVEPOINT ${name}` : "ROLLBACK",
      );
      throw error;
    }
  }
}

function normalizeIdentity(input: ChargeCategoryJobIdentity): ChargeCategoryJobIdentity {
  if (input?.sourceRevision !== 1)
    throw new TypeError("Charge classification requires canonical source revision 1.");
  return Object.freeze({
    householdId: opaqueId(input.householdId, "Household id"),
    sourceId: opaqueId(input.sourceId, "Source id"),
    sourceRevision: 1,
    ruleVersion: boundedText(input.ruleVersion, "Rule version", 128),
    modelVersion:
      input.modelVersion == null ? null : boundedText(input.modelVersion, "Model version", 128),
  });
}
function normalizeClaim(claim: ChargeCategoryJobClaim): ChargeCategoryJobClaim {
  const identity = normalizeIdentity(claim);
  return Object.freeze({
    ...identity,
    jobId: opaqueId(claim.jobId, "Job id"),
    attempts: boundedInteger(claim.attempts, 1, 20, "Attempt count"),
    dispatchGeneration: boundedInteger(
      claim.dispatchGeneration,
      0,
      Number.MAX_SAFE_INTEGER,
      "Dispatch generation",
    ),
    fencingToken: boundedInteger(claim.fencingToken, 1, Number.MAX_SAFE_INTEGER, "Fencing token"),
    leaseId: opaqueId(claim.leaseId, "Lease id"),
    leaseExpiresAt: millis(claim.leaseExpiresAt),
  });
}
function jobIdentity(job: ChargeCategoryJob): ChargeCategoryJobIdentity {
  return Object.freeze({
    householdId: job.householdId,
    sourceId: job.sourceId,
    sourceRevision: job.sourceRevision,
    ruleVersion: job.ruleVersion,
    modelVersion: job.modelVersion,
  });
}
function jobFromRow(row: Row): ChargeCategoryJob {
  const state = String(row.state) as ChargeCategoryJobState;
  if (!("pending running retry completed review stale".split(" ") as string[]).includes(state))
    throw new Error("Malformed charge category job state.");
  const outcome = row.outcome == null ? null : (String(row.outcome) as ChargeCategoryJobOutcome);
  const failureCode =
    row.failure_code == null ? null : (String(row.failure_code) as ChargeCategoryJobFailureCode);
  return Object.freeze({
    jobId: String(row.job_id),
    householdId: String(row.household_id),
    sourceId: String(row.source_id),
    sourceRevision: 1,
    ruleVersion: String(row.rule_version),
    modelVersion: String(row.model_version) || null,
    state,
    attempts: Number(row.attempts),
    dispatchGeneration: Number(row.dispatch_generation),
    fencingToken: Number(row.fencing_token),
    availableAt: Number(row.available_at),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    outcome,
    failureCode,
    leaseId: row.lease_id == null ? null : String(row.lease_id),
    leaseExpiresAt: row.lease_expires_at == null ? null : Number(row.lease_expires_at),
  });
}
function opaqueId(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function boundedText(value: unknown, label: string, max: number): string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > max ||
    hasControlCharacters(value)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}
function millis(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > 8_640_000_000_000_000)
    throw new TypeError("Timestamp is invalid.");
  return Number(value);
}
function boundedInteger(value: unknown, min: number, max: number, label: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < min || Number(value) > max)
    throw new TypeError(`${label} is invalid.`);
  return Number(value);
}
function count(value: unknown): number {
  return value == null ? 0 : Number(value);
}
function isPromiseLike(value: unknown): boolean {
  return !!value && (typeof value === "object" || typeof value === "function") && "then" in value;
}
