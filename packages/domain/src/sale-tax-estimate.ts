import type { LotSaleEconomicsDto } from "./lot-sale-economics.ts";
import {
  parseSaveTaxAssumptionsRequest,
  type AssetTaxProfile,
  type TaxAssumptionSetDto,
  type TaxComponentAssumptionDto,
} from "./tax-assumptions.ts";
import { isCalendarDate } from "./schedules.ts";
import type { MoneyDto } from "./money.ts";

export type SaleTaxHoldingPeriod = "short-term" | "long-term" | "unknown";

export interface SaleTaxEstimateInput {
  readonly economics: LotSaleEconomicsDto;
  readonly assumptions: TaxAssumptionSetDto | null;
  readonly accountId: string;
  readonly assetTaxProfile: AssetTaxProfile;
  readonly saleOn: string;
  readonly holdingPeriod: SaleTaxHoldingPeriod;
}

export type SaleTaxEstimateBlockedReason =
  | "missing-assumptions"
  | "invalid-assumptions"
  | "assumptions-not-approved"
  | "assumptions-account-mismatch"
  | "assumptions-profile-mismatch"
  | "assumptions-not-effective"
  | "invalid-sale-date"
  | "invalid-economics"
  | "fees-unknown"
  | "basis-unknown"
  | "gain-unknown"
  | "holding-period-unknown"
  | "component-unknown"
  | "aggregate-rate-invalid";

export interface SaleTaxEstimateBlocked {
  readonly kind: "blocked";
  readonly reasons: readonly SaleTaxEstimateBlockedReason[];
}

export interface SaleTaxComponentEstimate {
  readonly id: string;
  readonly jurisdiction: string;
  readonly rateBps: number | null;
  readonly tax: MoneyDto;
  readonly rounding: "up" | "exact";
}

export interface SaleTaxEstimate {
  readonly kind: "estimated";
  readonly currency: string;
  readonly components: readonly SaleTaxComponentEstimate[];
  readonly totalTax: MoneyDto;
  readonly afterTaxProceeds: MoneyDto;
  readonly assumptionsId: string;
  readonly lossBenefitExcluded: boolean;
}

export type SaleTaxEstimateResult = SaleTaxEstimateBlocked | SaleTaxEstimate;

/** Calculates a bounded, hypothetical sale tax estimate from approved assumptions. */
export function calculateSaleTaxEstimate(input: SaleTaxEstimateInput): SaleTaxEstimateResult {
  const reasons: SaleTaxEstimateBlockedReason[] = [];
  if (!isCalendarDate(input.saleOn)) reasons.push("invalid-sale-date");

  const economics = validateEconomics(input.economics);
  if (economics === null) reasons.push("invalid-economics");
  else {
    if (economics.fees === null) reasons.push("fees-unknown");
    if (economics.allocatedBasis === null) reasons.push("basis-unknown");
    if (economics.gainAfterFees === null) reasons.push("gain-unknown");
  }

  if (input.assumptions === null) {
    reasons.push("missing-assumptions");
  } else {
    let assumptions: TaxAssumptionSetDto | null = null;
    try {
      assumptions = parseSaveTaxAssumptionsRequest({
        householdId: "tax-estimate",
        requestId: "tax-estimate",
        expectedRevision: 0,
        assumptions: input.assumptions,
      }).assumptions;
    } catch {
      reasons.push("invalid-assumptions");
    }
    if (assumptions !== null) {
      if (assumptions.status !== "approved") reasons.push("assumptions-not-approved");
      if (!assumptions.accountIds.includes(input.accountId)) reasons.push("assumptions-account-mismatch");
      if (assumptions.assetTaxProfile !== input.assetTaxProfile) reasons.push("assumptions-profile-mismatch");
      if (isCalendarDate(input.saleOn) &&
        (input.saleOn < assumptions.effectiveFrom ||
          (assumptions.effectiveThrough !== null && input.saleOn > assumptions.effectiveThrough))) {
        reasons.push("assumptions-not-effective");
      }
      if (economics !== null && economics.gainAfterFees !== null && economics.proceedsAfterFees !== null) {
        const positiveGain = economics.gainAfterFees.minor > 0n;
        const applicable = assumptions.components.filter((component) => component.treatment !== "not-applicable");
        if (applicable.some((component) => component.treatment === "unknown")) reasons.push("component-unknown");
        if (positiveGain && input.holdingPeriod === "unknown" && applicable.some((component) => component.treatment === "supported")) {
          reasons.push("holding-period-unknown");
        }
        const rates = applicable.map((component) => selectedRate(component, input.holdingPeriod));
        if (rates.some((rate) => rate === null && positiveGain)) reasons.push("holding-period-unknown");
        if (positiveGain && rates.every((rate): rate is number => rate !== null) && rates.reduce((sum, rate) => sum + rate, 0) > 10000) {
          reasons.push("aggregate-rate-invalid");
        }
      }
      if (reasons.length === 0 && economics !== null) {
        return buildEstimate(economics, assumptions, input.holdingPeriod);
      }
    }
  }
  return { kind: "blocked", reasons: unique(reasons) };
}

