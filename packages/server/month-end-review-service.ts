import { createSavedMonthEndReviewReader } from "./saved-month-end-review.ts";
import { moneyFromDto, moneyToDto, type MoneyDto } from "../domain/src/money.ts";
import { assertCalendarDate, type CalendarDate } from "../domain/src/schedules.ts";
import type { GoalPolicySnapshotDto } from "../domain/src/goal-policy.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import type {
  MonthEndEvidenceReference,
  MonthEndReviewResult,
  MonthEndSurplusProposalInput,
} from "../domain/src/month-end-review.ts";
import type { HouseholdRole } from "../security/access.ts";
import { householdRoles } from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type { ProviderMonthEndEvidenceProjection } from "../storage/provider-month-end-evidence.ts";
import {
  MonthEndReviewRequestConflictError,
  type MonthEndReviewRecord,
  type MonthEndReviewStore,
} from "../storage/month-end-reviews.ts";

type Request = Readonly<{ accessToken: string; householdId: string }>;
type Membership = Readonly<{ householdId: string; role: HouseholdRole }>;
type Actor = Readonly<{ issuer: string; subject: string }>;
type Context = Readonly<{
  timezone: string | null;
  goalPolicy: GoalPolicySnapshotDto | null;
  strategy: HouseholdStrategy | null;
}>;
export type MonthEndReconciliation = Readonly<{
  month: string;
  closingOn: CalendarDate;
  closingCash: MoneyDto;
  closingCashSource: string;
  obligations: MoneyDto;
  obligationsSource: string;
  existingEarmarks: MoneyDto;
  earmarksSource: string;
  references: Readonly<{
    cashAccounts: MonthEndEvidenceReference;
    obligations: MonthEndEvidenceReference;
    earmarks: MonthEndEvidenceReference;
  }>;
  coverage: Readonly<{
    cashAccounts: "complete" | "incomplete";
    obligations: "complete" | "incomplete";
    earmarks: "complete" | "incomplete";
  }>;
  reconciliationFlags: readonly Readonly<{ id: string; resolved: boolean }>[];
  fundedGoals: readonly Readonly<{
    goalId: string;
    funded: MoneyDto;
    source: string;
    reference: MonthEndEvidenceReference;
  }>[];
}>;
export type SaveMonthEndReviewInput = Readonly<{
  requestId: string;
  expectedRevision: number;
  expectedGoalRevision: number;
  expectedStrategyRevision: number;
  reconciliation: MonthEndReconciliation;
}>;
type Store = Pick<MonthEndReviewStore, "save" | "latest" | "atRevision" | "latestBefore"> &
  Readonly<{
    getMembership(input: Actor & { householdId: string }): Membership | null;
    transaction<T>(work: () => T): T;
    latestGoalPolicy(householdId: string): GoalPolicySnapshotDto | null;
    latestHouseholdStrategy(householdId: string): HouseholdStrategy | null;
    householdTimezone(householdId: string): string | null;
    providerMonthEndEvidence?: Readonly<{
      read(
        householdId: string,
        month: string,
        timezone: string,
      ): ProviderMonthEndEvidenceProjection;
    }>;
    receipt(
      householdId: string,
      requestId: string,
    ): Readonly<{
      record: MonthEndReviewRecord;
      actor: Actor;
      expectedRevision: number;
      intentJson: string | null;
    }> | null;
    insertAudit(
      householdId: string,
      action: string,
      entityType: string,
      entityId: string,
      createdAt?: string,
      actor?: Actor,
    ): void;
  }>;

export class MonthEndReviewAuthorizationError extends Error {
  override name = "MonthEndReviewAuthorizationError";
}
export class MonthEndReviewStalePolicyError extends Error {
  override name = "MonthEndReviewStalePolicyError";
}
export class MonthEndReviewContextError extends Error {
  override name = "MonthEndReviewContextError";
}

function identifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function text(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(`${label} is invalid.`);
  return value;
}
function ownerEvidence(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^owner-reconciled:.+/.test(value))
    throw new TypeError(`${label} must identify owner-reconciled evidence.`);
  return value;
}
function money(value: unknown, label: string): MoneyDto {
  const raw = object(value, label);
  exact(raw, ["currency", "minor"], label);
  if (typeof raw.currency !== "string" || typeof raw.minor !== "string")
    throw new TypeError(`${label} is invalid.`);
  return { currency: raw.currency, minor: raw.minor };
}
function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${label} must be an object.`);
  return value as Record<string, unknown>;
}
function exact(value: Record<string, unknown>, fields: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const expected = [...fields].sort();
  if (actual.length !== expected.length || actual.some((field, index) => field !== expected[index]))
    throw new TypeError(`${label} contains unsupported fields.`);
}
function parseReconciliation(value: unknown): MonthEndReconciliation {
  const raw = object(value, "Owner reconciliation");
  exact(
    raw,
    [
      "month",
      "closingOn",
      "closingCash",
      "closingCashSource",
      "obligations",
      "obligationsSource",
      "existingEarmarks",
      "earmarksSource",
      "references",
      "coverage",
      "reconciliationFlags",
      "fundedGoals",
    ],
    "Owner reconciliation",
  );
  const refs = object(raw.references, "Evidence references");
  exact(refs, ["cashAccounts", "obligations", "earmarks"], "Evidence references");
  const reference = (value: unknown, label: string): MonthEndEvidenceReference => {
    const ref = object(value, label);
    exact(ref, ["sourceId", "revision", "provenance"], label);
    identifier(ref.sourceId, `${label} source id`);
    if (!Number.isSafeInteger(ref.revision) || Number(ref.revision) < 1)
      throw new TypeError(`${label} revision is invalid.`);
    return {
      sourceId: identifier(ref.sourceId, `${label} source id`),
      revision: Number(ref.revision),
      provenance: ownerEvidence(ref.provenance, label),
    };
  };
  const coverage = object(raw.coverage, "Evidence coverage");
  exact(coverage, ["cashAccounts", "obligations", "earmarks"], "Evidence coverage");
  const coverageState = (key: "cashAccounts" | "obligations" | "earmarks") => {
    const value = coverage[key];
    if (value !== "complete" && value !== "incomplete")
      throw new TypeError(`Coverage for ${key} is invalid.`);
    return value;
  };
  if (!Array.isArray(raw.reconciliationFlags) || !Array.isArray(raw.fundedGoals))
    throw new TypeError("Evidence flags and funded goals must be arrays.");
  const reconciliationFlags = raw.reconciliationFlags.map((value) => {
    const flag = object(value, "Reconciliation flag");
    exact(flag, ["id", "resolved"], "Reconciliation flag");
    identifier(flag.id, "Flag id");
    if (typeof flag.resolved !== "boolean")
      throw new TypeError("Reconciliation flag state is invalid.");
    return { id: identifier(flag.id, "Flag id"), resolved: flag.resolved };
  });
  const fundedIds = new Set<string>();
  const fundedGoals = raw.fundedGoals.map((value) => {
    const goal = object(value, "Funded goal");
    exact(goal, ["goalId", "funded", "source", "reference"], "Funded goal");
    const goalId = identifier(goal.goalId, "Funded goal id");
    if (fundedIds.has(goalId)) throw new TypeError("Funded goal identifiers must be unique.");
    fundedIds.add(goalId);
    return {
      goalId,
      funded: money(goal.funded, "Funded amount"),
      source: ownerEvidence(goal.source, "Funded goal"),
      reference: reference(goal.reference, "Funded goal reference"),
    };
  });
  for (const key of ["closingCashSource", "obligationsSource", "earmarksSource"] as const)
    ownerEvidence(raw[key], key);
  const month = text(raw.month, "Review month");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new TypeError("Month must use YYYY-MM format.");
  const closingOn = text(raw.closingOn, "Closing date");
  assertCalendarDate(closingOn);
  return {
    month,
    closingOn,
    closingCash: money(raw.closingCash, "Closing cash"),
    closingCashSource: ownerEvidence(raw.closingCashSource, "Closing cash"),
    obligations: money(raw.obligations, "Obligations"),
    obligationsSource: ownerEvidence(raw.obligationsSource, "Obligations"),
    existingEarmarks: money(raw.existingEarmarks, "Existing earmarks"),
    earmarksSource: ownerEvidence(raw.earmarksSource, "Earmarks"),
    references: {
      cashAccounts: reference(refs.cashAccounts, "Cash accounts"),
      obligations: reference(refs.obligations, "Obligations"),
      earmarks: reference(refs.earmarks, "Earmarks"),
    },
    coverage: {
      cashAccounts: coverageState("cashAccounts"),
      obligations: coverageState("obligations"),
      earmarks: coverageState("earmarks"),
    },
    reconciliationFlags,
    fundedGoals,
  };
}
function parseInput(value: unknown): SaveMonthEndReviewInput {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Month-end review input must be an object.");
  const input = value as Record<string, unknown>;
  const allowed = [
    "requestId",
    "expectedRevision",
    "expectedGoalRevision",
    "expectedStrategyRevision",
    "reconciliation",
  ].sort();
  const keys = Object.keys(input).sort();
  if (keys.length !== allowed.length || keys.some((key, index) => key !== allowed[index]))
    throw new TypeError("Month-end review input contains unsupported fields.");
  for (const key of ["expectedRevision", "expectedGoalRevision", "expectedStrategyRevision"]) {
    if (!Number.isSafeInteger(input[key]) || Number(input[key]) < 0)
      throw new TypeError(`${key} is invalid.`);
  }
  const requestId = identifier(input.requestId, "Request id");
  const reconciliation = parseReconciliation(input.reconciliation);
  return {
    requestId,
    expectedRevision: Number(input.expectedRevision),
    expectedGoalRevision: Number(input.expectedGoalRevision),
    expectedStrategyRevision: Number(input.expectedStrategyRevision),
    reconciliation,
  };
}
function monthNow(timezone: string, now: Date): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
    }).formatToParts(now);
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    if (!year || !month) throw new Error();
    return `${year}-${month}`;
  } catch {
    throw new MonthEndReviewContextError("Household timezone is missing or invalid.");
  }
}
function makeReview(
  input: SaveMonthEndReviewInput,
  policy: GoalPolicySnapshotDto,
  strategy: HouseholdStrategy,
): MonthEndSurplusProposalInput {
  const reconciliation = input.reconciliation;
  const fundedByGoal = new Map(reconciliation.fundedGoals.map((entry) => [entry.goalId, entry]));
  const goals = policy.goals.map((goal) => {
    const funded = fundedByGoal.get(goal.id);
    if (!funded)
      throw new TypeError(`Owner-reconciled funded amount is required for goal ${goal.id}.`);
    return {
      id: goal.id,
      label: goal.label,
      priority: goal.priority,
      target: goal.target,
      funded: funded.funded,
      source: goal.source,
      reference: funded.reference,
    };
  });
  if (fundedByGoal.size !== policy.goals.length)
    throw new TypeError("Funded goal entries must match configured goals.");
  const currency = strategy.currency;
  for (const goal of policy.goals)
    if (goal.target.currency !== currency)
      throw new TypeError("Configured goal currencies must match the household strategy.");
  const reserveMinor = policy.reserves.reduce((sum, reserve) => {
    if (reserve.minimum.currency !== currency)
      throw new TypeError("Configured reserve currencies must match.");
    return sum + moneyFromDto(reserve.minimum).minor;
  }, 0n);
  const requiredReserveBalance = moneyToDto({ currency, minor: reserveMinor });
  const evidence = {
    status: "verified" as const,
    month: reconciliation.month,
    closingOn: reconciliation.closingOn,
    closingCash: reconciliation.closingCash,
    closingCashSource: reconciliation.closingCashSource,
    obligations: reconciliation.obligations,
    obligationsSource: reconciliation.obligationsSource,
    requiredReserveBalance,
    reserveSource: `goal-policy:${policy.revision}`,
    existingEarmarks: reconciliation.existingEarmarks,
    earmarksSource: reconciliation.earmarksSource,
    references: {
      cashAccounts: reconciliation.references.cashAccounts,
      obligations: reconciliation.references.obligations,
      reserves: {
        sourceId: `goal-policy:${policy.revision}`,
        revision: policy.revision,
        provenance: "Configured reserve minimums",
      },
      earmarks: reconciliation.references.earmarks,
    },
    coverage: {
      cashAccounts: reconciliation.coverage.cashAccounts,
      obligations: reconciliation.coverage.obligations,
      reserves: "complete" as const,
      earmarks: reconciliation.coverage.earmarks,
    },
    reconciliationFlags: reconciliation.reconciliationFlags,
  };
  return { reviewId: `month-end:${reconciliation.month}`, evidence, goals };
}

export function createMonthEndReviewService(
  options: Readonly<{ verifier: AccessIdentityVerifier; store: Store; now?: () => Date }>,
) {
  function member(actor: Actor, householdId: string): Membership {
    const membership = options.store.getMembership({ ...actor, householdId });
    if (
      !membership ||
      membership.householdId !== householdId ||
      !householdRoles.includes(membership.role)
    )
      throw new MonthEndReviewAuthorizationError("Household access is required.");
    return membership;
  }
  async function authorize(request: Request) {
    identifier(request.householdId, "Household id");
    const identity = await options.verifier.authenticate(request.accessToken);
    return { identity, membership: member(identity, request.householdId) };
  }
  const latestReader = createSavedMonthEndReviewReader({
    householdTimezone: (id) => options.store.householdTimezone(id),
    latestBefore: (id, month) => options.store.latestBefore(id, month),
    now: options.now,
  });
  return Object.freeze({
    async getLatest(request: Request) {
      const scoped = {
        accessToken: request.accessToken,
        householdId: identifier(request.householdId, "Household id"),
      };
      const { identity } = await authorize(scoped);
      const book = latestReader.read(scoped.householdId);
      return { ...book, role: member(identity, scoped.householdId).role };
    },
    async get(
      request: Request,
      month: string,
    ): Promise<
      Readonly<{
        householdId: string;
        role: HouseholdRole;
        month: string;
        context: Context;
        record: MonthEndReviewRecord | null;
        result: MonthEndReviewResult | null;
        providerEvidence: ProviderMonthEndEvidenceProjection | null;
      }>
    > {
      const scoped = {
        accessToken: request.accessToken,
        householdId: identifier(request.householdId, "Household id"),
      };
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
        throw new TypeError("Month must use YYYY-MM format.");
      const { identity } = await authorize(scoped);
      const context = {
        timezone: options.store.householdTimezone(scoped.householdId),
        goalPolicy: options.store.latestGoalPolicy(scoped.householdId),
        strategy: options.store.latestHouseholdStrategy(scoped.householdId),
      };
      const record = options.store.latest(scoped.householdId, month);
      const providerEvidence = context.timezone
        ? (options.store.providerMonthEndEvidence?.read(
            scoped.householdId,
            month,
            context.timezone,
          ) ?? null)
        : null;
      const currentMembership = member(identity, scoped.householdId);
      return {
        householdId: scoped.householdId,
        role: currentMembership.role,
        month,
        context,
        record,
        result: record?.result ?? null,
        providerEvidence,
      };
    },
    async save(request: Request & { input: unknown }) {
      const scoped = {
        accessToken: request.accessToken,
        householdId: identifier(request.householdId, "Household id"),
      };
      const input = parseInput(structuredClone(request.input));
      const { identity } = await authorize(scoped);
      if (member(identity, scoped.householdId).role !== "owner")
        throw new MonthEndReviewAuthorizationError("Only an owner can save a month-end review.");
      const intentJson = JSON.stringify({
        expectedGoalRevision: input.expectedGoalRevision,
        expectedStrategyRevision: input.expectedStrategyRevision,
        reconciliation: input.reconciliation,
      });
      return options.store.transaction(() => {
        const currentMember = member(identity, scoped.householdId);
        if (currentMember.role !== "owner")
          throw new MonthEndReviewAuthorizationError("Only an owner can save a month-end review.");
        const prior = options.store.receipt(scoped.householdId, input.requestId);
        if (prior) {
          if (
            prior.actor.issuer !== identity.issuer ||
            prior.actor.subject !== identity.subject ||
            prior.expectedRevision !== input.expectedRevision ||
            prior.intentJson !== intentJson
          )
            throw new MonthEndReviewRequestConflictError(
              "Request id already contains different month-end review data.",
            );
          return { record: prior.record, replayed: true };
        }
        const timezone = options.store.householdTimezone(scoped.householdId);
        const policy = options.store.latestGoalPolicy(scoped.householdId);
        const strategy = options.store.latestHouseholdStrategy(scoped.householdId);
        if (!timezone || !policy || !strategy)
          throw new MonthEndReviewContextError(
            "A household timezone, goal policy, and strategy are required before saving.",
          );
        if (
          policy.householdId !== scoped.householdId ||
          strategy.householdId !== scoped.householdId
        )
          throw new MonthEndReviewContextError(
            "Configured policy and strategy must belong to this household.",
          );
        if (
          policy.revision !== input.expectedGoalRevision ||
          strategy.revision !== input.expectedStrategyRevision
        )
          throw new MonthEndReviewStalePolicyError(
            "Goal policy or strategy changed; reload the month-end review.",
          );
        if (input.reconciliation.month >= monthNow(timezone, (options.now ?? (() => new Date()))()))
          throw new TypeError(
            "A month-end review can be saved only for a completed month in the household timezone.",
          );
        const review = makeReview(input, policy, strategy);
        const result = options.store.save({
          householdId: scoped.householdId,
          requestId: input.requestId,
          expectedRevision: input.expectedRevision,
          actor: { ...identity, role: "owner" },
          review,
          intentJson,
        });
        if (!result.replayed)
          options.store.insertAudit(
            scoped.householdId,
            "month-end-review.save",
            "month-end-review",
            `${scoped.householdId}:${result.record.month}:${result.record.revision}`,
            undefined,
            identity,
          );
        return result;
      });
    },
    async atRevision(request: Request, month: string, revision: number) {
      const scoped = {
        accessToken: request.accessToken,
        householdId: identifier(request.householdId, "Household id"),
      };
      await authorize(scoped);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
        throw new TypeError("Month must use YYYY-MM format.");
      return options.store.atRevision(scoped.householdId, month, revision);
    },
  });
}
