import { moneyFromDto, type MoneyDto } from "./money.ts";
import {
  assertInvestmentLot,
  type FixedQuantityDto,
  type InvestmentLotDto,
} from "./investment-rules.ts";
import { isCalendarDate } from "./schedules.ts";

/** An explicit, immutable allocation of a sale to one acquisition lot. */
export interface InvestmentSaleAllocationDto {
  readonly id: string;
  readonly lotId: string;
  readonly soldOn: string;
  readonly quantity: FixedQuantityDto;
  readonly allocatedCostBasis: MoneyDto;
}

export interface RemainingInvestmentLotDto extends InvestmentLotDto {
  readonly quantity: FixedQuantityDto;
  readonly costBasis: MoneyDto;
}

export interface InvestmentDispositionsInput {
  readonly lots: readonly InvestmentLotDto[];
  readonly allocations: readonly InvestmentSaleAllocationDto[];
}

export interface InvestmentDispositionsResult {
  /** Source lot facts are returned unchanged, including the original raw records. */
  readonly originalLots: readonly InvestmentLotDto[];
  readonly remainingLots: readonly RemainingInvestmentLotDto[];
}

export class InvalidInvestmentDispositionsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInvestmentDispositionsError";
  }
}

/**
 * Projects remaining exact lot quantities and cost basis from explicit sale
 * allocations. It does not choose lots, infer allocation policy, or calculate
 * proceeds, gains, taxes, or rounding.
 */
export function projectRemainingInvestmentLots(
  input: InvestmentDispositionsInput,
): InvestmentDispositionsResult {
  if (!input || !Array.isArray(input.lots) || !Array.isArray(input.allocations))
    fail("Lots and allocations must be arrays.");
  const byId = new Map<string, InvestmentLotDto>();
  for (const lot of input.lots) {
    try {
      assertInvestmentLot(lot);
    } catch {
      fail("An investment lot is invalid.");
    }
    if (byId.has(lot.id)) fail("Investment lot identifiers must be unique.");
    byId.set(lot.id, lot);
  }
  const seenAllocations = new Set<string>();
  const totals = new Map<string, { quantity: bigint; scale: number; basis: bigint }>();
  for (const allocation of input.allocations) {
    if (!allocation || !identifier(allocation.id) || !identifier(allocation.lotId))
      fail("Allocation identifiers must be non-empty bounded strings.");
    if (seenAllocations.has(allocation.id)) fail("Allocation identifiers must be unique.");
    seenAllocations.add(allocation.id);
    const lot = byId.get(allocation.lotId);
    if (!lot) fail("Allocation references an unknown investment lot.");
    if (!isCalendarDate(allocation.soldOn) || allocation.soldOn < lot.acquiredOn)
      fail("Sale date must be on or after lot acquisition.");
    if (!allocation.quantity || typeof allocation.quantity !== "object")
      fail("Allocation quantity must be a positive exact decimal with scale at most 18.");
    const { atoms, scale } = allocation.quantity;
    if (
      !Number.isSafeInteger(scale) ||
      scale < 0 ||
      scale > 18 ||
      typeof atoms !== "string" ||
      atoms.length > 128 ||
      !/^(?:0|[1-9]\d*)$/.test(atoms) ||
      BigInt(atoms) <= 0n
    )
      fail("Allocation quantity must be a positive exact decimal with scale at most 18.");
    const basisDto = allocation.allocatedCostBasis;
    if (
      !basisDto ||
      typeof basisDto !== "object" ||
      typeof basisDto.currency !== "string" ||
      !/^[A-Z]{3}$/.test(basisDto.currency) ||
      typeof basisDto.minor !== "string" ||
      basisDto.minor.length > 128 ||
      !/^(?:0|[1-9]\d*|-[1-9]\d*)$/.test(basisDto.minor)
    )
      fail("Allocated basis is invalid.");
    if (basisDto.currency !== lot.costBasis.currency)
      fail("Allocated basis currency must match the lot.");
    let allocatedBasis: bigint;
    try {
      allocatedBasis = moneyFromDto(basisDto).minor;
    } catch {
      fail("Allocated basis is invalid.");
    }
    if (allocatedBasis < 0n) fail("Allocated basis cannot be negative.");
    const prior = totals.get(lot.id) ?? { quantity: 0n, scale: lot.quantity.scale, basis: 0n };
    const commonScale = Math.max(prior.scale, scale, lot.quantity.scale);
    const quantity =
      scaleAtoms(prior.quantity, commonScale - prior.scale) +
      scaleAtoms(BigInt(atoms), commonScale - scale);
    if (quantity > scaleAtoms(BigInt(lot.quantity.atoms), commonScale - lot.quantity.scale))
      fail("Allocated quantity exceeds the lot quantity.");
    const basis = prior.basis + allocatedBasis;
    if (basis > BigInt(lot.costBasis.minor)) fail("Allocated basis exceeds the lot cost basis.");
    totals.set(lot.id, { quantity, scale: commonScale, basis });
  }

  const remainingLots: RemainingInvestmentLotDto[] = [];
  for (const lot of input.lots) {
    const total = totals.get(lot.id);
    if (!total) {
      remainingLots.push({ ...lot });
      continue;
    }
    const sourceAtoms = scaleAtoms(BigInt(lot.quantity.atoms), total.scale - lot.quantity.scale);
    const remainingAtoms = sourceAtoms - total.quantity;
    const remainingBasis = BigInt(lot.costBasis.minor) - total.basis;
    if (remainingAtoms === 0n) {
      if (remainingBasis !== 0n) fail("A fully disposed lot must have all cost basis allocated.");
      continue;
    }
    const normalized = normalizeQuantity(remainingAtoms, total.scale);
    remainingLots.push({
      ...lot,
      quantity: normalized,
      costBasis: { currency: lot.costBasis.currency, minor: remainingBasis.toString() },
    });
  }
  return { originalLots: input.lots, remainingLots };
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128;
}

function scaleAtoms(atoms: bigint, places: number): bigint {
  return atoms * 10n ** BigInt(places);
}

function normalizeQuantity(atoms: bigint, scale: number): FixedQuantityDto {
  while (scale > 0 && atoms % 10n === 0n) {
    atoms /= 10n;
    scale--;
  }
  return { atoms: atoms.toString(), scale };
}

function fail(message: string): never {
  throw new InvalidInvestmentDispositionsError(message);
}