function buildEstimate(economics: ValidEconomics, assumptions: TaxAssumptionSetDto, holdingPeriod: SaleTaxHoldingPeriod): SaleTaxEstimate {
  const gain = economics.gainAfterFees!.minor;
  const proceeds = economics.proceedsAfterFees!.minor;
  const components: SaleTaxComponentEstimate[] = [];
  for (const component of assumptions.components) {
    const rate = component.treatment === "not-applicable" ? 0 : selectedRate(component, holdingPeriod);
    const taxMinor = gain <= 0n ? 0n : ceilRate(gain, rate);
    components.push({
      id: component.id,
      jurisdiction: component.jurisdiction,
      rateBps: rate,
      tax: { currency: economics.currency, minor: taxMinor.toString() },
      rounding: gain <= 0n || rate === null || rate === 0 || (gain * BigInt(rate)) % 10000n === 0n ? "exact" : "up",
    });
  }
  const totalMinor = components.reduce((sum, component) => sum + BigInt(component.tax.minor), 0n);
  return {
    kind: "estimated",
    currency: economics.currency,
    components,
    totalTax: { currency: economics.currency, minor: totalMinor.toString() },
    afterTaxProceeds: { currency: economics.currency, minor: (proceeds - totalMinor).toString() },
    assumptionsId: assumptions.id,
    lossBenefitExcluded: gain <= 0n,
  };
}

function selectedRate(component: TaxComponentAssumptionDto, holdingPeriod: SaleTaxHoldingPeriod): number | null {
  if (component.treatment === "not-applicable") return 0;
  if (holdingPeriod === "short-term") return component.shortTermRateBps;
  if (holdingPeriod === "long-term") return component.longTermRateBps;
  return null;
}

function ceilRate(gain: bigint, rate: number | null): bigint {
  if (rate === null) return 0n;
  const numerator = gain * BigInt(rate);
  return (numerator + 9999n) / 10000n;
}

interface ValidEconomics {
  readonly currency: string;
  readonly fees: { readonly minor: bigint } | null;
  readonly allocatedBasis: { readonly minor: bigint } | null;
  readonly proceedsAfterFees: { readonly minor: bigint } | null;
  readonly gainAfterFees: { readonly minor: bigint } | null;
}

function validateEconomics(value: LotSaleEconomicsDto): ValidEconomics | null {
  if (value === null || typeof value !== "object" || value.quantity === null || typeof value.quantity !== "object") return null;
  if (typeof value.quantity.atoms !== "string" || value.quantity.atoms.length > 60 || !/^(?:0|[1-9]\d*)$/.test(value.quantity.atoms) || value.quantity.atoms === "0" || !Number.isSafeInteger(value.quantity.scale) || value.quantity.scale < 0 || value.quantity.scale > 18) return null;
  if (!money(value.grossProceeds, true)) return null;
  const currency = value.grossProceeds.currency;
  const basis = money(value.allocatedBasis, true, currency);
  const fees = money(value.fees, true, currency);
  const proceeds = money(value.proceedsAfterFees, true, currency);
  const gain = money(value.gainAfterFees, true, currency, true);
  if (value.fees === null ? value.proceedsAfterFees !== null : fees === null || proceeds === null || proceeds.minor !== BigInt(value.grossProceeds.minor) - fees.minor) return null;
  if (value.allocatedBasis === null) {
    if (value.gainAfterFees !== null) return null;
  } else if (proceeds === null ? value.gainAfterFees !== null : gain === null || gain.minor !== proceeds.minor - basis!.minor) return null;
  return { currency, fees, allocatedBasis: basis, proceedsAfterFees: proceeds, gainAfterFees: gain };
}

function money(value: MoneyDto | null, nonnegative: boolean, currency?: string, signed = false): { readonly minor: bigint } | null {
  if (value === null) return null;
  if (typeof value !== "object") return null;
  if (typeof value.currency !== "string" || !/^[A-Z]{3}$/.test(value.currency) || (currency !== undefined && value.currency !== currency)) return null;
  if (typeof value.minor !== "string" || value.minor.length > 60 || !/^(?:0|[1-9]\d*|-[1-9]\d*)$/.test(value.minor)) return null;
  if (!signed && nonnegative && value.minor.startsWith("-")) return null;
  return { minor: BigInt(value.minor) };
}

function unique(values: readonly SaleTaxEstimateBlockedReason[]): readonly SaleTaxEstimateBlockedReason[] {
  return [...new Set(values)];
}
