import { createHash } from "node:crypto";
import { defineWorkflow, type Workflow } from "openworkflow";
import type { DurableWorkflowRuntime } from "./durable-workflows.ts";
import {
  ChargeCategoryJobStore,
  type ChargeCategoryJob,
  type ChargeCategoryJobClaim,
  type ChargeCategoryJobFailureCode,
  type ChargeCategoryJobOutcome,
} from "../storage/charge-category-jobs.ts";

const MAX_CHARGE_CATEGORY_BATCH = 50;

/** Only opaque application receipts cross OpenWorkflow's persisted boundary. */
export type ChargeCategoryWorkflowInput = Readonly<{
  householdId: string;
  jobIds: readonly string[];
}>;

export type ChargeCategoryWorkflowOutput = Readonly<{
  claimed: number;
  categorized: number;
  review: number;
  stale: number;
  retried: number;
  lostLease: number;
}>;

export type ChargeCategoryClaimContext = Readonly<{
  /** Use this after any model call and around each synchronous assignment commit. */
  withCurrentLease<T>(claim: ChargeCategoryJobClaim, commit: () => T): T | null;
}>;

export type ChargeCategoryBatchDecision = Readonly<
  | { jobId: string; outcome: ChargeCategoryJobOutcome }
  | { jobId: string; failureCode: ChargeCategoryJobFailureCode }
>;

/**
 * Resolve fresh canonical source, current household authorization/configuration,
 * deterministic rule/prior-match evidence and optional bounded model output
 * inside this callback. Persist only the final typed suggestion in the domain
 * service; never return source contents through this workflow.
 */
export type ChargeCategoryBatchProcessor = (
  claims: readonly ChargeCategoryJobClaim[],
  context: ChargeCategoryClaimContext,
) => Promise<readonly ChargeCategoryBatchDecision[]>;

export type ChargeCategoryWorkflowOptions = Readonly<{
  jobs: ChargeCategoryJobStore;
  processBatch: ChargeCategoryBatchProcessor;
  now?: () => number;
  leaseMs?: number;
}>;

export type ChargeCategoryBatchWorkflow = Workflow<
  ChargeCategoryWorkflowInput,
  ChargeCategoryWorkflowOutput,
  ChargeCategoryWorkflowInput
>;

/**
 * One bounded workflow processes opaque job IDs. Job receipts own retries and
 * fencing; OpenWorkflow owns durable execution/recovery but not business dedup.
 */
export function createChargeCategoryWorkflow(
  options: ChargeCategoryWorkflowOptions,
): ChargeCategoryBatchWorkflow {
  const now = options.now ?? Date.now;
  return defineWorkflow(
    {
      name: "charge-category-classification",
      version: "1",
      retryPolicy: { maximumAttempts: 3 },
    },
    async ({ input, step }) => {
      const projected = normalizeInput(input);
      return step.run(
        { name: "classify-charge-batch", retryPolicy: { maximumAttempts: 1 } },
        async () => {
          const summary = {
            claimed: 0,
            categorized: 0,
            review: 0,
            stale: 0,
            retried: 0,
            lostLease: 0,
          };
          const claims: ChargeCategoryJobClaim[] = [];
          for (const jobId of projected.jobIds) {
            const job = options.jobs.get(jobId);
            if (!job || job.householdId !== projected.householdId) continue;
            const claimedAt = now();
            const claim = options.jobs.claim(jobId, claimedAt, options.leaseMs);
            if (!claim || claim.householdId !== projected.householdId) continue;
            claims.push(claim);
          }
          summary.claimed = claims.length;
          if (claims.length === 0) return Object.freeze(summary);

          const committed = new Set<string>();
          let decisions: readonly ChargeCategoryBatchDecision[];
          try {
            decisions = await options.processBatch(claims, {
              withCurrentLease: (claim, commit) => {
                const selected = claims.find((candidate) => sameClaim(candidate, claim));
                if (!selected) return null;
                return options.jobs.withCurrentLease(selected, now(), () => {
                  committed.add(selected.jobId);
                  return commit();
                });
              },
            });
            validateDecisions(decisions, claims);
          } catch (error) {
            const failureCode = failureCodeOf(error);
            for (const claim of claims) {
              const failed = options.jobs.fail(claim, failureCode, now());
              countFailure(summary, failed);
            }
            return Object.freeze(summary);
          }

          const decisionByJobId = new Map(decisions.map((decision) => [decision.jobId, decision]));
          for (const claim of claims) {
            const decision = decisionByJobId.get(claim.jobId)!;
            if ("failureCode" in decision) {
              const failed = options.jobs.fail(claim, decision.failureCode, now());
              countFailure(summary, failed);
              continue;
            }
            if (decision.outcome === "categorized" && !committed.has(claim.jobId)) {
              const failed = options.jobs.fail(claim, "invalid_output", now());
              countFailure(summary, failed);
              continue;
            }
            if (!options.jobs.complete(claim, decision.outcome, now())) {
              summary.lostLease++;
              continue;
            }
            if (decision.outcome === "categorized") summary.categorized++;
            else if (decision.outcome === "abstained") summary.review++;
            else summary.stale++;
          }
          return Object.freeze(summary);
        },
      );
    },
  );
}

