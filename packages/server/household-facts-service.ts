import type { SavedMonthEndReviewBook } from "./saved-month-end-review.ts";
import { answerHouseholdFact, type HouseholdFactIntent } from "../agent/household-facts.ts";
import type { createSetupService } from "./setup-service.ts";
import type { createHouseholdStrategyService } from "./household-strategy-service.ts";
import type { createCreditCardService } from "./credit-card-service.ts";
import type { createSavedInvestmentCoverageService } from "./saved-investment-coverage-service.ts";
import type { createInvestmentService } from "./investment-service.ts";

/** Browser transports share this bounded reader; every backing service authorizes the request. */
export function createHouseholdFactsService(options: {
  plan: Pick<ReturnType<typeof createSetupService>, "getPlan">;
  strategy: Pick<ReturnType<typeof createHouseholdStrategyService>, "getSnapshot">;
  cards: Pick<ReturnType<typeof createCreditCardService>, "getBook">;
  monthEnd?: { read(householdId: string): SavedMonthEndReviewBook };
  coverage: Pick<ReturnType<typeof createSavedInvestmentCoverageService>, "getBook">;
  investments?: Pick<ReturnType<typeof createInvestmentService>, "getBook">;
}) {
  return {
    async read(
      request: { householdId: string; accessToken: string },
      intents: readonly HouseholdFactIntent[],
    ) {
      const input = { householdId: request.householdId, accessToken: request.accessToken };
      const topics = [...intents];
      await options.plan.getPlan(input);
      const [strategy, cards, coverage, investments] = await Promise.all([
        topics.some(
          (topic) =>
            topic === "summary" ||
            topic === "budget" ||
            topic === "debt" ||
            topic === "investment-coverage",
        )
          ? options.strategy.getSnapshot(input)
          : null,
        topics.includes("debt") ? options.cards.getBook(input) : null,
        topics.includes("investment-coverage") ? options.coverage.getBook(input) : null,
        topics.includes("investment-signals") ? options.investments?.getBook(input) : null,
      ]);
      const monthEnd = topics.includes("month-end")
        ? (options.monthEnd?.read(input.householdId) ?? null)
        : null;
      // Recheck session authorization after asynchronous evidence reads.
      const plan = await options.plan.getPlan(input);
      if (investments && investments.householdId !== input.householdId) {
        throw new Error("Investment book scope does not match the authorized household.");
      }
      return topics.map((intent) =>
        answerHouseholdFact(
          plan,
          intent,
          strategy?.snapshot ?? null,
          cards,
          coverage,
          monthEnd,
          investments ?? null,
        ),
      );
    },
  };
}
