/** Shared freshness ceiling for saved investment rules and notification evaluation. */
export const DEFAULT_INVESTMENT_QUOTE_MAX_AGE_SECONDS = 900;

import { moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";
import { isCalendarDate } from "./schedules.ts";

/** Exact asset quantity. `atoms / 10 ** scale` is the displayed quantity. */
export interface FixedQuantityDto {
  readonly atoms: string;
  readonly scale: number;
}

/** Exact price in currency minor units per asset unit. */
export interface UnitPriceDto {
  readonly currency: string;
  readonly minorAtoms: string;
  readonly scale: number;
}

/** One immutable acquisition lot. Cost basis is total cost, never an inferred per-unit value. */
export interface InvestmentLotDto {
  readonly id: string;
  readonly assetId: string;
  readonly acquiredOn: string;
  readonly quantity: FixedQuantityDto;
  readonly costBasis: MoneyDto;
}

/** An observed market price. It may be delayed, but is never treated as a live trade quote. */
export interface InvestmentQuoteDto {
  readonly assetId: string;
  readonly unitPrice: UnitPriceDto;
  /** RFC 3339 instant with an explicit timezone, supplied by the server or source. */
  readonly observedAt: string;
  readonly source: string;
  readonly delayed: boolean;
}

/** A persisted quote fact. `createdAt` is the trusted server receipt time. */
export interface InvestmentQuoteObservationDto {
  readonly id: string;
  readonly quote: InvestmentQuoteDto;
  readonly createdAt: string;
}

export type SellRuleDto =
  | Readonly<{
      id: string;
      lotId: string;
      kind: "price-above" | "price-below";
      threshold: UnitPriceDto;
      sellFractionBps: number;
    }>
  | Readonly<{
      id: string;
      lotId: string;
      kind: "cost-basis-multiple";
      multipleBps: number;
      sellFractionBps: number;
    }>;

export interface InvestmentRuleEvaluationInput {
  readonly rule: SellRuleDto;
  readonly lot: InvestmentLotDto;
  readonly quote?: InvestmentQuoteDto;
  /** RFC 3339 server evaluation instant with an explicit timezone. */
  readonly evaluatedAt: string;
  readonly maxAgeSeconds: number;
}

export type InvestmentQuoteFreshness = "fresh" | "unavailable" | "stale";
export type InvestmentRuleEvaluationStatus = "met" | "not-met" | "unavailable" | "stale";

export interface InvestmentRuleOperandsDto {
  readonly lotId: string;
  readonly assetId: string;
  readonly quantity: FixedQuantityDto;
  readonly costBasis: MoneyDto;
  readonly quote: InvestmentQuoteDto | null;
  readonly threshold: UnitPriceDto | null;
  readonly multipleBps: number | null;
}

/** A proposal is review material only; it is not an order, transfer, or approval. */
export interface SellProposalDto {
  readonly kind: "sell-proposal";
  readonly ruleId: string;
  readonly lotId: string;
  readonly assetId: string;
  readonly asOf: string;
  readonly source: string;
  readonly observedAt: string;
  readonly delayed: boolean;
  readonly sellFractionBps: number;
  readonly quantity: FixedQuantityDto;
  /** Maximum decimal scale supported by the generic exact-quantity contract. */
  readonly quantityScaleLimit: 18;
  /** Down means the exact fraction required more than 18 decimal places. */
  readonly quantityRounding: "exact" | "down";
  readonly unitPrice: UnitPriceDto;
  /** Gross proceeds in whole currency minor units, rounded down from fractional minor units. */
  readonly grossProceeds: MoneyDto;
  readonly grossRounding: "down";
  /** Tax and net amounts require a separately versioned tax model; never assume zero. */
  readonly taxEstimate: null;
  readonly netProceeds: null;
}

export interface InvestmentRuleEvaluationDto {
  readonly ruleId: string;
  readonly lotId: string;
  readonly assetId: string;
  readonly evaluatedAt: string;
  readonly status: InvestmentRuleEvaluationStatus;
  readonly freshness: InvestmentQuoteFreshness;
  readonly operands: InvestmentRuleOperandsDto;
  readonly proposal: SellProposalDto | null;
  readonly reason: "quote-unavailable" | "quote-stale" | "zero-quantity" | "non-positive-cost-basis" | "not-met" | "quantity-rounds-to-zero" | null;
}

export interface InvestmentLotSummaryInput {
  readonly lot: InvestmentLotDto;
  readonly quote?: InvestmentQuoteDto;
  readonly evaluatedAt: string;
  readonly maxAgeSeconds: number;
}

/** Current amounts exist only for fresh quotes; stale observations remain separately visible. */
export interface InvestmentLotSummaryDto {
  readonly lotId: string;
  readonly assetId: string;
  readonly evaluatedAt: string;
  readonly freshness: InvestmentQuoteFreshness;
  readonly quote: InvestmentQuoteDto | null;
  readonly observedMarketValue: MoneyDto | null;
  readonly currentMarketValue: MoneyDto | null;
  readonly observedUnrealizedGain: MoneyDto | null;
  readonly currentUnrealizedGain: MoneyDto | null;
  readonly rounding: "down" | null;
}

export class InvalidInvestmentRuleInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInvestmentRuleInputError";
  }
}

