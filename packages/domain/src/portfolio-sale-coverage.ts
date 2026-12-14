import type { MoneyDto } from "./money.ts";
import { calculateLotSaleEconomics, type LotSaleEconomicsDto } from "./lot-sale-economics.ts";
import {
  calculateSaleTaxEstimate,
  type SaleTaxEstimateBlockedReason,
  type SaleTaxEstimate,
  type SaleTaxHoldingPeriod,
} from "./sale-tax-estimate.ts";
import type { TaxAssumptionSetDto, AssetTaxProfile } from "./tax-assumptions.ts";
import type { InvestmentLotDto, InvestmentQuoteObservationDto } from "./investment-rules.ts";
import { summarizeInvestmentLot } from "./investment-rules.ts";

export interface PortfolioSaleCoverageLotInput {
  readonly lot: InvestmentLotDto;
  readonly accountId: string;
  readonly quote: InvestmentQuoteObservationDto | null;
  readonly fees: MoneyDto | null;
  readonly assetTaxProfile: AssetTaxProfile;
  readonly holdingPeriod: SaleTaxHoldingPeriod;
  readonly assumptions: TaxAssumptionSetDto | null;
}

export interface PortfolioSaleCoverageInput {
  readonly saleOn: string;
  readonly lots: readonly PortfolioSaleCoverageLotInput[];
  /** Trusted valuation-layer time and freshness policy. */
  readonly evaluatedAt: string;
  readonly maxQuoteAgeSeconds: number;
}

export interface PortfolioSaleCoverageProvenance {
  readonly assumptionsIds: readonly string[];
  readonly saleOn: string;
  readonly evaluatedAt: string;
  readonly quoteIds: readonly string[];
  readonly quoteObservedAt: readonly string[];
}

export interface PortfolioSaleCoverageLotEstimate {
  readonly lotId: string;
  readonly accountId: string;
  readonly economics: LotSaleEconomicsDto;
  readonly tax: SaleTaxEstimate;
  readonly quoteId: string;
  readonly quoteSource: string;
  readonly quoteObservedAt: string;
}

export interface PortfolioSaleCoverageLotBlocked {
  readonly lotId: string;
  readonly reasons: readonly PortfolioSaleCoverageBlockedReason[];
}

export type PortfolioSaleCoverageBlockedReason =
  | SaleTaxEstimateBlockedReason
  | "quote-unavailable"
  | "quote-stale"
  | "quote-invalid"
  | "invalid-selection";

export type PortfolioSaleCoverageResult =
  | Readonly<{
      readonly kind: "blocked";
      readonly lots: readonly PortfolioSaleCoverageLotBlocked[];
      readonly provenance: PortfolioSaleCoverageProvenance;
    }>
  | Readonly<{
      readonly kind: "estimated";
      readonly currency: string;
      readonly grossProceeds: MoneyDto;
      readonly fees: MoneyDto;
      readonly totalTax: MoneyDto;
      readonly netProceeds: MoneyDto;
      readonly lots: readonly PortfolioSaleCoverageLotEstimate[];
      readonly provenance: PortfolioSaleCoverageProvenance;
    }>;

export class InvalidPortfolioSaleCoverageInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPortfolioSaleCoverageInputError";
  }
}

/**
 * Aggregates hypothetical full-lot sale proceeds only when every selected lot
 * has server-validated quote freshness, explicit fees, basis and usable tax evidence.
 * It never infers tax rates, loss benefits, retirement treatment or reserves.
 */
