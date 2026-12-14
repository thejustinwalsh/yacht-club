import { evaluateHoldingPeriod } from "../domain/src/holding-period.ts";
import type { MortgageAssetScenarioInput } from "../domain/src/mortgage-asset-scenario-input.ts";
import {
  calculatePortfolioSaleCoverage,
  type PortfolioSaleCoverageLotInput,
  type PortfolioSaleCoverageResult,
} from "../domain/src/portfolio-sale-coverage.ts";
import type {
  InvestmentBook,
  StoredTaxAssumptions,
  StoredTaxLotMetadata,
} from "../storage/index.ts";

export type MortgageAssetCoverageContext =
  | { status: "unavailable"; reasons: readonly string[] }
  | { status: "evaluated"; coverage: PortfolioSaleCoverageResult };

/** Accept only household-scoped records supplied by the authorized application layer. */
export function prepareMortgageAssetCoverage(input: {
  householdId: string;
  scenario: MortgageAssetScenarioInput;
  book: InvestmentBook;
  metadata: readonly StoredTaxLotMetadata[];
  assumptions: readonly StoredTaxAssumptions[];
  evaluatedAt: string;
  maxQuoteAgeSeconds: number;
}): MortgageAssetCoverageContext {
  const { scenario } = input;
  if (scenario.selectedLots.length === 0)
    return { status: "unavailable", reasons: ["no-selected-lots"] };
  const reasons: string[] = [];
  const lots: PortfolioSaleCoverageLotInput[] = [];
  for (const selected of scenario.selectedLots) {
    const lot = input.book.lots.find((entry) => entry.lot.id === selected.lotId)?.lot;
    if (!lot) {
      reasons.push("lot-unavailable");
      continue;
    }
    if (lot.acquiredOn > scenario.startsOn) {
      reasons.push("valuation-before-acquisition");
      continue;
    }
    const metadata = input.metadata.find(
      (entry) =>
        entry.metadata.lotId === selected.lotId && entry.revision === selected.metadataRevision,
    );
    if (!metadata) {
      reasons.push("pinned-metadata-unavailable");
      continue;
    }
    const profile = metadata.metadata.assetTaxProfile;
    if (profile === "unknown") {
      reasons.push("unknown-asset-tax-profile");
      continue;
    }
    if (metadata.metadata.adjustedCostBasis.currency !== scenario.extraMonthlyPrincipal.currency) {
      reasons.push("currency-mismatch");
      continue;
    }
    const assumptions = input.assumptions.find(
      (entry) =>
        entry.householdId === input.householdId &&
        entry.assumptions.id === selected.taxAssumptionId &&
        entry.revision === selected.taxAssumptionRevision,
    );
    const holding = metadata.metadata.holdingPeriodEvidence;
    const evidence =
      holding &&
      assumptions &&
      holding.policyId === assumptions.assumptions.id &&
      holding.policyRevision === assumptions.revision &&
      assumptions.assumptions.sourceEvidence.some(
        (source) =>
          source.id === holding.sourceEvidenceId &&
          source.effectiveFrom <= scenario.startsOn &&
          (source.effectiveThrough === null || scenario.startsOn <= source.effectiveThrough),
      )
        ? holding
        : null;
    const quote = input.book.quotes.find((entry) => entry.id === selected.quoteId) ?? null;
    if (quote && quote.quote.unitPrice.currency !== scenario.extraMonthlyPrincipal.currency) {
      reasons.push("currency-mismatch");
      continue;
    }
    lots.push({
      lot: { ...lot, costBasis: metadata.metadata.adjustedCostBasis },
      accountId: metadata.metadata.accountId,
      quote,
      fees: selected.fees,
      assetTaxProfile: profile,
      holdingPeriod: evaluateHoldingPeriod({ asOfOn: scenario.startsOn, evidence, noticeDays: 0 })
        .status,
      assumptions: assumptions?.assumptions ?? null,
    });
  }
  if (reasons.length) return { status: "unavailable", reasons: [...new Set(reasons)] };
  return {
    status: "evaluated",
    coverage: calculatePortfolioSaleCoverage({
      saleOn: scenario.startsOn,
      lots,
      evaluatedAt: input.evaluatedAt,
      maxQuoteAgeSeconds: input.maxQuoteAgeSeconds,
    }),
  };
}
