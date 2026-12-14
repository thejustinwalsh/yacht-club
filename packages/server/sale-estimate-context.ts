import { evaluateHoldingPeriod } from "../domain/src/holding-period.ts";
import {
  calculateLotSaleEconomics,
  type LotSaleEconomicsDto,
} from "../domain/src/lot-sale-economics.ts";
import type { AssetTaxProfile } from "../domain/src/tax-lot-metadata.ts";
import { isCalendarDate } from "../domain/src/schedules.ts";
import type { MoneyDto } from "../domain/src/money.ts";
import type { FixedQuantityDto } from "../domain/src/investment-rules.ts";
import type { StoredTaxAssumptions } from "../storage/index.ts";
import type { HouseholdInvestmentBook } from "./investment-service.ts";

export type SaleEstimateBlockedReason =
  | "rule-not-found"
  | "rule-unusable"
  | "quote-unavailable"
  | "quote-stale"
  | "condition-not-met"
  | "lot-not-found"
  | "quantity-exceeds-available"
  | "currency-mismatch"
  | "sale-before-acquisition"
  | "metadata-missing"
  | "metadata-ambiguous"
  | "missing-basis"
  | "unknown-asset-tax-profile"
  | "assumptions-unavailable"
  | "assumptions-ambiguous"
  | "assumptions-mismatch";

type SaleEstimateCommon = Readonly<{
  book: HouseholdInvestmentBook;
  assumptions: readonly StoredTaxAssumptions[];
  saleOn: string;
  fees: MoneyDto | null;
}>;
export type SaleEstimateContextInput = SaleEstimateCommon &
  (
    | Readonly<{
        ruleId: string;
        expectedRuleRevision?: number;
        lotId?: string;
        quoteId?: string;
        saleQuantity?: never;
      }>
    | Readonly<{
        ruleId: null;
        expectedRuleRevision: null;
        lotId: string;
        quoteId: string;
        saleQuantity: FixedQuantityDto;
      }>
  );

export type SaleEstimateContext =
  | Readonly<{ status: "blocked"; reason: SaleEstimateBlockedReason }>
  | Readonly<{
      status: "ready";
      economics: LotSaleEconomicsDto;
      assumptions: StoredTaxAssumptions["assumptions"];
      accountId: string;
      assetTaxProfile: Exclude<AssetTaxProfile, "unknown">;
      saleOn: string;
      holdingPeriod: "short-term" | "long-term" | "unknown";
      provenance: Readonly<{
        quoteId: string;
        metadataRevision: number;
        assumptionsRevision: number;
        assumptionsId: string;
        ruleId: string | null;
        ruleRevision: number | null;
        evaluatedAt: string;
        saleOn: string;
        lotId: string;
        assetId: string;
      }>;
    }>;

/**
 * Builds the immutable, tax-aware inputs for one hypothetical lot sale.
 * This function consumes the server's evaluation snapshot and performs no I/O
 * or policy inference. It never represents a trade, approval, or transfer.
 */