export function calculatePortfolioSaleCoverage(
  input: PortfolioSaleCoverageInput,
): PortfolioSaleCoverageResult {
  if (!Array.isArray(input.lots) || input.lots.length === 0) {
    throw new InvalidPortfolioSaleCoverageInputError("At least one lot is required.");
  }
  const seen = new Set<string>();
  for (const entry of input.lots) {
    if (seen.has(entry.lot.id)) {
      throw new InvalidPortfolioSaleCoverageInputError(`Duplicate lot id ${entry.lot.id}.`);
    }
    seen.add(entry.lot.id);
  }

  const provenance = {
    assumptionsIds: input.lots
      .map((entry) => entry.assumptions?.id)
      .filter((id): id is string => id !== undefined),
    saleOn: input.saleOn,
    evaluatedAt: input.evaluatedAt,
    quoteIds: input.lots.flatMap((entry) => (entry.quote ? [entry.quote.id] : [])),
    quoteObservedAt: input.lots.flatMap((entry) =>
      entry.quote ? [entry.quote.quote.observedAt] : [],
    ),
  } as const;
  const currencies = new Set(
    input.lots.flatMap((entry) => (entry.quote ? [entry.quote.quote.unitPrice.currency] : [])),
  );
  if (currencies.size > 1) {
    throw new InvalidPortfolioSaleCoverageInputError("Selected lots must use one quote currency.");
  }

  const blocked: PortfolioSaleCoverageLotBlocked[] = [];
  const estimates: PortfolioSaleCoverageLotEstimate[] = [];
  for (const entry of input.lots) {
    const reasons: PortfolioSaleCoverageBlockedReason[] = [];
    let quoteFresh = false;
    if (entry.quote === null) reasons.push("quote-unavailable");
    if (entry.quote !== null) {
      try {
        if (
          typeof entry.quote.id !== "string" ||
          entry.quote.id.length === 0 ||
          typeof entry.quote.createdAt !== "string" ||
          !Number.isFinite(new Date(entry.quote.createdAt).getTime()) ||
          typeof entry.quote.quote.source !== "string" ||
          entry.quote.quote.source.length === 0
        ) {
          throw new Error("Invalid quote observation.");
        }
        const summary = summarizeInvestmentLot({
          lot: entry.lot,
          quote: entry.quote.quote,
          evaluatedAt: input.evaluatedAt,
          maxAgeSeconds: input.maxQuoteAgeSeconds,
        });
        quoteFresh = summary.freshness === "fresh";
        if (!quoteFresh) reasons.push("quote-stale");
      } catch {
        reasons.push("quote-invalid");
      }
    }
    let economics: LotSaleEconomicsDto | null = null;
    if (reasons.length === 0 && quoteFresh && entry.quote !== null) {
      try {
        economics = calculateLotSaleEconomics({
          lotId: entry.lot.id,
          lotQuantity: entry.lot.quantity,
          saleQuantity: entry.lot.quantity,
          basis: entry.lot.costBasis,
          unitPrice: entry.quote.quote.unitPrice,
          fees: entry.fees,
        });
      } catch {
        reasons.push("invalid-selection");
      }
    }
    const tax =
      economics === null
        ? null
        : calculateSaleTaxEstimate({
            economics,
            assumptions: entry.assumptions,
            accountId: entry.accountId,
            assetTaxProfile: entry.assetTaxProfile,
            saleOn: input.saleOn,
            holdingPeriod: entry.holdingPeriod,
          });
    if (tax?.kind === "blocked") reasons.push(...tax.reasons);
    if (reasons.length > 0) {
      blocked.push({ lotId: entry.lot.id, reasons: unique(reasons) });
    } else if (economics !== null && tax?.kind === "estimated") {
      estimates.push({
        lotId: entry.lot.id,
        accountId: entry.accountId,
        economics,
        tax,
        quoteId: entry.quote.id,
        quoteSource: entry.quote.quote.source,
        quoteObservedAt: entry.quote.quote.observedAt,
      });
    }
  }
  if (blocked.length > 0) return { kind: "blocked", lots: blocked, provenance };

  const currency = currencies.values().next().value;
  if (typeof currency !== "string" || estimates.length !== input.lots.length) {
    throw new InvalidPortfolioSaleCoverageInputError(
      "Portfolio sale coverage did not produce every lot.",
    );
  }
  return {
    kind: "estimated",
    currency,
    grossProceeds: sum(
      estimates.map((entry) => entry.economics.grossProceeds),
      currency,
    ),
    fees: sum(
      estimates.map((entry) => entry.economics.fees!),
      currency,
    ),
    totalTax: sum(
      estimates.map((entry) => entry.tax.totalTax),
      currency,
    ),
    netProceeds: sum(
      estimates.map((entry) => entry.tax.afterTaxProceeds),
      currency,
    ),
    lots: estimates,
    provenance,
  };
}

function sum(values: readonly MoneyDto[], currency: string): MoneyDto {
  return {
    currency,
    minor: values.reduce((total, value) => total + BigInt(value.minor), 0n).toString(),
  };
}

function unique(
  values: readonly PortfolioSaleCoverageBlockedReason[],
): readonly PortfolioSaleCoverageBlockedReason[] {
  return [...new Set(values)];
}
