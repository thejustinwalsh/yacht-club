import {
  assertSameCurrency,
  moneyFromDto,
  moneyToDto,
  type Money,
  type MoneyDto,
} from "./money.ts";

/** Exact inputs for allocating a proposed, after-tax-and-fee sale amount. */
export interface SaleGoalCoverageInput {
  /** Total amount required by the configured goal. */
  readonly goalTarget: MoneyDto;
  /** Amount already dedicated to the goal; it is never reused for the reserve. */
  readonly alreadyAllocatedToGoal: MoneyDto;
  /** Amount required to restore the configured protected reserve. */
  readonly protectedReserveShortfall: MoneyDto;
  /** Proposed net proceeds after all included taxes and fees, or unknown. */
  readonly proposedNetProceeds: MoneyDto | null;
}

/**
 * A proposal-only allocation. It neither moves funds nor claims external sale
 * execution. Null allocations preserve unknown proposed proceeds as unknown.
 */
export interface SaleGoalCoverageDto {
  readonly currency: string;
  readonly goalTarget: MoneyDto;
  readonly alreadyAllocatedToGoal: MoneyDto;
  readonly protectedReserveShortfall: MoneyDto;
  readonly proposedNetProceeds: MoneyDto | null;
  /** Target remaining after existing goal-only allocations. */
  readonly goalShortfall: MoneyDto;
  /** New proposed proceeds used to restore the reserve before the goal. */
  readonly allocatedToReserve: MoneyDto | null;
  /** New proposed proceeds applied to the remaining goal shortfall. */
  readonly allocatedToGoal: MoneyDto | null;
  /** Proposed proceeds left after reserve and goal allocation. */
  readonly remainder: MoneyDto | null;
  /** Goal still unfunded after this proposal; unknown proceeds preserve uncertainty. */
  readonly remainingGoalShortfall: MoneyDto | null;
  /** Reserve still unfunded after this proposal. */
  readonly remainingReserveShortfall: MoneyDto | null;
  /** True when existing plus known proposed allocation reaches the goal. */
  readonly goalCovered: boolean | null;
}

export class InvalidSaleGoalCoverageInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSaleGoalCoverageInputError";
  }
}

/**
 * Allocates known proposed net proceeds to a reserve shortfall before a goal.
 * Existing goal allocations only reduce the goal shortfall; they never fund the
 * reserve or appear again in the proposed allocation amounts.
 */
export function calculateSaleGoalCoverage(input: SaleGoalCoverageInput): SaleGoalCoverageDto {
  const goalTarget = nonNegative(input.goalTarget, "Goal target");
  const alreadyAllocatedToGoal = sameCurrency(
    goalTarget,
    nonNegative(input.alreadyAllocatedToGoal, "Already allocated to goal"),
  );
  const protectedReserveShortfall = sameCurrency(
    goalTarget,
    nonNegative(input.protectedReserveShortfall, "Protected reserve shortfall"),
  );
  const proposedNetProceeds =
    input.proposedNetProceeds === null
      ? null
      : sameCurrency(goalTarget, nonNegative(input.proposedNetProceeds, "Proposed net proceeds"));
  const goalShortfall = money(
    goalTarget.currency,
    nonNegativeDifference(goalTarget.minor, alreadyAllocatedToGoal.minor),
  );
  const base = {
    currency: goalTarget.currency,
    goalTarget: moneyToDto(goalTarget),
    alreadyAllocatedToGoal: moneyToDto(alreadyAllocatedToGoal),
    protectedReserveShortfall: moneyToDto(protectedReserveShortfall),
    proposedNetProceeds: proposedNetProceeds === null ? null : moneyToDto(proposedNetProceeds),
    goalShortfall: moneyToDto(goalShortfall),
  } as const;

  if (proposedNetProceeds === null) {
    return {
      ...base,
      allocatedToReserve: null,
      allocatedToGoal: null,
      remainder: null,
      remainingGoalShortfall: goalShortfall.minor === 0n ? moneyToDto(goalShortfall) : null,
      remainingReserveShortfall:
        protectedReserveShortfall.minor === 0n ? moneyToDto(protectedReserveShortfall) : null,
      goalCovered: goalShortfall.minor === 0n ? true : null,
    };
  }

  const allocatedToReserve = money(
    goalTarget.currency,
    minimum(proposedNetProceeds.minor, protectedReserveShortfall.minor),
  );
  const afterReserve = proposedNetProceeds.minor - allocatedToReserve.minor;
  const allocatedToGoal = money(goalTarget.currency, minimum(afterReserve, goalShortfall.minor));
  const remainder = money(goalTarget.currency, afterReserve - allocatedToGoal.minor);
  return {
    ...base,
    allocatedToReserve: moneyToDto(allocatedToReserve),
    allocatedToGoal: moneyToDto(allocatedToGoal),
    remainder: moneyToDto(remainder),
    remainingGoalShortfall: moneyToDto(
      money(goalTarget.currency, goalShortfall.minor - allocatedToGoal.minor),
    ),
    remainingReserveShortfall: moneyToDto(
      money(goalTarget.currency, protectedReserveShortfall.minor - allocatedToReserve.minor),
    ),
    goalCovered: allocatedToGoal.minor === goalShortfall.minor,
  };
}

function nonNegative(dto: MoneyDto, label: string): Money {
  try {
    if (
      typeof dto?.minor !== "string" ||
      typeof dto?.currency !== "string" ||
      !/^[A-Z]{3}$/.test(dto.currency)
    ) {
      throw new InvalidSaleGoalCoverageInputError(
        `${label} requires an uppercase currency and string minor units.`,
      );
    }
    const parsed = moneyFromDto(dto);
    if (parsed.minor < 0n)
      throw new InvalidSaleGoalCoverageInputError(`${label} cannot be negative.`);
    return parsed;
  } catch (error) {
    if (error instanceof InvalidSaleGoalCoverageInputError) throw error;
    throw new InvalidSaleGoalCoverageInputError(
      `${label} must be canonical money: ${message(error)}`,
    );
  }
}

function sameCurrency(expected: Money, actual: Money): Money {
  assertSameCurrency(expected, actual);
  return actual;
}

function nonNegativeDifference(left: bigint, right: bigint): bigint {
  return left > right ? left - right : 0n;
}

function minimum(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}

function money(currency: string, minor: bigint): Money {
  return { currency, minor };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "invalid value.";
}