function sameClaim(left: ChargeCategoryJobClaim, right: ChargeCategoryJobClaim): boolean {
  return (
    left.jobId === right.jobId &&
    left.householdId === right.householdId &&
    left.fencingToken === right.fencingToken &&
    left.leaseId === right.leaseId
  );
}

function validateDecisions(
  decisions: readonly ChargeCategoryBatchDecision[],
  claims: readonly ChargeCategoryJobClaim[],
): void {
  if (!Array.isArray(decisions) || decisions.length !== claims.length)
    throw new ChargeCategoryJobFailure("invalid_output");
  const expected = new Set(claims.map((claim) => claim.jobId));
  for (const decision of decisions) {
    if (!decision || typeof decision !== "object" || !expected.delete(decision.jobId))
      throw new ChargeCategoryJobFailure("invalid_output");
    if ("outcome" in decision) {
      if (
        decision.outcome !== "categorized" &&
        decision.outcome !== "abstained" &&
        decision.outcome !== "stale"
      )
        throw new ChargeCategoryJobFailure("invalid_output");
    } else if (!isFailureCode(decision.failureCode))
      throw new ChargeCategoryJobFailure("invalid_output");
  }
  if (expected.size > 0) throw new ChargeCategoryJobFailure("invalid_output");
}

function isFailureCode(value: unknown): value is ChargeCategoryJobFailureCode {
  return (
    typeof value === "string" &&
    (
      "source_changed permission_revoked model_unavailable invalid_output unknown".split(
        " ",
      ) as string[]
    ).includes(value)
  );
}

function countFailure(
  summary: { retried: number; review: number; lostLease: number },
  result: Readonly<{ accepted: boolean; state: "retry" | "review" | null }>,
): void {
  if (!result.accepted || result.state === null) summary.lostLease++;
  else if (result.state === "review") summary.review++;
  else summary.retried++;
}

/** A typed, payload-free failure code may tune bounded application retry policy. */
export class ChargeCategoryJobFailure extends Error {
  override name = "ChargeCategoryJobFailure";
  readonly code: ChargeCategoryJobFailureCode;
  constructor(code: ChargeCategoryJobFailureCode) {
    super("Charge classification could not be completed.");
    this.code = code;
  }
}

function failureCodeOf(error: unknown): ChargeCategoryJobFailureCode {
  if (error instanceof ChargeCategoryJobFailure && isFailureCode(error.code)) return error.code;
  return "unknown";
}

function normalizeInput(value: unknown): ChargeCategoryWorkflowInput {
  if (!value || typeof value !== "object")
    throw new TypeError("Charge classification input is invalid.");
  const input = value as Partial<ChargeCategoryWorkflowInput>;
  const householdId = opaque(input.householdId, "Household id");
  if (
    !Array.isArray(input.jobIds) ||
    input.jobIds.length < 1 ||
    input.jobIds.length > MAX_CHARGE_CATEGORY_BATCH
  )
    throw new TypeError("Charge classification batch size is invalid.");
  const jobIds = input.jobIds.map((id) => opaque(id, "Job id"));
  if (new Set(jobIds).size !== jobIds.length)
    throw new TypeError("Charge classification batch contains duplicates.");
  return Object.freeze({ householdId, jobIds: Object.freeze(jobIds) });
}

/** Validate and project before OpenWorkflow persists the workflow input. */
export function enqueueChargeCategoryBatch(
  runtime: DurableWorkflowRuntime,
  workflow: ChargeCategoryBatchWorkflow,
  input: ChargeCategoryWorkflowInput,
  enqueueOptions: Readonly<{ idempotencyKey: string; availableAt?: Date }>,
) {
  const projected = normalizeInput(input);
  const key = enqueueOptions.idempotencyKey;
  if (typeof key !== "string" || key.length < 1 || key.length > 256 || hasControlCharacters(key))
    throw new TypeError("Charge classification workflow key is invalid.");
  return runtime.client.runWorkflow(workflow.spec, projected, {
    idempotencyKey: key,
    availableAt: enqueueOptions.availableAt,
  });
}

/** Stable engine key for one queue generation; application receipts outlive its 24-hour TTL. */
export function chargeCategoryBatchIdempotencyKey(
  jobs: readonly Pick<ChargeCategoryJob, "jobId" | "dispatchGeneration">[],
): string {
  if (jobs.length < 1 || jobs.length > MAX_CHARGE_CATEGORY_BATCH)
    throw new TypeError("Charge classification batch size is invalid.");
  const entries = jobs
    .map((job) => ({
      jobId: opaque(job?.jobId, "Job id"),
      generation: integer(job?.dispatchGeneration),
    }))
    .sort((a, b) => a.jobId.localeCompare(b.jobId));
  if (new Set(entries.map((entry) => entry.jobId)).size !== entries.length)
    throw new TypeError("Charge classification batch contains duplicates.");
  const digest = createHash("sha256").update(JSON.stringify(entries)).digest("hex");
  return `charge-category:${digest}`;
}

function opaque(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function integer(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0)
    throw new TypeError("Dispatch generation is invalid.");
  return Number(value);
}

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}
