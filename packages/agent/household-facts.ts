import {
  answerInvestmentSignalFact,
  type InvestmentSignalFactsAnswer,
} from "./investment-signal-facts.ts";
import type { HouseholdInvestmentBook } from "../server/investment-service.ts";
import { answerSavedMonthEndReview, type SavedMonthEndReviewFact } from "./month-end-facts.ts";
import type { SavedMonthEndReviewBook } from "../server/saved-month-end-review.ts";
import { answerBudgetFact } from "./budget-facts.ts";
import {
  answerPlanFact,
  planFactIntents,
  type PlanFactAnswer,
  type PlanFactIntent,
} from "./plan-facts.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import type { AuthorizedHouseholdPlan } from "../server/setup-service.ts";
import { appendCreditCardFacts, type CreditCardFactsAnswer } from "./credit-card-facts.ts";
import type { HouseholdCreditCardBook } from "../server/credit-card-service.ts";
import {
  answerInvestmentCoverageFact,
  type InvestmentCoverageFactsAnswer,
} from "./investment-coverage-facts.ts";
import type { SavedInvestmentCoverageBook } from "../server/saved-investment-coverage-service.ts";

export const householdFactIntents = [
  ...planFactIntents,
  "budget",
  "debt",
  "investment-coverage",
  "investment-signals",
  "month-end",
] as const;
export type HouseholdFactIntent = (typeof householdFactIntents)[number];
/** Shared read-only tool identity and intent allowlist consumed by browser Patch and MCP. */
export const householdFactToolCatalog = Object.freeze({
  name: "read_saved_plan",
  description:
    "Read a bounded fact from the authorized saved household plan. Results are a dated snapshot and do not include live prices, later purchases, or plan writes.",
  intents: householdFactIntents,
});
export type BudgetFactAnswer = Readonly<{
  text: string;
  source: Readonly<{ kind: "household-strategy"; strategyRevision: number | null }>;
}>;
export type HouseholdFactAnswer =
  | PlanFactAnswer
  | BudgetFactAnswer
  | CreditCardFactsAnswer
  | InvestmentSignalFactsAnswer
  | InvestmentCoverageFactsAnswer
  | Readonly<{ text: string; source: SavedMonthEndReviewFact["source"] }>;

export function parseHouseholdFactIntent(value: unknown): HouseholdFactIntent | null {
  return typeof value === "string" && householdFactIntents.includes(value as HouseholdFactIntent)
    ? (value as HouseholdFactIntent)
    : null;
}

/** Dispatches all bounded read facts used by browser Patch, agents, and MCP. */
export function answerHouseholdFact(
  authorizedPlan: AuthorizedHouseholdPlan,
  intent: HouseholdFactIntent,
  strategy: HouseholdStrategy | null = null,
  creditCards: HouseholdCreditCardBook | null = null,
  investmentCoverage: SavedInvestmentCoverageBook | null = null,
  monthEnd: SavedMonthEndReviewBook | null = null,
  investments: HouseholdInvestmentBook | null = null,
): HouseholdFactAnswer {
  if (intent === "investment-signals") {
    if (investments && investments.householdId !== authorizedPlan.householdId)
      throw new Error("Investment signals scope does not match the authorized plan.");
    return answerInvestmentSignalFact(investments);
  }
  if (intent === "month-end") {
    if (
      monthEnd &&
      (monthEnd.householdId !== authorizedPlan.householdId ||
        (monthEnd.record && monthEnd.record.householdId !== authorizedPlan.householdId))
    )
      throw new Error("Month-end review scope does not match the authorized plan.");
    const fact = answerSavedMonthEndReview(monthEnd?.record ?? null);
    if (monthEnd?.status === "unavailable")
      return {
        text: "The latest completed month-end review cannot be selected until the household timezone is configured.",
        source: { ...fact.source, unavailableReasons: ["household-timezone-unavailable"] },
      };
    return { text: fact.message, source: fact.source };
  }
  if (intent === "investment-coverage") {
    if (strategy !== null && strategy.householdId !== authorizedPlan.householdId) {
      throw new Error("Household strategy scope does not match the authorized plan.");
    }
    if (investmentCoverage !== null) {
      if (investmentCoverage.householdId !== authorizedPlan.householdId) {
        throw new Error("Investment-coverage book scope does not match the authorized plan.");
      }
      if (
        investmentCoverage.snapshot !== null &&
        investmentCoverage.snapshot.householdId !== authorizedPlan.householdId
      ) {
        throw new Error("Investment-coverage strategy scope does not match the authorized plan.");
      }
      if (
        investmentCoverage.snapshot !== null &&
        strategy !== null &&
        investmentCoverage.snapshot.revision !== strategy.revision
      ) {
        throw new Error("Investment-coverage snapshot does not match the supplied strategy.");
      }
      if (
        strategy !== null &&
        investmentCoverage.result.provenance.strategyRevision !== null &&
        investmentCoverage.result.provenance.strategyRevision !== strategy.revision
      ) {
        throw new Error(
          "Investment-coverage strategy revision does not match the supplied strategy.",
        );
      }
      if (
        investmentCoverage.snapshot !== null &&
        investmentCoverage.result.provenance.strategyRevision !== null &&
        investmentCoverage.result.provenance.strategyRevision !==
          investmentCoverage.snapshot.revision
      ) {
        throw new Error("Investment-coverage strategy revision does not match the saved strategy.");
      }
    }
    return answerInvestmentCoverageFact(investmentCoverage);
  }
  if (intent === "budget" || intent === "debt") {
    if (strategy !== null && strategy.householdId !== authorizedPlan.householdId) {
      throw new Error("Household strategy scope does not match the authorized plan.");
    }
    const budgetAnswer = answerBudgetFact(strategy, intent);
    if (intent !== "debt" || creditCards === null || creditCards.cards.length === 0)
      return budgetAnswer;
    if (creditCards.householdId !== authorizedPlan.householdId) {
      throw new Error("Credit-card book scope does not match the authorized plan.");
    }
    if (strategy !== null && creditCards.strategyRevision !== strategy.revision) {
      throw new Error("Credit-card projection strategy revision does not match the saved budget.");
    }
    return appendCreditCardFacts(budgetAnswer.text, creditCards);
  }
  if (intent === "summary" && strategy !== null) {
    if (strategy.householdId !== authorizedPlan.householdId) {
      throw new Error("Household strategy scope does not match the authorized plan.");
    }
    if (authorizedPlan.plan === null && strategy.allocations.length > 0) {
      const budget = answerBudgetFact(strategy, "budget");
      return {
        text: `${budget.text} Available spending is not available yet; it needs current funds, a pay schedule, and confirmed commitments.`,
        source: budget.source,
      };
    }
  }
  const fact = answerPlanFact(authorizedPlan, intent);
  const current = authorizedPlan.currentAllocation;
  if (
    intent === "summary" &&
    authorizedPlan.plan !== null &&
    current?.review.status === "completed" &&
    strategy !== null &&
    current.proposal.strategyRevision !== strategy.revision
  ) {
    return {
      ...fact,
      text: `Your saved budget has changed. Review the budget changes for your paychecks before treating these amounts as your updated plan. ${fact.text}`,
    };
  }
  return fact;
}

export function isPlanFactIntent(intent: HouseholdFactIntent): intent is PlanFactIntent {
  return (
    intent !== "budget" &&
    intent !== "debt" &&
    intent !== "investment-coverage" &&
    intent !== "investment-signals" &&
    intent !== "month-end"
  );
}
