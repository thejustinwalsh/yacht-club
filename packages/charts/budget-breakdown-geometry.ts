import {
  resolveStrategyPeriod,
  type AllocationBase,
  type AllocationTarget,
  type HouseholdStrategy,
  type IncomeSchedule,
  type StrategyAllocation,
} from "../domain/src/household-strategy.ts";
import type { CalendarDate } from "../domain/src/schedules.ts";
import type { MoneyDto } from "../domain/src/money.ts";
import { moneyFromDto } from "../domain/src/money.ts";
import { assertCalendarDate } from "../domain/src/schedules.ts";
import {
  composeHouseholdStrategyPreview,
  type StrategyReservedObligation,
} from "../domain/src/household-strategy-preview.ts";

export type BudgetPeriodContext = Readonly<{
  period: Readonly<{ startsOn: CalendarDate; endsOn: CalendarDate }>;
  confirmedBases: readonly AllocationBase[];
  incomeSchedules: readonly IncomeSchedule[];
  reservationInput?: Readonly<{
    availableFunds: MoneyDto;
    alreadyReserved: readonly StrategyReservedObligation[];
  }>;
}>;

export type BudgetBreakdownGroup = Readonly<{
  kind: AllocationTarget["kind"];
  label: string;
  /** Known subtotal only; consult unresolvedCount before treating it as a total. */
  minor: string;
  unresolvedCount: number;
  ruleIds: readonly string[];
}>;

export type BudgetBreakdownAllocation = Readonly<{
  allocationId: string;
  label: string;
  kind: AllocationTarget["kind"];
  targetId: string;
  funding: StrategyAllocation["funding"];
  /** Known subtotal for this allocation over the selected period. */
  minor: string;
  unresolvedCount: number;
}>;

export type BudgetRingSegment = Readonly<{
  kind: AllocationTarget["kind"];
  minor: string;
  /** Clockwise normalized turns within known cash subtotal, not unresolved total. */
  start: number;
  end: number;
}>;

export type BudgetBreakdownProjection = Readonly<{
  currency: string;
  strategyRevision: number | null;
  period: BudgetPeriodContext["period"];
  cashGroups: readonly BudgetBreakdownGroup[];
  payrollGroups: readonly BudgetBreakdownGroup[];
  /** Per-rule period totals, retained alongside grouped ring totals. */
  allocations: readonly BudgetBreakdownAllocation[];
  /** Known subtotals, never an assertion that unresolved amounts are zero. */
  cashTotal: string;
  payrollTotal: string;
  cashUnresolvedCount: number;
  payrollUnresolvedCount: number;
  unresolvedSchedule: boolean;
  ringState: "ready" | "empty" | "incomplete";
  segments: readonly BudgetRingSegment[];
}>;

const GROUPS: readonly Readonly<{ kind: AllocationTarget["kind"]; label: string }>[] = [
  { kind: "obligation", label: "Commitments" },
  { kind: "debt", label: "Debt payoff" },
  { kind: "mortgage-principal", label: "Extra principal" },
  { kind: "reserve", label: "Reserves" },
  { kind: "investment", label: "Investing" },
  { kind: "budget-category", label: "Discretionary" },
];

const RATIO_SCALE = 1_000_000_000_000n;

/** Known bills remain visible before the household saves its first budget. */
export function projectBudgetCommitments(
  currency: string,
  context: BudgetPeriodContext,
): BudgetBreakdownProjection {
  assertCalendarDate(context.period.startsOn);
  assertCalendarDate(context.period.endsOn);
  if (!/^[A-Z]{3}$/.test(currency) || context.period.endsOn < context.period.startsOn)
    throw new TypeError("Invalid budget period or currency.");
  const occurrences = new Map<string, bigint>();
  for (const entry of context.reservationInput?.alreadyReserved ?? []) {
    assertCalendarDate(entry.dueOn);
    const amount = moneyFromDto(entry.amount);
    if (amount.currency !== currency || amount.minor < 0n)
      throw new TypeError("Budget commitments must use the household currency.");
    if (entry.dueOn < context.period.startsOn || entry.dueOn > context.period.endsOn) continue;
    const key = JSON.stringify([entry.obligationId, entry.dueOn]);
    const existing = occurrences.get(key);
    if (existing !== undefined && existing !== amount.minor)
      throw new TypeError("Conflicting budget commitments.");
    occurrences.set(key, amount.minor);
  }
  const total = [...occurrences.values()].reduce((sum, minor) => sum + minor, 0n);
  const groups = GROUPS.map(({ kind, label }) => ({
    kind,
    label,
    minor: kind === "obligation" ? String(total) : "0",
    unresolvedCount: 0,
    ruleIds: [],
  }));
  return {
    currency,
    strategyRevision: null,
    period: context.period,
    cashGroups: groups,
    payrollGroups: groups.map((group) => ({ ...group, minor: "0" })),
    allocations: [],
    cashTotal: String(total),
    payrollTotal: "0",
    cashUnresolvedCount: 0,
    payrollUnresolvedCount: 0,
    unresolvedSchedule: false,
    ringState: total > 0n ? "ready" : "empty",
    segments: total > 0n ? [{ kind: "obligation", minor: String(total), start: 0, end: 1 }] : [],
  };
}

/**
 * Resolves saved policy into one explicit period. This is allocation policy,
 * not cash on hand, received payroll, posted spending, or a reviewed proposal.
 */
