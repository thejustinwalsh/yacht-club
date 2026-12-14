import { assertSameCurrency, type Money, type MoneyDto } from "./money.ts";
import type { FixedQuantityDto, UnitPriceDto } from "./investment-rules.ts";

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_INTEGER_DIGITS = 60;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const CURRENCY = /^[A-Z]{3}$/;
const CANONICAL_NONNEGATIVE_INTEGER = /^(?:0|[1-9]\d*)$/;

/** Inputs for one hypothetical disposal from a single independently tracked lot. */
export interface LotSaleEconomicsInput {
  readonly lotId: string;
  readonly lotQuantity: FixedQuantityDto;
  readonly saleQuantity: FixedQuantityDto;
  /** Total basis currently remaining in this lot, or unknown. */
  readonly basis: MoneyDto | null;
  /** Currency minor units per asset unit, represented exactly. */
  readonly unitPrice: UnitPriceDto;
  /** Fees allocated to this disposal by the caller, or unknown. */
  readonly fees: MoneyDto | null;
}

export interface LotSaleEconomicsDto {
  readonly lotId: string;
  readonly quantity: FixedQuantityDto;
  readonly grossProceeds: MoneyDto;
  readonly allocatedBasis: MoneyDto | null;
  readonly remainingBasis: MoneyDto | null;
  readonly fees: MoneyDto | null;
  readonly proceedsAfterFees: MoneyDto | null;
  readonly gainAfterFees: MoneyDto | null;
  readonly rounding: Readonly<{
    /** Gross proceeds are always floored to whole currency minor units. */
    grossProceeds: "down";
    /** Null when basis is unknown. */
    allocatedBasis: "exact" | "down" | null;
  }>;
}

export class InvalidLotSaleEconomicsInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidLotSaleEconomicsInputError";
  }
}

/**
 * Calculates exact, hypothetical economics for one disposal. It is neither a
 * tax estimate nor an order. Sequential actual fills must use the remaining
 * lot quantity/basis from their prior reconciliation; fee allocation belongs
 * to the caller and is never inferred here.
 */
export function calculateLotSaleEconomics(input: LotSaleEconomicsInput): LotSaleEconomicsDto {
  const lotId = identifier(input.lotId, "Lot");
  const lotQuantity = quantity(input.lotQuantity, "Lot quantity");
  const saleQuantity = quantity(input.saleQuantity, "Sale quantity");
  if (compareQuantities(saleQuantity, lotQuantity) > 0) {
    throw new InvalidLotSaleEconomicsInputError("Sale quantity cannot exceed the lot quantity.");
  }
  const unitPrice = price(input.unitPrice);
  const grossMinor = quantityAtoms(saleQuantity) * priceAtoms(unitPrice) /
    scaleFactor(saleQuantity.scale + unitPrice.scale);
  const grossProceeds = money(unitPrice.currency, grossMinor);
  const basis = input.basis === null ? null : moneyDto(input.basis, "Basis");
  const fees = input.fees === null ? null : moneyDto(input.fees, "Fees");
  if (basis !== null) assertSameCurrency(grossProceeds, basis);
  if (fees !== null) assertSameCurrency(grossProceeds, fees);

  const allocation = basis === null ? null : allocateBasis(basis, lotQuantity, saleQuantity);
  const proceedsAfterFees = fees === null
    ? null
    : money(grossProceeds.currency, grossProceeds.minor - fees.minor);
  const gainAfterFees = proceedsAfterFees === null || allocation === null
    ? null
    : money(grossProceeds.currency, proceedsAfterFees.minor - allocation.allocated.minor);

  return {
    lotId,
    quantity: { ...saleQuantity },
    grossProceeds: toDto(grossProceeds),
    allocatedBasis: allocation === null ? null : toDto(allocation.allocated),
    remainingBasis: allocation === null ? null : toDto(allocation.remaining),
    fees: fees === null ? null : toDto(fees),
    proceedsAfterFees: proceedsAfterFees === null ? null : toDto(proceedsAfterFees),
    gainAfterFees: gainAfterFees === null ? null : toDto(gainAfterFees),
    rounding: { grossProceeds: "down", allocatedBasis: allocation?.rounding ?? null },
  };
}

