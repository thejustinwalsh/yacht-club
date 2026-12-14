import {
  assertSameCurrency,
  type Money,
  moneyToDto,
  subtractMoney,
  sumMoney,
} from "./money.ts";

/** The three mutually exclusive buckets displayed by the Wave 1 Overview. */
export type PayPeriodAllocationKind = "reserved" | "savings" | "spendable";

export interface PayPeriod {
  readonly startsOn: string;
  readonly endsOn: string;
}

export interface PayPeriodAllocation {
  readonly id: string;
  readonly label: string;
  readonly kind: PayPeriodAllocationKind;
  readonly amount: Money;
}

export interface PayPeriodBudgetInput {
  readonly period: PayPeriod;
  readonly availableFunds: Money;
  readonly allocations: readonly PayPeriodAllocation[];
}

/**
 * A validated, conserved pay-period budget. Every available minor unit belongs
 * to one Overview bucket; this is intentionally not a general ledger model.
 */
export interface PayPeriodBudget {
  readonly period: PayPeriod;
  readonly availableFunds: Money;
  readonly allocations: readonly PayPeriodAllocation[];
}

/** JSON-safe shape an Overview route can return without serializing bigint. */
export interface PayPeriodOverviewDto {
  readonly period: PayPeriod;
  readonly availableFunds: ReturnType<typeof moneyToDto>;
  readonly reserved: ReturnType<typeof moneyToDto>;
  readonly savings: ReturnType<typeof moneyToDto>;
  readonly safeToSpend: ReturnType<typeof moneyToDto>;
  readonly allocations: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly kind: PayPeriodAllocationKind;
    readonly amount: ReturnType<typeof moneyToDto>;
  }>;
}

export interface Reservation {
  readonly id: string;
  readonly amount: Money;
}

export interface ReservationSummary {
  readonly reserved: Money;
  readonly remaining: Money;
}

export class NegativeAmountError extends Error {
  constructor(context: string) {
    super(`${context} cannot be negative.`);
    this.name = "NegativeAmountError";
  }
}

export class AllocationConservationError extends Error {
  constructor(availableFunds: Money, allocated: Money) {
    super(
      `Pay-period allocations (${allocated.minor}) must equal available funds (${availableFunds.minor}).`,
    );
    this.name = "AllocationConservationError";
  }
}

export class InvalidAllocationKindError extends Error {
  constructor(kind: string) {
    super(`Unknown pay-period allocation kind: ${kind}.`);
    this.name = "InvalidAllocationKindError";
  }
}

export class OvercommittedReservationError extends Error {
  constructor(availableFunds: Money, reserved: Money) {
    super(
      `Reservations (${reserved.minor}) exceed available funds (${availableFunds.minor}).`,
    );
    this.name = "OvercommittedReservationError";
  }
}

/**
 * Creates the small, exact contract required by the Overview. It rejects
 * negative amounts, cross-currency buckets, duplicate ids, and any unallocated
 * or over-allocated minor unit.
 */
export function createPayPeriodBudget(
  input: PayPeriodBudgetInput,
): PayPeriodBudget {
  assertNonNegative(input.availableFunds, "Available funds");
  assertValidPeriod(input.period);

  const allocationIds = new Set<string>();
  for (const allocation of input.allocations) {
    if (
      allocation.id.trim().length === 0 ||
      allocation.label.trim().length === 0
    ) {
      throw new Error("Each allocation requires an id and label.");
    }
    if (allocationIds.has(allocation.id)) {
      throw new Error(`Duplicate allocation id: ${allocation.id}.`);
    }
    allocationIds.add(allocation.id);
    assertAllocationKind(allocation.kind);
    assertSameCurrency(input.availableFunds, allocation.amount);
    assertNonNegative(allocation.amount, `Allocation ${allocation.id}`);
  }

  const allocated = sumMoney(
    input.availableFunds.currency,
    input.allocations.map((allocation) => allocation.amount),
  );
  if (allocated.minor !== input.availableFunds.minor) {
    throw new AllocationConservationError(input.availableFunds, allocated);
  }

  return {
    period: { ...input.period },
    availableFunds: input.availableFunds,
    allocations: input.allocations.map((allocation) => ({ ...allocation })),
  };
}

/**
 * Validates a set of reservations against a finite source of funds. A failed
 * call has no partial state: callers retain their previous valid collection.
 */
export function summarizeReservations(
  availableFunds: Money,
  reservations: readonly Reservation[],
): ReservationSummary {
  assertNonNegative(availableFunds, "Available funds");

  const ids = new Set<string>();
  for (const reservation of reservations) {
    if (reservation.id.trim().length === 0) {
      throw new Error("Each reservation requires an id.");
    }
    if (ids.has(reservation.id)) {
      throw new Error(`Duplicate reservation id: ${reservation.id}.`);
    }
    ids.add(reservation.id);
    assertSameCurrency(availableFunds, reservation.amount);
    assertNonNegative(reservation.amount, `Reservation ${reservation.id}`);
  }

  const reserved = sumMoney(
    availableFunds.currency,
    reservations.map((reservation) => reservation.amount),
  );
  if (reserved.minor > availableFunds.minor) {
    throw new OvercommittedReservationError(availableFunds, reserved);
  }

  return { reserved, remaining: subtractMoney(availableFunds, reserved) };
}

/** Returns exact display totals while retaining bigint inside the domain. */
export function toPayPeriodOverviewDto(
  budget: PayPeriodBudget,
): PayPeriodOverviewDto {
  const reserved = totalForKind(budget, "reserved");
  const savings = totalForKind(budget, "savings");
  const safeToSpend = totalForKind(budget, "spendable");

  return {
    period: { ...budget.period },
    availableFunds: moneyToDto(budget.availableFunds),
    reserved: moneyToDto(reserved),
    savings: moneyToDto(savings),
    safeToSpend: moneyToDto(safeToSpend),
    allocations: budget.allocations.map((allocation) => ({
      id: allocation.id,
      label: allocation.label,
      kind: allocation.kind,
      amount: moneyToDto(allocation.amount),
    })),
  };
}

function totalForKind(
  budget: PayPeriodBudget,
  kind: PayPeriodAllocationKind,
): Money {
  return sumMoney(
    budget.availableFunds.currency,
    budget.allocations
      .filter((allocation) => allocation.kind === kind)
      .map((allocation) => allocation.amount),
  );
}

function assertAllocationKind(
  kind: string,
): asserts kind is PayPeriodAllocationKind {
  if (kind !== "reserved" && kind !== "savings" && kind !== "spendable") {
    throw new InvalidAllocationKindError(kind);
  }
}

function assertNonNegative(amount: Money, context: string): void {
  if (amount.minor < 0n) {
    throw new NegativeAmountError(context);
  }
}

function assertValidPeriod(period: PayPeriod): void {
  if (!isIsoDate(period.startsOn) || !isIsoDate(period.endsOn)) {
    throw new Error("Pay-period dates must use YYYY-MM-DD.");
  }
  if (period.startsOn > period.endsOn) {
    throw new Error("A pay period cannot end before it starts.");
  }
}

function isIsoDate(value: string): boolean {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (parts === null) {
    return false;
  }

  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  if (year === 0 || month < 1 || month > 12 || day < 1) {
    return false;
  }

  return day <= daysInMonth(year, month);
}

function daysInMonth(year: number, month: number): number {
  const days = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  return days[month - 1]!;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}