export function projectBudgetBreakdown(
  strategy: HouseholdStrategy,
  context: BudgetPeriodContext,
): BudgetBreakdownProjection {
  const resolved = resolveStrategyPeriod(
    strategy,
    context.period,
    context.confirmedBases,
    context.incomeSchedules,
  );
  const effectiveReservations = context.reservationInput
    ? composeHouseholdStrategyPreview({
        period: context.period,
        availableFunds: context.reservationInput.availableFunds,
        alreadyReserved: context.reservationInput.alreadyReserved.filter(
          (reservation) =>
            reservation.dueOn >= context.period.startsOn &&
            reservation.dueOn <= context.period.endsOn,
        ),
        strategy,
        confirmedBases: context.confirmedBases,
        incomeSchedules: context.incomeSchedules,
      }).reservations
    : null;
  // The domain exposes unresolved scheduling globally. Resolve isolated rules
  // to locate those omissions without maintaining another schedule algorithm.
  const missingScheduleRules = resolved.unresolvedSchedule
    ? strategy.allocations.filter(
        (rule) =>
          rule.schedule.kind === "per-paycheck" &&
          resolveStrategyPeriod(
            { ...strategy, allocations: [rule] },
            context.period,
            context.confirmedBases,
            context.incomeSchedules,
          ).unresolvedSchedule,
      )
    : [];

  const groupsFor = (
    funding: HouseholdStrategy["allocations"][number]["funding"],
  ): readonly BudgetBreakdownGroup[] =>
    GROUPS.map(({ kind, label }) => {
      const occurrences = resolved.entries.filter(
        (entry) => entry.funding === funding && entry.target.kind === kind,
      );
      const missing = missingScheduleRules.filter(
        (rule) => rule.funding === funding && rule.target.kind === kind,
      );
      const activeIds = new Set([
        ...occurrences.map((entry) => entry.allocationId),
        ...missing.map((rule) => rule.id),
      ]);
      return {
        kind,
        label,
        minor: String(
          funding === "available-cash" && kind === "obligation" && effectiveReservations !== null
            ? effectiveReservations.reduce((sum, entry) => sum + BigInt(entry.amount.minor), 0n)
            : occurrences.reduce(
                (sum, entry) => sum + (entry.amount === null ? 0n : BigInt(entry.amount.minor)),
                0n,
              ),
        ),
        unresolvedCount:
          occurrences.filter((entry) => entry.amount === null).length + missing.length,
        ruleIds: strategy.allocations
          .filter((rule) => activeIds.has(rule.id))
          .map((rule) => rule.id),
      };
    });
  const cashGroups = groupsFor("available-cash");
  const payrollGroups = groupsFor("payroll-withheld");
  const activeRuleIds = new Set([
    ...resolved.entries.map((entry) => entry.allocationId),
    ...missingScheduleRules.map((rule) => rule.id),
  ]);
  const allocations = strategy.allocations
    .filter((rule) => activeRuleIds.has(rule.id))
    .map((rule) => {
      const entries = resolved.entries.filter((entry) => entry.allocationId === rule.id);
      const unresolvedCount = entries.filter((entry) => entry.amount === null).length;
      const missingSchedule = missingScheduleRules.some((candidate) => candidate.id === rule.id);
      return {
        allocationId: rule.id,
        label:
          rule.target.kind === "budget-category"
            ? (strategy.categories?.find((category) => category.id === rule.target.id)?.label ??
              rule.label)
            : rule.label,
        kind: rule.target.kind,
        targetId: rule.target.id,
        funding: rule.funding,
        minor: String(
          entries.reduce(
            (sum, entry) => sum + (entry.amount === null ? 0n : BigInt(entry.amount.minor)),
            0n,
          ),
        ),
        unresolvedCount: unresolvedCount || (missingSchedule ? 1 : 0),
      };
    });
  const sumGroups = (groups: readonly BudgetBreakdownGroup[]) =>
    groups.reduce((sum, group) => sum + BigInt(group.minor), 0n);
  const unresolvedCount = (groups: readonly BudgetBreakdownGroup[]) =>
    groups.reduce((sum, group) => sum + group.unresolvedCount, 0);
  const cashMinor = sumGroups(cashGroups);
  const payrollMinor = sumGroups(payrollGroups);
  const cashUnresolvedCount = unresolvedCount(cashGroups);
  const payrollUnresolvedCount = unresolvedCount(payrollGroups);
  const ringState = cashUnresolvedCount > 0 ? "incomplete" : cashMinor === 0n ? "empty" : "ready";
  let cumulative = 0n;
  const ratio = (minor: bigint) => Number((minor * RATIO_SCALE) / cashMinor) / Number(RATIO_SCALE);
  const segments: readonly BudgetRingSegment[] =
    cashMinor > 0n
      ? cashGroups
          .filter((group) => BigInt(group.minor) > 0n)
          .map((group) => {
            const start = ratio(cumulative);
            cumulative += BigInt(group.minor);
            return { kind: group.kind, minor: group.minor, start, end: ratio(cumulative) };
          })
      : [];
  return {
    currency: strategy.currency,
    strategyRevision: resolved.strategyRevision,
    period: { ...context.period },
    cashGroups,
    payrollGroups,
    allocations,
    cashTotal: String(cashMinor),
    payrollTotal: String(payrollMinor),
    cashUnresolvedCount,
    payrollUnresolvedCount,
    unresolvedSchedule: resolved.unresolvedSchedule,
    ringState,
    segments,
  };
}
