import { moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";
import { assertCalendarDate, type CalendarDate } from "./schedules.ts";

export type MonthEndCoverage = "complete" | "incomplete";
export interface MonthEndEvidenceReference {
  readonly sourceId: string;
  readonly revision: number;
  readonly provenance: string;
}

/** Cash is a verified point-in-time balance; it is never inferred from cash flows. */
export interface MonthEndCashEvidence {
  readonly status: "verified";
  readonly month: string;
  readonly closingOn: CalendarDate;
  readonly closingCash: MoneyDto;
  readonly closingCashSource: string;
  readonly obligations: MoneyDto;
  readonly obligationsSource: string;
  /** Full required reserve balance, not merely its remaining shortfall. */
  readonly requiredReserveBalance: MoneyDto;
  readonly reserveSource: string;
  /** Cash already assigned to goals and therefore unavailable for a new proposal. */
  readonly existingEarmarks: MoneyDto;
  readonly earmarksSource: string;
  readonly references: Readonly<{
    cashAccounts: MonthEndEvidenceReference;
    obligations: MonthEndEvidenceReference;
    reserves: MonthEndEvidenceReference;
    earmarks: MonthEndEvidenceReference;
  }>;
  readonly coverage: Readonly<{
    cashAccounts: MonthEndCoverage;
    obligations: MonthEndCoverage;
    reserves: MonthEndCoverage;
    earmarks: MonthEndCoverage;
  }>;
  readonly reconciliationFlags: readonly Readonly<{
    readonly id: string;
    readonly resolved: boolean;
  }>[];
}

export interface MonthEndGoalTarget {
  readonly id: string;
  /** Saved display name; older immutable reviews may not contain it. */
  readonly label?: string;
  readonly priority: number;
  readonly target: MoneyDto;
  readonly funded: MoneyDto;
  readonly source: string;
  readonly reference: MonthEndEvidenceReference;
}

export interface MonthEndSurplusProposalInput {
  readonly reviewId: string;
  readonly evidence: MonthEndCashEvidence;
  readonly goals: readonly MonthEndGoalTarget[];
}

export type MonthEndUnavailableReason =
  | "cash-accounts-incomplete"
  | "obligations-incomplete"
  | "reserves-incomplete"
  | "earmarks-incomplete"
  | "ambiguous-goal-priority"
  | `unresolved-reconciliation:${string}`;

export interface MonthEndProposedAllocation {
  readonly goalId: string;
  readonly priority: number;
  readonly amount: MoneyDto;
  readonly status: "proposed";
}

export type MonthEndReviewResult =
  | Readonly<{
      status: "unavailable";
      reviewId: string;
      month: string;
      reasons: readonly MonthEndUnavailableReason[];
    }>
  | Readonly<{
      status: "ready";
      reviewId: string;
      month: string;
      closingOn: CalendarDate;
      closingCash: MoneyDto;
      protected: Readonly<{
        obligations: MoneyDto;
        requiredReserveBalance: MoneyDto;
        existingEarmarks: MoneyDto;
        total: MoneyDto;
      }>;
      protectedCashShortfall: MoneyDto;
      surplus: MoneyDto;
      allocations: readonly MonthEndProposedAllocation[];
      remainder: MoneyDto;
      statusOfAllocations: "proposed";
    }>;

export class InvalidMonthEndReviewError extends Error {
  override name = "InvalidMonthEndReviewError";
}

/** Creates an exact month-end proposal from complete, reconciled closing evidence. */
export function createMonthEndSurplusProposal(
  input: MonthEndSurplusProposalInput,
): MonthEndReviewResult {
  assertId(input.reviewId, "Review");
  const evidence = input.evidence;
  if (evidence.status !== "verified")
    throw new InvalidMonthEndReviewError("Closing cash must be verified.");
  const end = monthEnd(evidence.month);
  try {
    assertCalendarDate(evidence.closingOn);
  } catch {
    throw new InvalidMonthEndReviewError("Closing date is invalid.");
  }
  if (evidence.closingOn !== end)
    throw new InvalidMonthEndReviewError(
      "Closing date must be the final date of the stated month.",
    );

  const currency = validateMoney(evidence.closingCash, "Closing cash");
  validateMoney(evidence.obligations, "Obligations", currency);
  validateMoney(evidence.requiredReserveBalance, "Required reserve balance", currency);
  validateMoney(evidence.existingEarmarks, "Existing earmarks", currency);
  for (const [value, label] of [
    [evidence.closingCashSource, "Closing cash source"],
    [evidence.obligationsSource, "Obligations source"],
    [evidence.reserveSource, "Reserve source"],
    [evidence.earmarksSource, "Earmarks source"],
  ] as const)
    assertText(value, label);
  for (const [reference, label] of [
    [evidence.references?.cashAccounts, "Cash accounts"],
    [evidence.references?.obligations, "Obligations"],
    [evidence.references?.reserves, "Reserves"],
    [evidence.references?.earmarks, "Earmarks"],
  ] as const)
    validateReference(reference, label);

  const reasons: MonthEndUnavailableReason[] = [];
  for (const key of ["cashAccounts", "obligations", "reserves", "earmarks"] as const) {
    const state = evidence.coverage?.[key];
    if (state !== "complete" && state !== "incomplete")
      throw new InvalidMonthEndReviewError(`Coverage state for ${key} is invalid.`);
    if (state === "incomplete") {
      const reason: Record<typeof key, MonthEndUnavailableReason> = {
        cashAccounts: "cash-accounts-incomplete",
        obligations: "obligations-incomplete",
        reserves: "reserves-incomplete",
        earmarks: "earmarks-incomplete",
      };
      reasons.push(reason[key]);
    }
  }
  if (!Array.isArray(evidence.reconciliationFlags))
    throw new InvalidMonthEndReviewError("Reconciliation flags must be an array.");
  const flagIds = new Set<string>();
  for (const flag of evidence.reconciliationFlags) {
    assertId(flag.id, "Reconciliation flag");
    if (flagIds.has(flag.id))
      throw new InvalidMonthEndReviewError("Reconciliation flag identifiers must be unique.");
    flagIds.add(flag.id);
    if (typeof flag.resolved !== "boolean")
      throw new InvalidMonthEndReviewError("Reconciliation flag state is invalid.");
    if (!flag.resolved) reasons.push(`unresolved-reconciliation:${flag.id}`);
  }

  if (!Array.isArray(input.goals)) throw new InvalidMonthEndReviewError("Goals must be an array.");
  const goalIds = new Set<string>();
  for (const goal of input.goals) {
    assertId(goal.id, "Goal");
    if (goal.label !== undefined) assertText(goal.label, "Goal label");
    if (goalIds.has(goal.id))
      throw new InvalidMonthEndReviewError("Goal identifiers must be unique.");
    goalIds.add(goal.id);
    if (!Number.isSafeInteger(goal.priority) || goal.priority < 1)
      throw new InvalidMonthEndReviewError("Goal priority must be a positive safe integer.");
    validateMoney(goal.target, "Goal target", currency);
    validateMoney(goal.funded, "Goal funded amount", currency);
    assertText(goal.source, "Goal source");
    validateReference(goal.reference, "Goal");
  }
  const priorityGroups = new Map<number, { gap: bigint; count: number }>();
  for (const goal of input.goals) {
    const gap = moneyFromDto(goal.target).minor - moneyFromDto(goal.funded).minor;
    if (gap > 0n) {
      const group = priorityGroups.get(goal.priority) ?? { gap: 0n, count: 0 };
      priorityGroups.set(goal.priority, { gap: group.gap + gap, count: group.count + 1 });
    }
  }
  let prioritySurplus =
    moneyFromDto(evidence.closingCash).minor -
    moneyFromDto(evidence.obligations).minor -
    moneyFromDto(evidence.requiredReserveBalance).minor -
    moneyFromDto(evidence.existingEarmarks).minor;
  if (prioritySurplus < 0n) prioritySurplus = 0n;
  for (const priority of [...priorityGroups.keys()].sort((left, right) => left - right)) {
    const group = priorityGroups.get(priority)!;
    if (group.count > 1 && prioritySurplus > 0n && prioritySurplus < group.gap) {
      reasons.push("ambiguous-goal-priority");
      break;
    }
    prioritySurplus = prioritySurplus > group.gap ? prioritySurplus - group.gap : 0n;
  }
  if (reasons.length > 0)
    return { status: "unavailable", reviewId: input.reviewId, month: evidence.month, reasons };

  const closingCash = moneyFromDto(evidence.closingCash);
  const obligations = moneyFromDto(evidence.obligations);
  const reserve = moneyFromDto(evidence.requiredReserveBalance);
  const earmarks = moneyFromDto(evidence.existingEarmarks);
  const protectedMinor = obligations.minor + reserve.minor + earmarks.minor;
  const surplusMinor = closingCash.minor > protectedMinor ? closingCash.minor - protectedMinor : 0n;
  const protectedShortfall =
    protectedMinor > closingCash.minor ? protectedMinor - closingCash.minor : 0n;
  let remaining = surplusMinor;
  const allocations: MonthEndProposedAllocation[] = [];
  for (const goal of [...input.goals].sort(
    (left, right) => left.priority - right.priority || left.id.localeCompare(right.id),
  )) {
    const gap = moneyFromDto(goal.target).minor - moneyFromDto(goal.funded).minor;
    const amount = gap > 0n && remaining > 0n ? (gap < remaining ? gap : remaining) : 0n;
    if (amount > 0n) {
      allocations.push({
        goalId: goal.id,
        priority: goal.priority,
        amount: moneyToDto({ currency, minor: amount }),
        status: "proposed",
      });
      remaining -= amount;
    }
  }
  return {
    status: "ready",
    reviewId: input.reviewId,
    month: evidence.month,
    closingOn: evidence.closingOn,
    closingCash: evidence.closingCash,
    protected: {
      obligations: evidence.obligations,
      requiredReserveBalance: evidence.requiredReserveBalance,
      existingEarmarks: evidence.existingEarmarks,
      total: moneyToDto({ currency, minor: protectedMinor }),
    },
    protectedCashShortfall: moneyToDto({ currency, minor: protectedShortfall }),
    surplus: moneyToDto({ currency, minor: surplusMinor }),
    allocations,
    remainder: moneyToDto({ currency, minor: remaining }),
    statusOfAllocations: "proposed",
  };
}

function monthEnd(month: string): CalendarDate {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) throw new InvalidMonthEndReviewError("Month must use YYYY-MM format.");
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (year < 1 || monthNumber < 1 || monthNumber > 12)
    throw new InvalidMonthEndReviewError("Month is invalid.");
  const date = `${match[1]}-${match[2]}-${String(daysInMonth(year, monthNumber)).padStart(2, "0")}`;
  assertCalendarDate(date);
  return date;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}
