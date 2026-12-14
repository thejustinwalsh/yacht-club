import {
  resolveStrategyPeriod,
  type HouseholdStrategy,
  type IncomeSchedule,
  type AllocationBase,
} from "./household-strategy.ts";
import { moneyFromDto, type MoneyDto } from "./money.ts";
import type { CalendarDate } from "./schedules.ts";
import type { MortgageExtraPrincipalEvent } from "./mortgage-projection.ts";

export type MortgageStrategyEventsResult = Readonly<{
  status: "resolved" | "unavailable";
  events: readonly MortgageExtraPrincipalEvent[];
  reasons: readonly (
    | "missing-income-schedule"
    | "missing-percentage-base"
    | "currency-mismatch"
    | "ambiguous-percentage-base"
  )[];
}>;

/** Resolves only saved mortgage-principal rules; expected deposits are never bases. */
export function resolveMortgageStrategyEvents(
  input: Readonly<{
    strategy: HouseholdStrategy;
    mortgageId: string;
    startsOn: CalendarDate;
    endsOn: CalendarDate;
    incomeSchedules: readonly IncomeSchedule[];
    confirmedBases?: readonly AllocationBase[];
    currency: string;
  }>,
): MortgageStrategyEventsResult {
  const matching = input.strategy.allocations.filter(
    (allocation) =>
      allocation.target.kind === "mortgage-principal" && allocation.target.id === input.mortgageId,
  );
  if (matching.length === 0) return { status: "resolved", events: [], reasons: [] };
  const requiredBases = new Set(
    matching.flatMap((allocation) =>
      allocation.amount.kind === "percentage" && allocation.amount.basisPoints > 0
        ? [`${allocation.amount.incomeSourceId}:${allocation.amount.basis}`]
        : [],
    ),
  );
  const seenBases = new Set<string>();
  for (const base of input.confirmedBases ?? []) {
    const key = `${base.incomeSourceId}:${base.on}:${base.basis}`;
    if (!requiredBases.has(`${base.incomeSourceId}:${base.basis}`)) continue;
    if (base.on < input.startsOn || base.on > input.endsOn) continue;
    if (seenBases.has(key))
      return { status: "unavailable", events: [], reasons: ["ambiguous-percentage-base"] };
    seenBases.add(key);
  }
  const resolved = resolveStrategyPeriod(
    { ...input.strategy, allocations: matching },
    { startsOn: input.startsOn, endsOn: input.endsOn },
    (input.confirmedBases ?? []).filter((base) => base.amount.currency === input.strategy.currency),
    input.incomeSchedules,
  );
  const reasons: Array<
    | "missing-income-schedule"
    | "missing-percentage-base"
    | "currency-mismatch"
    | "ambiguous-percentage-base"
  > = [];
  if (resolved.unresolvedSchedule) reasons.push("missing-income-schedule");
  const events: MortgageExtraPrincipalEvent[] = [];
  for (const entry of resolved.entries) {
    if (!matching.some((allocation) => allocation.id === entry.allocationId)) continue;
    if (entry.amount === null) {
      if (!reasons.includes("missing-percentage-base")) reasons.push("missing-percentage-base");
      continue;
    }
    const amount: MoneyDto = entry.amount;
    if (moneyFromDto(amount).currency !== input.currency) {
      if (!reasons.includes("currency-mismatch")) reasons.push("currency-mismatch");
      continue;
    }
    events.push({ allocationId: entry.allocationId, on: entry.on, amount });
  }
  return {
    status: reasons.length > 0 ? "unavailable" : "resolved",
    events,
    reasons,
  };
}