/** Evaluates a declarative per-lot threshold from supplied facts. It never executes a trade. */
export function evaluateSellRule(input: InvestmentRuleEvaluationInput): InvestmentRuleEvaluationDto {
  assertSellRule(input.rule);
  assertInvestmentLot(input.lot);
  assertEvaluationTime(input.evaluatedAt, input.maxAgeSeconds);
  if (input.rule.lotId !== input.lot.id) {
    throw new InvalidInvestmentRuleInputError("A sell rule must be evaluated against its scoped lot.");
  }
  if (input.quote !== undefined) {
    assertInvestmentQuote(input.quote, input.lot.assetId, moneyFromDto(input.lot.costBasis).currency);
  }

  const operands = evaluationOperands(input.rule, input.lot, input.quote);
  const freshness = quoteFreshness(input.quote, input.evaluatedAt, input.maxAgeSeconds);
  const base = {
    ruleId: input.rule.id,
    lotId: input.lot.id,
    assetId: input.lot.assetId,
    evaluatedAt: input.evaluatedAt,
    freshness,
    operands,
  } as const;
  if (input.quote === undefined) {
    return { ...base, status: "unavailable", proposal: null, reason: "quote-unavailable" };
  }
  if (freshness === "stale") {
    return { ...base, status: "stale", proposal: null, reason: "quote-stale" };
  }
  if (quantityAtoms(input.lot.quantity) === 0n) {
    return { ...base, status: "unavailable", proposal: null, reason: "zero-quantity" };
  }
  if (input.rule.kind === "cost-basis-multiple" && moneyFromDto(input.lot.costBasis).minor <= 0n) {
    return { ...base, status: "unavailable", proposal: null, reason: "non-positive-cost-basis" };
  }

  const met = ruleIsMet(input.rule, input.lot, input.quote);
  if (!met) return { ...base, status: "not-met", proposal: null, reason: "not-met" };
  const proposal = sellProposal(input.rule, input.lot, input.quote, input.evaluatedAt);
  if (proposal === null) {
    return { ...base, status: "unavailable", proposal: null, reason: "quantity-rounds-to-zero" };
  }
  return { ...base, status: "met", proposal, reason: null };
}

/** Summarizes one lot with quote provenance. A stale observation is never labeled current. */
export function summarizeInvestmentLot(input: InvestmentLotSummaryInput): InvestmentLotSummaryDto {
  assertInvestmentLot(input.lot);
  assertEvaluationTime(input.evaluatedAt, input.maxAgeSeconds);
  if (input.quote !== undefined) {
    assertInvestmentQuote(input.quote, input.lot.assetId, moneyFromDto(input.lot.costBasis).currency);
  }
  const freshness = quoteFreshness(input.quote, input.evaluatedAt, input.maxAgeSeconds);
  if (input.quote === undefined) {
    return emptySummary(input.lot, input.evaluatedAt, "unavailable");
  }
  const observedMarketValue = marketValue(input.lot.quantity, input.quote.unitPrice);
  const costBasis = moneyFromDto(input.lot.costBasis);
  const observedUnrealizedGain = costBasis.currency === observedMarketValue.currency
    ? moneyToDto({ currency: costBasis.currency, minor: observedMarketValue.minor - costBasis.minor })
    : null;
  return {
    lotId: input.lot.id,
    assetId: input.lot.assetId,
    evaluatedAt: input.evaluatedAt,
    freshness,
    quote: input.quote,
    observedMarketValue: moneyToDto(observedMarketValue),
    currentMarketValue: freshness === "fresh" ? moneyToDto(observedMarketValue) : null,
    observedUnrealizedGain,
    currentUnrealizedGain: freshness === "fresh" ? observedUnrealizedGain : null,
    rounding: "down",
  };
}

/**
 * Selects the quote fact that was newest at an explicit evaluation instant.
 * Source priority is intentionally absent: ties use trusted receipt time and
 * then a stable identifier only when both instants are exactly equal.
 */
