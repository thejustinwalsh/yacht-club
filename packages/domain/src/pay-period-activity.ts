import type { PaycheckReviewDto } from "./paycheck-review.ts";
import { CurrencyMismatchError, moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";
import type { LedgerSourceTransactionDto } from "./ledger-reconciliation.ts";
import { assertCalendarDate, compareCalendarDates, isCalendarDate } from "./schedules.ts";

export interface PayPeriodObligationAttribution {
  readonly sourceId: string;
  readonly obligationId: string;
  readonly dueOn: string;
  /** Signed with the same direction as the source transaction. */
  readonly amount: MoneyDto;
}

export interface PayPeriodActivityInput {
  readonly review: PaycheckReviewDto;
  readonly sources: readonly LedgerSourceTransactionDto[];
  readonly attributions: readonly PayPeriodObligationAttribution[];
  readonly householdTimeZone: string;
  /** Current strategy cash commitments layered onto a legacy review baseline. */
  readonly additionalProtected?: MoneyDto;
  /** Budget-category envelopes remain spendable until actual purchases are attributed. */
  readonly additionalSpendable?: MoneyDto;
}

export interface PayPeriodReservationActivity {
  readonly obligationId: string;
  readonly dueOn: string;
  readonly reserved: MoneyDto;
  readonly paid: MoneyDto;
  readonly remaining: MoneyDto;
}

export interface PayPeriodActivitySnapshot {
  readonly reviewId: string;
  readonly sourceIds: readonly string[];
  readonly spending: MoneyDto;
  readonly refunds: MoneyDto;
  readonly netSpending: MoneyDto;
  readonly availableSpending: MoneyDto;
  readonly remainingReserved: MoneyDto;
  readonly reservations: readonly PayPeriodReservationActivity[];
  /** Effective posted purchases/refunds grouped by household calendar date. */
  readonly dailyActivity?: readonly {
    readonly date: string;
    readonly spending: MoneyDto;
    readonly refunds: MoneyDto;
    readonly netSpending: MoneyDto;
  }[];
}

export class InvalidPayPeriodActivityError extends Error {
  override name = "InvalidPayPeriodActivityError";
}

const eligible = new Set(["purchase", "refund"]);

export function calculatePayPeriodActivity(
  input: PayPeriodActivityInput,
): PayPeriodActivitySnapshot {
  const review = input.review;
  if (review.status !== "completed") fail("Only a completed paycheck review has live activity.");
  if (review.period === null) fail("A paycheck review period is required.");
  const actual = moneyFromDto(review.actualIncome);
  const savings = review.allocation.savings;
  const baselineFlexible = review.allocation.flexibleRemainder;
  const baselineReserved = review.allocation.reserved;
  if (savings === null || baselineFlexible === null || baselineReserved === null) {
    fail("A paycheck review must have a complete allocation.");
  }
  const savingsMoney = moneyFromDto(savings);
  const flexibleMoney = moneyFromDto(baselineFlexible);
  const reservedMoney = moneyFromDto(baselineReserved);
  const additionalProtected = input.additionalProtected
    ? moneyFromDto(input.additionalProtected)
    : { currency: actual.currency, minor: 0n };
  const additionalSpendable = input.additionalSpendable
    ? moneyFromDto(input.additionalSpendable)
    : { currency: actual.currency, minor: 0n };
  for (const amount of [
    savingsMoney,
    flexibleMoney,
    reservedMoney,
    additionalProtected,
    additionalSpendable,
  ])
    sameCurrency(actual.currency, amount.currency);
  if (
    savingsMoney.minor < 0n ||
    reservedMoney.minor < 0n ||
    additionalProtected.minor < 0n ||
    additionalSpendable.minor < 0n
  )
    fail("Review reservations cannot be negative.");
  if (additionalSpendable.minor > additionalProtected.minor)
    fail("Spendable budget envelopes must be part of the protected strategy allocation.");
  assertCalendarDate(review.period.startsOn);
  assertCalendarDate(review.period.endsOn);
  if (compareCalendarDates(review.period.startsOn, review.period.endsOn) > 0)
    fail("A paycheck review period must start on or before it ends.");
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: input.householdTimeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    fail("Household time zone is invalid.");
  }
  const reservationMap = new Map<string, { obligationId: string; dueOn: string; amount: bigint }>();
  let reservationTotal = 0n;
  for (const reservation of review.reservations) {
    assertCalendarDate(reservation.dueOn);
    const amount = moneyFromDto(reservation.amount);
    sameCurrency(actual.currency, amount.currency);
    if (amount.minor < 0n) fail("Reservation amounts cannot be negative.");
    const key = occurrenceKey(reservation.obligationId, reservation.dueOn);
    if (reservationMap.has(key)) fail("Review reservations must identify each occurrence once.");
    reservationTotal += amount.minor;
    reservationMap.set(key, {
      obligationId: reservation.obligationId,
      dueOn: reservation.dueOn,
      amount: amount.minor,
    });
  }
  if (reservationTotal !== reservedMoney.minor) {
    fail("Review reservations must equal the reserved allocation.");
  }
  if (
    actual.minor !==
    flexibleMoney.minor + reservedMoney.minor + savingsMoney.minor + additionalProtected.minor
  ) {
    fail("Review allocation must conserve the confirmed paycheck.");
  }

  const sourceMap = new Map<string, LedgerSourceTransactionDto>();
  const superseded = new Set<string>();
  for (const source of input.sources) {
    if (sourceMap.has(source.sourceId)) fail(`Duplicate ledger source ${source.sourceId}.`);
    sourceMap.set(source.sourceId, source);
    if (source.status === "posted" && source.supersedesSourceId !== undefined)
      superseded.add(source.supersedesSourceId);
  }
  const effective: LedgerSourceTransactionDto[] = [];
  const effectiveDates = new Map<string, string>();
  for (const source of input.sources) {
    if (
      source.status !== "posted" ||
      superseded.has(source.sourceId) ||
      !eligible.has(source.classification)
    )
      continue;
    const date = calendarDate(source.postedAt, formatter);
    if (
      compareCalendarDates(date, review.period.startsOn) < 0 ||
      compareCalendarDates(date, review.period.endsOn) > 0
    )
      continue;
    const amount = moneyFromDto(source.amount);
    sameCurrency(actual.currency, amount.currency);
    if (source.classification === "purchase" && amount.minor >= 0n)
      fail("Purchase amounts must be negative.");
    if (source.classification === "refund" && amount.minor <= 0n)
      fail("Refund amounts must be positive.");
    effective.push(source);
    effectiveDates.set(source.sourceId, date);
  }
  const effectiveById = new Map(effective.map((source) => [source.sourceId, source]));
  const linkedBySource = new Map<string, bigint>();
  const linkedByOccurrence = new Map<string, bigint>();
  const seenAttributions = new Set<string>();
  for (const attribution of input.attributions) {
    const source = effectiveById.get(attribution.sourceId);
    if (source === undefined)
      fail(
        `Attribution source ${attribution.sourceId} is not an effective activity source in this period.`,
      );
    const occurrence = reservationMap.get(
      occurrenceKey(attribution.obligationId, attribution.dueOn),
    );
    if (occurrence === undefined)
      fail("Attribution must reference a reserved obligation occurrence.");
    const amount = moneyFromDto(attribution.amount);
    const sourceAmount = moneyFromDto(source.amount);
    sameCurrency(sourceAmount.currency, amount.currency);
    sameCurrency(actual.currency, amount.currency);
    if (amount.minor === 0n || amount.minor < 0n !== sourceAmount.minor < 0n) {
      fail("Attribution amount must have the same nonzero sign as its source.");
    }
    const duplicateKey = `${attribution.sourceId}\u0000${attribution.obligationId}\u0000${attribution.dueOn}`;
    if (seenAttributions.has(duplicateKey)) fail("Duplicate ledger attribution.");
    seenAttributions.add(duplicateKey);
    const sourceTotal = (linkedBySource.get(source.sourceId) ?? 0n) + abs(amount.minor);
    if (sourceTotal > abs(sourceAmount.minor)) fail("Attributions cannot exceed a source amount.");
    linkedBySource.set(source.sourceId, sourceTotal);
    linkedByOccurrence.set(
      occurrenceKey(attribution.obligationId, attribution.dueOn),
      (linkedByOccurrence.get(occurrenceKey(attribution.obligationId, attribution.dueOn)) ?? 0n) +
        amount.minor,
    );
  }

  let spending = 0n;
  let refunds = 0n;
  const daily = new Map<string, { spending: bigint; refunds: bigint }>();
  for (const source of effective) {
    const amount = moneyFromDto(source.amount).minor;
    if (source.classification === "purchase") spending += -amount;
    else refunds += amount;
    const date = effectiveDates.get(source.sourceId);
    if (date === undefined) fail("Effective activity source date is missing.");
    const day = daily.get(date) ?? { spending: 0n, refunds: 0n };
    if (source.classification === "purchase") day.spending += -amount;
    else day.refunds += amount;
    daily.set(date, day);
  }
  const reservationResults: PayPeriodReservationActivity[] = [];
  let covered = 0n;
  for (const occurrence of reservationMap.values()) {
    const netPaid = -(
      linkedByOccurrence.get(occurrenceKey(occurrence.obligationId, occurrence.dueOn)) ?? 0n
    );
    const paid = clamp(netPaid, 0n, occurrence.amount);
    covered += paid;
    reservationResults.push({
      obligationId: occurrence.obligationId,
      dueOn: occurrence.dueOn,
      reserved: dto(actual.currency, occurrence.amount),
      paid: dto(actual.currency, paid),
      remaining: dto(actual.currency, occurrence.amount - paid),
    });
  }
  const netSpending = spending - refunds;
  const dailyActivity = [...daily.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, values]) => ({
      date,
      spending: dto(actual.currency, values.spending),
      refunds: dto(actual.currency, values.refunds),
      netSpending: dto(actual.currency, values.spending - values.refunds),
    }));
  return {
    reviewId: review.id,
    sourceIds: effective.map((source) => source.sourceId),
    spending: dto(actual.currency, spending),
    refunds: dto(actual.currency, refunds),
    netSpending: dto(actual.currency, netSpending),
    availableSpending: dto(
      actual.currency,
      flexibleMoney.minor + additionalSpendable.minor - netSpending + covered,
    ),
    remainingReserved: dto(actual.currency, reservedMoney.minor - covered),
    reservations: reservationResults,
    dailyActivity,
  };
}

function occurrenceKey(obligationId: string, dueOn: string): string {
  if (obligationId.trim() === "") fail("Obligation id is required.");
  assertCalendarDate(dueOn);
  return `${obligationId}\u0000${dueOn}`;
}

function calendarDate(value: string, formatter: Intl.DateTimeFormat): string {
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) fail("Ledger source timestamp is invalid.");
  const parts = formatter.formatToParts(instant);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  const date = `${year}-${month}-${day}`;
  if (!isCalendarDate(date)) fail("Ledger source timestamp has an invalid calendar date.");
  return date;
}

function sameCurrency(expected: string, actual: string): void {
  if (expected !== actual) throw new CurrencyMismatchError(expected, actual);
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function clamp(value: bigint, minimum: bigint, maximum: bigint): bigint {
  return value < minimum ? minimum : value > maximum ? maximum : value;
}

function dto(currency: string, minor: bigint): MoneyDto {
  return moneyToDto({ currency, minor });
}

function fail(message: string): never {
  throw new InvalidPayPeriodActivityError(message);
}
