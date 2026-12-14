import type { BudgetSchedule, HouseholdStrategy } from "../domain/src/household-strategy.ts";
import { validateHouseholdStrategy } from "../domain/src/household-strategy.ts";
import { formatMoneyValue } from "../ui/money-input.ts";

function scheduleWords(schedule: BudgetSchedule): string {
  switch (schedule.kind) {
    case "weekly":
      return `weekly, anchored on ${schedule.anchorOn}`;
    case "fortnightly":
      return `every two weeks, anchored on ${schedule.anchorOn}`;
    case "monthly":
      return schedule.day.policy === "last-day"
        ? "on the last day of each month"
        : `on day ${schedule.day.day} of each month`;
    case "semimonthly":
      return `twice monthly, on ${schedule.firstDay.policy === "last-day" ? "the last day" : `day ${schedule.firstDay.day}`} and ${schedule.secondDay.policy === "last-day" ? "the last day" : `day ${schedule.secondDay.day}`}`;
    case "irregular":
      return `on ${schedule.expectedOn.join(", ")}`;
    case "per-paycheck":
      return "per paycheck";
  }
}

/** Deterministic narration of an already-authorized snapshot; no inference call. */
export function answerBudgetFact(snapshot: HouseholdStrategy | null, intent: "budget" | "debt") {
  if (snapshot) validateHouseholdStrategy(snapshot);
  const rules =
    snapshot?.allocations.filter((rule) => intent !== "debt" || rule.target.kind === "debt") ?? [];
  const text =
    rules.length === 0
      ? intent === "debt"
        ? "There are no credit-card payoff amounts in your saved budget yet. Add a payment for each card in Budget so we can follow your debt plan."
        : "Your budget does not have saved allocations yet. Start with your commitments, card payments, extra mortgage principal, reserves, and investing."
      : rules
          .map((rule) => {
            const amount =
              rule.amount.kind === "fixed"
                ? formatMoneyValue(rule.amount.amount)
                : `${rule.amount.basisPoints / 100}% of ${rule.amount.basis === "gross-pay" ? "gross pay" : "confirmed net pay"}`;
            return `${rule.label}: ${amount} ${scheduleWords(rule.schedule)}, starting ${rule.startsOn}${rule.endsOn ? ` through ${rule.endsOn}` : ""}${rule.funding === "payroll-withheld" ? ", withheld through payroll" : ""}.`;
          })
          .join(" ");
  return {
    text,
    source: { kind: "household-strategy" as const, strategyRevision: snapshot?.revision ?? null },
  };
}