export function selectNewestEligibleInvestmentQuote<T extends InvestmentQuoteObservationDto>(
  observations: readonly T[],
  evaluatedAt: string,
): T | undefined {
  assertTimestamp(evaluatedAt, "Evaluation time");
  const evaluatedAtNanoseconds = timestampNanoseconds(evaluatedAt);
  let newest: T | undefined;
  for (const observation of observations) {
    assertId(observation.id, "Quote observation");
    assertInvestmentQuote(observation.quote);
    assertTimestamp(observation.createdAt, "Quote receipt time");
    const observedAtNanoseconds = timestampNanoseconds(observation.quote.observedAt);
    const createdAtNanoseconds = timestampNanoseconds(observation.createdAt);
    // A quote that was observed or persisted after this as-of instant was not
    // available evidence at that instant.
    if (observedAtNanoseconds > evaluatedAtNanoseconds || createdAtNanoseconds > evaluatedAtNanoseconds) continue;
    if (newest === undefined || compareQuoteObservations(observation, newest) < 0) {
      newest = observation;
    }
  }
  return newest;
}

/** Sort order for quote choice: newest observed, newest receipt, stable ID. */
function compareQuoteObservations(left: InvestmentQuoteObservationDto, right: InvestmentQuoteObservationDto): number {
  const observedDifference = timestampNanoseconds(right.quote.observedAt) - timestampNanoseconds(left.quote.observedAt);
  if (observedDifference !== 0n) return observedDifference < 0n ? -1 : 1;
  const createdDifference = timestampNanoseconds(right.createdAt) - timestampNanoseconds(left.createdAt);
  if (createdDifference !== 0n) return createdDifference < 0n ? -1 : 1;
  return left.id.localeCompare(right.id);
}

function evaluationOperands(rule: SellRuleDto, lot: InvestmentLotDto, quote: InvestmentQuoteDto | undefined): InvestmentRuleOperandsDto {
  return {
    lotId: lot.id,
    assetId: lot.assetId,
    quantity: lot.quantity,
    costBasis: lot.costBasis,
    quote: quote ?? null,
    threshold: rule.kind === "cost-basis-multiple" ? null : rule.threshold,
    multipleBps: rule.kind === "cost-basis-multiple" ? rule.multipleBps : null,
  };
}

function sellProposal(rule: SellRuleDto, lot: InvestmentLotDto, quote: InvestmentQuoteDto, asOf: string): SellProposalDto | null {
  const proposedQuantity = fractionOfQuantity(lot.quantity, rule.sellFractionBps);
  if (proposedQuantity === null) return null;
  return {
    kind: "sell-proposal",
    ruleId: rule.id,
    lotId: lot.id,
    assetId: lot.assetId,
    asOf,
    source: quote.source,
    observedAt: quote.observedAt,
    delayed: quote.delayed,
    sellFractionBps: rule.sellFractionBps,
    quantity: proposedQuantity.quantity,
    quantityScaleLimit: 18,
    quantityRounding: proposedQuantity.rounding,
    unitPrice: quote.unitPrice,
    grossProceeds: moneyToDto(marketValue(proposedQuantity.quantity, quote.unitPrice)),
    grossRounding: "down",
    taxEstimate: null,
    netProceeds: null,
  };
}

/**
 * Preserves a fractional sell quantity exactly whenever its normalized decimal
 * form fits the shared 18-place representation. This is representation math,
 * not a broker minimum increment: broker constraints belong to a later order
 * review integration.
 */
function fractionOfQuantity(quantity: FixedQuantityDto, fractionBps: number): Readonly<{
  quantity: FixedQuantityDto;
  rounding: "exact" | "down";
}> | null {
  let atoms = quantityAtoms(quantity) * BigInt(fractionBps);
  let scale = quantity.scale + 4;
  while (scale > 0 && atoms !== 0n && atoms % 10n === 0n) {
    atoms /= 10n;
    scale -= 1;
  }
  if (scale > 18) {
    atoms /= scaleFactor(scale - 18);
    scale = 18;
    while (scale > 0 && atoms !== 0n && atoms % 10n === 0n) {
      atoms /= 10n;
      scale -= 1;
    }
    if (atoms === 0n) return null;
    return { quantity: { atoms: atoms.toString(), scale }, rounding: "down" };
  }
  if (atoms === 0n) return null;
  return { quantity: { atoms: atoms.toString(), scale }, rounding: "exact" };
}

