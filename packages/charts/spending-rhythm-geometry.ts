import { isCalendarDate } from "../domain/src/schedules.ts";

export type SpendingRhythmDay = Readonly<{
  date: string;
  spending: Readonly<{ currency: string; minor: string }>;
  refunds: Readonly<{ currency: string; minor: string }>;
  netSpending: Readonly<{ currency: string; minor: string }>;
}>;

export type SpendingRhythmPeriod = Readonly<{ startsOn: string; endsOn: string }>;

export type SpendingRhythmBar = Readonly<{
  id: string;
  date: string;
  x: number;
  width: number;
  spendingHeight: number;
  refundHeight: number;
}>;

export type SpendingRhythmGeometry = Readonly<{
  bars: readonly SpendingRhythmBar[];
  purchaseCells: readonly Readonly<{
    id: string;
    date: string;
    x: number;
    width: number;
    intensity: number;
  }>[];
  maximumMinor: string;
}>;

const CANONICAL_MINOR = /^(?:0|[1-9]\d*)$/;
const CANONICAL_SIGNED_MINOR = /^(?:0|[1-9]\d*|-[1-9]\d*)$/;
const RATIO_SCALE = 1_000_000n;

function assertDate(value: string, label: string): void {
  if (!isCalendarDate(value)) throw new RangeError(`${label} must be a real calendar date.`);
}

function parseMinor(value: string, label: string, signed = false): bigint {
  if (typeof value !== "string" || !(signed ? CANONICAL_SIGNED_MINOR : CANONICAL_MINOR).test(value))
    throw new RangeError(
      `${label} must be a canonical ${signed ? "signed" : "nonnegative"} minor amount.`,
    );
  return BigInt(value);
}

function dayNumber(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime() / 86_400_000;
}

function ratio(value: bigint, maximum: bigint): number {
  if (maximum === 0n) return 0;
  return Number((value * RATIO_SCALE) / maximum) / Number(RATIO_SCALE);
}

/** Builds daily bars using calendar distance, preserving exact money until presentation ratios. */
export function createSpendingRhythmGeometry(
  days: readonly SpendingRhythmDay[],
  period: SpendingRhythmPeriod,
): SpendingRhythmGeometry {
  assertDate(period.startsOn, "Period start");
  assertDate(period.endsOn, "Period end");
  const start = dayNumber(period.startsOn);
  const end = dayNumber(period.endsOn);
  if (end < start) throw new RangeError("Spending rhythm period is reversed.");

  const seen = new Set<string>();
  let currency: string | undefined;
  let maximum = 0n;
  let maximumPurchase = 0n;
  const parsed = days.map((day, index) => {
    assertDate(day.date, `Day ${index} date`);
    if (seen.has(day.date)) throw new RangeError(`Duplicate spending date: ${day.date}.`);
    seen.add(day.date);
    const ordinal = dayNumber(day.date);
    if (ordinal < start || ordinal > end)
      throw new RangeError(`Spending date ${day.date} is outside the period.`);
    const amounts = [
      [day.spending, "spending"],
      [day.refunds, "refunds"],
      [day.netSpending, "net spending"],
    ] as const;
    const values = amounts.map(([amount, label]) => {
      if (typeof amount.currency !== "string" || amount.currency.length === 0)
        throw new RangeError(`Day ${index} ${label} currency is invalid.`);
      if (currency === undefined) currency = amount.currency;
      if (amount.currency !== currency)
        throw new RangeError("Spending rhythm currencies must match.");
      return parseMinor(amount.minor, `Day ${index} ${label}`, label === "net spending");
    });
    const [spending, refunds, netSpending] = values;
    if (netSpending !== spending - refunds)
      throw new RangeError(`Day ${index} net spending does not match gross amounts.`);
    if (spending > maximum) maximum = spending;
    if (spending > maximumPurchase) maximumPurchase = spending;
    if (refunds > maximum) maximum = refunds;
    return { date: day.date, ordinal, spending, refunds };
  });

  if (days.length === 0) return { bars: [], purchaseCells: [], maximumMinor: "0" };
  const span = end - start;
  const slotCount = span + 1;
  const width = 0.8 / slotCount;
  return {
    maximumMinor: maximum.toString(),
    bars: parsed.map((day) => ({
      id: `spending:${day.date}`,
      date: day.date,
      x: (day.ordinal - start + 0.1) / slotCount,
      width,
      spendingHeight: ratio(day.spending, maximum),
      refundHeight: ratio(day.refunds, maximum),
    })),
    // Only dates with recorded purchases get a cell. Empty dates are not
    // represented as zero-spend days because imports can be incomplete.
    purchaseCells: parsed
      .filter((day) => day.spending > 0n)
      .map((day) => ({
        id: `purchase:${day.date}`,
        date: day.date,
        x: (day.ordinal - start + 0.1) / slotCount,
        width,
        intensity: ratio(day.spending, maximumPurchase),
      })),
  };
}