function validateMoney(value: MoneyDto, label: string, expected?: string): string {
  if (
    !value ||
    typeof value.currency !== "string" ||
    !/^[A-Z]{3}$/.test(value.currency) ||
    typeof value.minor !== "string"
  )
    throw new InvalidMonthEndReviewError(`${label} is invalid.`);
  try {
    const amount = moneyFromDto(value);
    if (amount.minor < 0n) throw new Error("negative");
    if (expected !== undefined && value.currency !== expected) throw new Error("currency");
  } catch {
    throw new InvalidMonthEndReviewError(
      `${label} must be nonnegative canonical money in ${expected ?? "a valid currency"}.`,
    );
  }
  return value.currency;
}
function validateReference(value: MonthEndEvidenceReference, label: string): void {
  if (!value || typeof value !== "object")
    throw new InvalidMonthEndReviewError(`${label} source reference is required.`);
  assertId(value.sourceId, `${label} source`);
  if (!Number.isSafeInteger(value.revision) || value.revision < 1)
    throw new InvalidMonthEndReviewError(
      `${label} source revision must be a positive safe integer.`,
    );
  assertText(value.provenance, `${label} provenance`);
}
function assertId(value: unknown, label: string): asserts value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 128 ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new InvalidMonthEndReviewError(`${label} identifier is invalid.`);
}
function assertText(value: unknown, label: string): asserts value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 512 ||
    value.trim() !== value
  )
    throw new InvalidMonthEndReviewError(`${label} is invalid.`);
}