export function prepareSaleEstimate(input: SaleEstimateContextInput): SaleEstimateContext {
  const explicit = input.ruleId === null;
  let selectedQuoteId: string;
  let selectedRuleId: string | null = null;
  let selectedRuleRevision: number | null = null;
  let selectedEvaluatedAt = input.book.evaluatedAt;
  let saleQuantity: FixedQuantityDto;
  let unitPrice: import("../domain/src/investment-rules.ts").UnitPriceDto;
  let lotId = explicit ? input.lotId : "";
  if (explicit) {
    const summary = input.book.lotSummaries.find((entry) => entry.lot.lot.id === input.lotId);
    if (!summary) return blocked("lot-not-found");
    if (summary.quoteId === null || summary.summary.quote === null)
      return blocked("quote-unavailable");
    if (summary.summary.freshness !== "fresh") return blocked("quote-stale");
    if (summary.quoteId !== input.quoteId) return blocked("quote-unavailable");
    const quote = input.book.book.quotes.find((entry) => entry.id === summary.quoteId);
    if (!quote) return blocked("quote-unavailable");
    selectedQuoteId = quote.id;
    saleQuantity = input.saleQuantity;
    unitPrice = quote.quote.unitPrice;
  } else {
    const evaluationMatches = input.book.ruleEvaluations.filter(
      (entry) => entry.rule.rule.id === input.ruleId,
    );
    if (evaluationMatches.length === 0) return blocked("rule-not-found");
    if (evaluationMatches.length !== 1) return blocked("rule-unusable");

    const evaluated = evaluationMatches[0];
    if (
      input.expectedRuleRevision !== undefined &&
      evaluated.rule.revision !== input.expectedRuleRevision
    )
      return blocked("rule-unusable");
    const proposal = evaluated.evaluation.proposal;
    if (proposal === null) {
      if (
        evaluated.evaluation.freshness === "stale" ||
        evaluated.evaluation.reason === "quote-stale"
      ) {
        return blocked("quote-stale");
      }
      if (
        evaluated.evaluation.freshness === "unavailable" ||
        evaluated.evaluation.reason === "quote-unavailable"
      ) {
        return blocked("quote-unavailable");
      }
      if (evaluated.evaluation.reason === "not-met" || evaluated.evaluation.status === "not-met") {
        return blocked("condition-not-met");
      }
      return blocked("rule-unusable");
    }
    if (
      evaluated.evaluation.status !== "met" ||
      evaluated.evaluation.freshness !== "fresh" ||
      evaluated.quoteId === null
    ) {
      return blocked(
        evaluated.evaluation.freshness === "stale"
          ? "quote-stale"
          : evaluated.evaluation.freshness === "unavailable" || evaluated.quoteId === null
            ? "quote-unavailable"
            : "rule-unusable",
      );
    }
    if (!isCalendarDate(input.saleOn)) return blocked("rule-unusable");

    const lot = input.book.book.lots.find((entry) => entry.lot.id === proposal.lotId);
    if (lot === undefined) return blocked("lot-not-found");
    if (
      (input.lotId !== undefined && lot.lot.id !== input.lotId) ||
      (input.quoteId !== undefined && evaluated.quoteId !== input.quoteId)
    )
      return blocked("quote-unavailable");
    selectedQuoteId = evaluated.quoteId;
    selectedRuleId = evaluated.rule.rule.id;
    selectedRuleRevision = evaluated.rule.revision;
    selectedEvaluatedAt = evaluated.evaluation.evaluatedAt;
    saleQuantity = proposal.quantity;
    unitPrice = proposal.unitPrice;
    lotId = lot.lot.id;
  }
  const lot = input.book.book.lots.find((entry) => entry.lot.id === lotId);
  if (lot === undefined) return blocked("lot-not-found");
  if (compareQuantity(saleQuantity, lot.lot.quantity) > 0)
    return blocked("quantity-exceeds-available");
  if (input.saleOn < lot.lot.acquiredOn) return blocked("sale-before-acquisition");
  const metadataMatches = input.book.book.taxLotMetadata.filter(
    (entry) => entry.metadata.lotId === lot.lot.id,
  );
  if (metadataMatches.length === 0) return blocked("metadata-missing");
  if (metadataMatches.length !== 1) return blocked("metadata-ambiguous");
  const metadata = metadataMatches[0];
  if (
    unitPrice.currency !== lot.lot.costBasis.currency ||
    metadata.metadata.adjustedCostBasis?.currency !== unitPrice.currency ||
    (input.fees !== null && input.fees.currency !== unitPrice.currency)
  )
    return blocked("currency-mismatch");
  const profile = metadata.metadata.assetTaxProfile;
  if (profile === "unknown") return blocked("unknown-asset-tax-profile");
  if (metadata.metadata.adjustedCostBasis === null) return blocked("missing-basis");

  const candidates = input.assumptions.filter(
    (stored) =>
      stored.householdId === input.book.householdId &&
      stored.assumptions.status === "approved" &&
      stored.assumptions.assetTaxProfile === profile &&
      stored.assumptions.accountIds.includes(metadata.metadata.accountId) &&
      covers(stored.assumptions.effectiveFrom, stored.assumptions.effectiveThrough, input.saleOn),
  );
  if (candidates.length === 0) return blocked("assumptions-unavailable");
  if (candidates.length > 1) return blocked("assumptions-ambiguous");
  const selected = candidates[0];
  if (selected.assumptions.assetTaxProfile !== profile) return blocked("assumptions-mismatch");

  const holdingEvidence = metadata.metadata.holdingPeriodEvidence;
  const evidence =
    holdingEvidence !== null &&
    holdingEvidence.policyId === selected.assumptions.id &&
    holdingEvidence.policyRevision === selected.revision &&
    selected.assumptions.sourceEvidence.some(
      (source) =>
        source.id === holdingEvidence.sourceEvidenceId &&
        covers(source.effectiveFrom, source.effectiveThrough, input.saleOn),
    )
      ? holdingEvidence
      : null;
  const holding = evaluateHoldingPeriod({ asOfOn: input.saleOn, evidence, noticeDays: 0 });

  const economics = calculateLotSaleEconomics({
    lotId: lot.lot.id,
    lotQuantity: lot.lot.quantity,
    saleQuantity,
    basis: metadata.metadata.adjustedCostBasis,
    unitPrice,
    fees: input.fees,
  });
  return {
    status: "ready",
    economics,
    assumptions: selected.assumptions,
    accountId: metadata.metadata.accountId,
    assetTaxProfile: profile,
    saleOn: input.saleOn,
    holdingPeriod: holding.status,
    provenance: {
      quoteId: selectedQuoteId,
      metadataRevision: metadata.revision,
      assumptionsRevision: selected.revision,
      assumptionsId: selected.assumptions.id,
      ruleId: selectedRuleId,
      ruleRevision: selectedRuleRevision,
      evaluatedAt: selectedEvaluatedAt,
      saleOn: input.saleOn,
      lotId: lot.lot.id,
      assetId: lot.lot.assetId,
    },
  };
}

function blocked(reason: SaleEstimateBlockedReason): SaleEstimateContext {
  return { status: "blocked", reason };
}

function covers(from: string, through: string | null, date: string): boolean {
  return from <= date && (through === null || date <= through);
}

function compareQuantity(left: FixedQuantityDto, right: FixedQuantityDto): number {
  const leftAtoms = BigInt(left.atoms) * 10n ** BigInt(right.scale);
  const rightAtoms = BigInt(right.atoms) * 10n ** BigInt(left.scale);
  return leftAtoms < rightAtoms ? -1 : leftAtoms > rightAtoms ? 1 : 0;
}