function ruleIsMet(rule: SellRuleDto, lot: InvestmentLotDto, quote: InvestmentQuoteDto): boolean {
  if (rule.kind === "price-above") return compareUnitPrices(quote.unitPrice, rule.threshold) >= 0;
  if (rule.kind === "price-below") return compareUnitPrices(quote.unitPrice, rule.threshold) <= 0;
  if (rule.kind === "cost-basis-multiple") {
    const quoteValueAtoms = quantityAtoms(lot.quantity) * priceAtoms(quote.unitPrice) * 10_000n;
    const basisTargetAtoms = moneyFromDto(lot.costBasis).minor * BigInt(rule.multipleBps) * scaleFactor(lot.quantity.scale + quote.unitPrice.scale);
    return quoteValueAtoms >= basisTargetAtoms;
  }
  throw new InvalidInvestmentRuleInputError("Sell rule kind is invalid.");
}

function quoteFreshness(quote: InvestmentQuoteDto | undefined, evaluatedAt: string, maxAgeSeconds: number): InvestmentQuoteFreshness {
  if (quote === undefined) return "unavailable";
  const age = timestampMilliseconds(evaluatedAt) - timestampMilliseconds(quote.observedAt);
  if (age < 0) throw new InvalidInvestmentRuleInputError("A quote observed after the evaluation time is invalid.");
  return age <= maxAgeSeconds * 1_000 ? "fresh" : "stale";
}

function marketValue(quantity: FixedQuantityDto, price: UnitPriceDto): { currency: string; minor: bigint } {
  return {
    currency: price.currency,
    minor: quantityAtoms(quantity) * priceAtoms(price) / scaleFactor(quantity.scale + price.scale),
  };
}

function compareUnitPrices(left: UnitPriceDto, right: UnitPriceDto): number {
  if (left.currency !== right.currency) {
    throw new InvalidInvestmentRuleInputError("A price rule threshold must use the quote currency.");
  }
  const leftScaled = priceAtoms(left) * scaleFactor(right.scale);
  const rightScaled = priceAtoms(right) * scaleFactor(left.scale);
  return leftScaled < rightScaled ? -1 : leftScaled > rightScaled ? 1 : 0;
}

function emptySummary(lot: InvestmentLotDto, evaluatedAt: string, freshness: InvestmentQuoteFreshness): InvestmentLotSummaryDto {
  return {
    lotId: lot.id,
    assetId: lot.assetId,
    evaluatedAt,
    freshness,
    quote: null,
    observedMarketValue: null,
    currentMarketValue: null,
    observedUnrealizedGain: null,
    currentUnrealizedGain: null,
    rounding: null,
  };
}

/** Validates a serializable rule definition without evaluating or executing it. */
export function assertSellRule(rule: SellRuleDto): void {
  assertId(rule.id, "Rule");
  assertId(rule.lotId, "Rule lot");
  assertBps(rule.sellFractionBps, "Sell fraction", 1, 10_000);
  if (rule.kind === "price-above" || rule.kind === "price-below") {
    assertUnitPrice(rule.threshold);
    return;
  }
  if (rule.kind === "cost-basis-multiple") {
    assertBps(rule.multipleBps, "Cost-basis multiple", 1, 1_000_000);
    return;
  }
  throw new InvalidInvestmentRuleInputError("Sell rule kind is invalid.");
}

/** Validates immutable lot facts, including exact quantity and total cost basis. */
export function assertInvestmentLot(lot: InvestmentLotDto): void {
  assertId(lot.id, "Lot");
  assertId(lot.assetId, "Asset");
  if (!isCalendarDate(lot.acquiredOn)) throw new InvalidInvestmentRuleInputError("Lot acquisition date must be YYYY-MM-DD.");
  assertQuantity(lot.quantity);
  const basis = moneyFromDto(lot.costBasis);
  assertCurrency(basis.currency);
  if (basis.minor < 0n) throw new InvalidInvestmentRuleInputError("Lot cost basis cannot be negative.");
}

/**
 * Validates a quote observation. Supplying `expectedAssetId` additionally
 * enforces that this observation belongs to the lot being evaluated. Supplying
 * `expectedCurrency` enforces a common currency for basis and quote math.
 */