function allocateBasis(
  basis: Money,
  lotQuantity: FixedQuantityDto,
  saleQuantity: FixedQuantityDto,
): Readonly<{ allocated: Money; remaining: Money; rounding: "exact" | "down" }> {
  if (compareQuantities(saleQuantity, lotQuantity) === 0) {
    return {
      allocated: basis,
      remaining: money(basis.currency, 0n),
      rounding: "exact",
    };
  }
  const numerator = basis.minor * quantityAtoms(saleQuantity) * scaleFactor(lotQuantity.scale);
  const denominator = quantityAtoms(lotQuantity) * scaleFactor(saleQuantity.scale);
  const allocatedMinor = numerator / denominator;
  return {
    allocated: money(basis.currency, allocatedMinor),
    remaining: money(basis.currency, basis.minor - allocatedMinor),
    rounding: numerator % denominator === 0n ? "exact" : "down",
  };
}

function compareQuantities(left: FixedQuantityDto, right: FixedQuantityDto): number {
  const leftAtoms = quantityAtoms(left) * scaleFactor(right.scale);
  const rightAtoms = quantityAtoms(right) * scaleFactor(left.scale);
  return leftAtoms < rightAtoms ? -1 : leftAtoms > rightAtoms ? 1 : 0;
}

function quantity(value: FixedQuantityDto, label: string): FixedQuantityDto {
  if (value === null || typeof value !== "object") throw new InvalidLotSaleEconomicsInputError(`${label} is required.`);
  const atoms = canonicalNonnegativeInteger(value.atoms, `${label} atoms`);
  const decimalScale = scale(value.scale, `${label} scale`);
  if (atoms === "0") throw new InvalidLotSaleEconomicsInputError(`${label} must be positive.`);
  return { atoms, scale: decimalScale };
}

function price(value: UnitPriceDto): UnitPriceDto {
  if (value === null || typeof value !== "object") throw new InvalidLotSaleEconomicsInputError("Unit price is required.");
  return {
    currency: currency(value.currency, "Unit price currency"),
    minorAtoms: canonicalNonnegativeInteger(value.minorAtoms, "Unit price minor atoms"),
    scale: scale(value.scale, "Unit price scale"),
  };
}

function moneyDto(value: MoneyDto, label: string): Money {
  if (value === null || typeof value !== "object") throw new InvalidLotSaleEconomicsInputError(`${label} is required.`);
  return money(
    currency(value.currency, `${label} currency`),
    BigInt(canonicalNonnegativeInteger(value.minor, `${label} minor`)),
  );
}

function identifier(value: string, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_IDENTIFIER_LENGTH || !IDENTIFIER.test(value)) {
    throw new InvalidLotSaleEconomicsInputError(`${label} id must be a stable identifier of at most ${MAX_IDENTIFIER_LENGTH} characters.`);
  }
  return value;
}

function currency(value: string, label: string): string {
  if (typeof value !== "string" || !CURRENCY.test(value)) {
    throw new InvalidLotSaleEconomicsInputError(`${label} must be an uppercase ISO currency code.`);
  }
  return value;
}

function canonicalNonnegativeInteger(value: string, label: string): string {
  if (typeof value !== "string" || value.length > MAX_INTEGER_DIGITS || !CANONICAL_NONNEGATIVE_INTEGER.test(value)) {
    throw new InvalidLotSaleEconomicsInputError(`${label} must be a canonical nonnegative integer of at most ${MAX_INTEGER_DIGITS} digits.`);
  }
  return value;
}

function scale(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > 18) {
    throw new InvalidLotSaleEconomicsInputError(`${label} must be an integer from 0 through 18.`);
  }
  return value;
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

function money(currency: string, minor: bigint): Money {
  return { currency, minor };
}

function toDto(value: Money): MoneyDto {
  return { currency: value.currency, minor: value.minor.toString() };
}
