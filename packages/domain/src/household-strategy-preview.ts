import {
  resolveStrategyPeriod,
  validateHouseholdStrategy,
  type AllocationBase,
  type HouseholdStrategy,
  type IncomeSchedule,
} from "./household-strategy.ts";
import { assertSameCurrency, moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";
import { assertCalendarDate, type CalendarDate } from "./schedules.ts";

export type StrategyReservedObligation = Readonly<{
  obligationId: string;
  dueOn: CalendarDate;
  amount: MoneyDto;
  essential: boolean;
}>;

export type HouseholdStrategyPreviewInput = Readonly<{
  period: Readonly<{ startsOn: CalendarDate; endsOn: CalendarDate }>;
  availableFunds: MoneyDto;
  alreadyReserved: readonly StrategyReservedObligation[];
  strategy: HouseholdStrategy | null;
  /** Only confirmed income observations belong here. Expected income is not a valid basis. */
  confirmedBases: readonly AllocationBase[];
  /** Configured cadence for per-paycheck allocations. It never asserts a deposit occurred. */
  incomeSchedules?: readonly IncomeSchedule[];
}>;

export type HouseholdStrategyPreview = Readonly<{
  availableFunds: MoneyDto;
  reserved: MoneyDto;
  remainingCash: MoneyDto | null;
  reservations: readonly StrategyReservedObligation[];
  committedCash: MoneyDto | null;
  payrollWithheld: MoneyDto | null;
  strategyRevision: number | null;
  strategyAllocations: readonly Readonly<{
    allocationId: string;
    target: HouseholdStrategy["allocations"][number]["target"];
    on: CalendarDate;
    funding: HouseholdStrategy["allocations"][number]["funding"];
    amount: MoneyDto | null;
  }>[];
}>;

/**
 * Composes committed household strategy rules with the current confirmed
 * pay-period view. Existing obligation reservations are replaced by matching
 * strategy destinations so a committed amount is counted once.
 */
export function composeHouseholdStrategyPreview(
  input: HouseholdStrategyPreviewInput,
): HouseholdStrategyPreview {
  const available = moneyFromDto(input.availableFunds);
  if (available.minor < 0n) throw new RangeError("Available funds cannot be negative.");
  assertCalendarDate(input.period.startsOn);
  assertCalendarDate(input.period.endsOn);
  if (input.period.endsOn < input.period.startsOn)
    throw new RangeError("The pay period ends before it starts.");

  const reservations = input.alreadyReserved.map((reservation) => {
    assertCalendarDate(reservation.dueOn);
    const amount = moneyFromDto(reservation.amount);
    assertSameCurrency(available, amount);
    if (amount.minor < 0n) throw new RangeError("Reserved amounts cannot be negative.");
    return { ...reservation, amount: moneyToDto(amount) };
  });
  const reservationKey = (id: string, on: string) => `${id}:${on}`;
  const reservationByObligation = new Map(
    reservations.map((reservation) => [
      reservationKey(reservation.obligationId, reservation.dueOn),
      reservation,
    ]),
  );
  if (reservationByObligation.size !== reservations.length)
    throw new RangeError("Duplicate reserved obligation occurrence.");

  if (input.strategy === null) {
    const reserved = sum(
      reservations.map((reservation) => reservation.amount),
      available.currency,
    );
    return {
      availableFunds: moneyToDto(available),
      reserved: moneyToDto(reserved),
      remainingCash: moneyToDto({
        currency: available.currency,
        minor: available.minor - reserved.minor,
      }),
      reservations,
      committedCash: moneyToDto({ currency: available.currency, minor: 0n }),
      payrollWithheld: moneyToDto({ currency: available.currency, minor: 0n }),
      strategyRevision: null,
      strategyAllocations: [],
    };
  }

  validateHouseholdStrategy(input.strategy);
  assertSameCurrency(available, { currency: input.strategy.currency, minor: 0n });
  const resolved = resolveStrategyPeriod(
    input.strategy,
    input.period,
    input.confirmedBases,
    input.incomeSchedules,
  );
  const strategyAllocations = resolved.entries.map((entry) => ({
    allocationId: entry.allocationId,
    target: entry.target,
    on: entry.on,
    funding: entry.funding,
    amount: entry.amount,
  }));
  let unresolvedCash = resolved.unresolvedSchedule;
  let committedCashMinor = 0n;
  for (const entry of strategyAllocations) {
    if (entry.funding !== "available-cash") continue;
    if (entry.amount === null) {
      unresolvedCash = true;
      continue;
    }
    const amount = moneyFromDto(entry.amount);
    if (entry.target.kind === "obligation") {
      const current = reservationByObligation.get(reservationKey(entry.target.id, entry.on));
      const replacement = {
        obligationId: entry.target.id,
        dueOn: entry.on,
        // A budget target cannot erase a larger known bill due on this date.
        amount:
          current && BigInt(current.amount.minor) > amount.minor ? current.amount : entry.amount,
        essential: current?.essential ?? false,
      };
      reservationByObligation.set(reservationKey(entry.target.id, entry.on), replacement);
    } else {
      committedCashMinor += amount.minor;
    }
  }
  const finalReservations = [...reservationByObligation.values()];
  const reserved = sum(
    finalReservations.map((reservation) => reservation.amount),
    available.currency,
  );
  const remainingCash = unresolvedCash
    ? null
    : moneyToDto({
        currency: available.currency,
        minor: available.minor - reserved.minor - committedCashMinor,
      });
  return {
    availableFunds: moneyToDto(available),
    reserved: moneyToDto(reserved),
    remainingCash,
    reservations: finalReservations,
    committedCash: unresolvedCash
      ? null
      : moneyToDto({ currency: available.currency, minor: committedCashMinor }),
    payrollWithheld: resolved.payrollWithheld,
    strategyRevision: input.strategy.revision,
    strategyAllocations,
  };
}

function sum(values: readonly MoneyDto[], currency: string) {
  return values.reduce(
    (total, value) => {
      const money = moneyFromDto(value);
      assertSameCurrency({ currency, minor: 0n }, money);
      return { currency, minor: total.minor + money.minor };
    },
    { currency, minor: 0n },
  );
}
