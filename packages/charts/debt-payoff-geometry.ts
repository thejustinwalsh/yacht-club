import type { CreditCardBudgetProjectionRow } from "../domain/src/credit-card-budget-projection.ts";
import { moneyFromDto, type MoneyDto } from "../domain/src/money.ts";
import { assertCalendarDate, isCalendarDate } from "../domain/src/schedules.ts";

export type DebtPayoffSample = Readonly<{
  id: string;
  date: string;
  balance: MoneyDto;
  x: number;
  /** Top-down normalized balance coordinate: zero at the maximum, one at zero. */
  y: number;
}>;

export type DebtPayoffGeometry = Readonly<{
  samples: readonly DebtPayoffSample[];
  maximumMinor: string;
  currency: string;
}>;

export type CreateDebtPayoffGeometryInput = Readonly<{
  asOfOn: string;
  balance: MoneyDto;
  rows: readonly CreditCardBudgetProjectionRow[];
}>;

const MAX_ROWS = 600;
const RATIO_SCALE = 1_000_000_000n;

function dateMillis(date: string): number {
  assertCalendarDate(date);
  // ISO date-only parsing is UTC and remains independent of the browser zone.
  return Date.parse(`${date}T00:00:00.000Z`);
}

function checkedAmount(value: MoneyDto, currency: string): bigint {
  if (value.currency !== currency) throw new TypeError("All debt amounts must use one currency.");
  const parsed = moneyFromDto(value).minor;
  if (parsed < 0n) throw new RangeError("Debt balances and scheduled amounts must be nonnegative.");
  return parsed;
}

function normalizedBalance(value: bigint, maximum: bigint): number {
  if (maximum === 0n) return 1;
  const scaled = (value * RATIO_SCALE) / maximum;
  return 1 - Number(scaled) / Number(RATIO_SCALE);
}

/** Maps supplied household debt schedule values to bounded, date-spaced chart coordinates. */
export function createDebtPayoffGeometry(input: CreateDebtPayoffGeometryInput): DebtPayoffGeometry {
  if (!isCalendarDate(input.asOfOn)) throw new TypeError("asOfOn must be a valid calendar date.");
  if (input.rows.length > MAX_ROWS)
    throw new RangeError("Debt chart supports at most 600 scheduled rows.");
  const currency = input.balance.currency;
  const opening = checkedAmount(input.balance, currency);
  const dates = [input.asOfOn, ...input.rows.map((row) => row.paymentOn)];
  const balances = [opening];
  let previousDate = input.asOfOn;
  let previousBalance = opening;
  let maximum = opening;

  for (const row of input.rows) {
    if (!isCalendarDate(row.paymentOn))
      throw new TypeError("Every paymentOn must be a valid calendar date.");
    if (row.paymentOn <= previousDate)
      throw new RangeError("Scheduled dates must be strictly ascending after asOfOn.");
    const rowOpening = checkedAmount(row.openingBalance, currency);
    const interest = checkedAmount(row.interest, currency);
    const payment = checkedAmount(row.payment, currency);
    const closing = checkedAmount(row.closingBalance, currency);
    if (rowOpening !== previousBalance)
      throw new RangeError("Scheduled row openings must continue the prior balance.");
    if (closing !== rowOpening + interest - payment)
      throw new RangeError(
        "Scheduled closing balance must equal opening balance plus interest less payment.",
      );
    previousDate = row.paymentOn;
    previousBalance = closing;
    balances.push(closing);
    if (closing > maximum) maximum = closing;
  }

  const firstMillis = dateMillis(dates[0]!);
  const lastMillis = dateMillis(dates.at(-1)!);
  const span = lastMillis - firstMillis;
  const samples = dates.map((date, index) => {
    const value = balances[index]!;
    return Object.freeze({
      id: date,
      date,
      balance: Object.freeze({ currency, minor: value.toString() }),
      x: span === 0 ? 0 : (dateMillis(date) - firstMillis) / span,
      y: normalizedBalance(value, maximum),
    });
  });
  return Object.freeze({
    samples: Object.freeze(samples),
    maximumMinor: maximum.toString(),
    currency,
  });
}