export function assertInvestmentQuote(
  quote: InvestmentQuoteDto,
  expectedAssetId?: string,
  expectedCurrency?: string,
): void {
  assertId(quote.assetId, "Quote asset");
  if (expectedAssetId !== undefined && quote.assetId !== expectedAssetId) {
    throw new InvalidInvestmentRuleInputError("A quote must match the lot asset.");
  }
  assertUnitPrice(quote.unitPrice);
  if (expectedCurrency !== undefined && quote.unitPrice.currency !== expectedCurrency) {
    throw new InvalidInvestmentRuleInputError("A quote must use the lot cost-basis currency.");
  }
  assertTimestamp(quote.observedAt, "Quote observedAt");
  if (typeof quote.source !== "string" || quote.source.trim().length === 0 || quote.source.length > 256) {
    throw new InvalidInvestmentRuleInputError("Quote source must be a non-empty bounded string.");
  }
  if (typeof quote.delayed !== "boolean") throw new InvalidInvestmentRuleInputError("Quote delayed must be boolean.");
}

function assertEvaluationTime(evaluatedAt: string, maxAgeSeconds: number): void {
  assertTimestamp(evaluatedAt, "Evaluation time");
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 0) {
    throw new InvalidInvestmentRuleInputError("Quote max age must be a non-negative safe number of seconds.");
  }
}

function assertQuantity(quantity: FixedQuantityDto): void {
  assertScale(quantity.scale, "Quantity scale");
  if (!isCanonicalNonnegativeInteger(quantity.atoms)) {
    throw new InvalidInvestmentRuleInputError("Quantity atoms must be a canonical non-negative integer string.");
  }
}

function assertUnitPrice(price: UnitPriceDto): void {
  assertCurrency(price.currency);
  assertScale(price.scale, "Price scale");
  if (!isCanonicalNonnegativeInteger(price.minorAtoms)) {
    throw new InvalidInvestmentRuleInputError("Price minor atoms must be a canonical non-negative integer string.");
  }
}

function assertScale(scale: number, label: string): void {
  if (!Number.isSafeInteger(scale) || scale < 0 || scale > 18) {
    throw new InvalidInvestmentRuleInputError(`${label} must be an integer from 0 through 18.`);
  }
}

function assertCurrency(currency: string): void {
  if (!/^[A-Z]{3}$/.test(currency)) throw new InvalidInvestmentRuleInputError("Currency must be an uppercase ISO code.");
}

function assertId(value: string, label: string): void {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 128) {
    throw new InvalidInvestmentRuleInputError(`${label} id must be a non-empty bounded string.`);
  }
}

function assertBps(value: number, label: string, minimum: number, maximum: number): void {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new InvalidInvestmentRuleInputError(`${label} must be an integer from ${minimum} through ${maximum} basis points.`);
  }
}

function quantityAtoms(quantity: FixedQuantityDto): bigint {
  return BigInt(quantity.atoms);
}

function priceAtoms(price: UnitPriceDto): bigint {
  return BigInt(price.minorAtoms);
}

function scaleFactor(scale: number): bigint {
  return 10n ** BigInt(scale);
}

function isCanonicalNonnegativeInteger(value: string): boolean {
  return /^(?:0|[1-9]\d*)$/.test(value);
}

function assertTimestamp(value: string, label: string): void {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new InvalidInvestmentRuleInputError(`${label} must be an RFC 3339 instant with an explicit timezone.`);
  }
  void timestampMilliseconds(value);
}

function timestampMilliseconds(value: string): number {
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (parts === null) throw new InvalidInvestmentRuleInputError("Timestamp must be an RFC 3339 instant with an explicit timezone.");
  const date = parts[1]!;
  const hour = Number(parts[2]);
  const minute = Number(parts[3]);
  const second = Number(parts[4]);
  const zone = parts[5]!;
  if (!isCalendarDate(date) || hour > 23 || minute > 59 || second > 59) {
    throw new InvalidInvestmentRuleInputError("Timestamp is not a real calendar instant.");
  }
  if (zone !== "Z") {
    const offsetHour = Number(zone.slice(1, 3));
    const offsetMinute = Number(zone.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) {
      throw new InvalidInvestmentRuleInputError("Timestamp timezone offset is invalid.");
    }
  }
  const parsed = Date.parse(value);
  if (!Number.isSafeInteger(parsed)) throw new InvalidInvestmentRuleInputError("Timestamp cannot be represented safely.");
  return parsed;
}

/** RFC 3339 ordering retains up to the supported nine fractional digits. */
function timestampNanoseconds(value: string): bigint {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (match === null) throw new InvalidInvestmentRuleInputError("Timestamp must be an RFC 3339 instant with an explicit timezone.");
  const wholeSecondMilliseconds = timestampMilliseconds(`${match[1]}${match[3]}`);
  const fractionalNanoseconds = BigInt((match[2] ?? "").padEnd(9, "0") || "0");
  return BigInt(wholeSecondMilliseconds) * 1_000_000n + fractionalNanoseconds;
}
