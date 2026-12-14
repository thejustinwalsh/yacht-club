import {
  eligibleSavingsReserveTargets,
  type PaycheckReviewDto,
  type PayPeriodPlanProposalDto,
} from "./paycheck-review.ts";
import { moneyFromDto } from "./money.ts";

/** The selected persisted proposal supersedes the review's original baseline. */
export function paycheckProposalBaseline(
  review: PaycheckReviewDto,
  proposal?: PayPeriodPlanProposalDto,
): PaycheckReviewDto["allocation"] {
  if (!proposal || proposal.strategyRevision === undefined) return review.allocation;
  if (
    proposal.sourceReviewId !== review.id ||
    proposal.sourceDepositEventId !== review.deposit.eventId
  )
    throw new TypeError("The paycheck proposal does not belong to this review.");
  for (const id of ["obligations", "savings", "flexible-remainder"] as const) {
    const entries = proposal.allocations.filter((item) => item.id === id);
    if (entries.length !== 1 || entries[0]!.amount.currency !== review.actualIncome.currency)
      throw new TypeError("The paycheck proposal has an invalid allocation baseline.");
  }
  const treatment = proposal.savingsTreatment;
  if (treatment !== undefined) {
    const original = moneyFromDto(treatment.originalAmount);
    const reviewedSavings = review.allocation.savings;
    if (
      reviewedSavings === null ||
      original.currency !== review.actualIncome.currency ||
      original.minor !== moneyFromDto(reviewedSavings).minor
    )
      throw new TypeError("The proposal savings treatment does not match the saved review.");
    const savedSavings = moneyFromDto(
      proposal.allocations.find((item) => item.id === "savings")!.amount,
    );
    if (treatment.kind === "separate") {
      if (savedSavings.minor !== original.minor)
        throw new TypeError("A separate savings proposal changed the review savings amount.");
    } else {
      const reserve = eligibleSavingsReserveTargets(
        reviewedSavings,
        proposal.strategyAllocations ?? [],
        proposal.period,
      ).find((item) => item.targetId === treatment.targetId);
      const budget = moneyFromDto(treatment.budgetAmount);
      if (
        savedSavings.minor !== 0n ||
        budget.currency !== original.currency ||
        !reserve ||
        moneyFromDto(reserve.amount).minor !== budget.minor
      )
        throw new TypeError("The linked reserve proposal does not match its saved target.");
    }
  }
  return {
    reserved: proposal.allocations.find((item) => item.id === "obligations")?.amount ?? null,
    savings: proposal.allocations.find((item) => item.id === "savings")?.amount ?? null,
    flexibleRemainder:
      proposal.allocations.find((item) => item.id === "flexible-remainder")?.amount ?? null,
  };
}
