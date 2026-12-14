import { moneyFromDto, type MoneyDto } from "./money.ts";
import { assertCalendarDate, type CalendarDate } from "./schedules.ts";

export type PreparedReserveReviewDraft = Readonly<{
  id: string;
  label: string;
  months: number | null;
  monthlySpending: MoneyDto | null;
  minimum: MoneyDto | null;
  reportedBalance: MoneyDto | null;
  reportedBalanceOn: CalendarDate | null;
  source: string;
}>;

/** Strict, bounded parser for a proposed reserve review. Missing source evidence stays null. */
export function parsePreparedReserveReviewDraft(value: unknown): PreparedReserveReviewDraft {
  const fail = (): never => {
    throw new TypeError("Prepared reserve review is invalid.");
  };
  const object = record(value);
  const keys = [
    "id",
    "label",
    "months",
    "monthlySpending",
    "minimum",
    "reportedBalance",
    "reportedBalanceOn",
    "source",
  ];
  if (
    !object ||
    Object.keys(object).length !== keys.length ||
    Object.keys(object).some((key) => !keys.includes(key))
  )
    return fail();
  if (!token(object.id, 128) || !text(object.label, 160) || !text(object.source, 256))
    return fail();
  const monthsValue = object.months;
  if (
    monthsValue !== null &&
    (typeof monthsValue !== "number" ||
      !Number.isSafeInteger(monthsValue) ||
      monthsValue < 1 ||
      monthsValue > 120)
  )
    return fail();
  const monthlySpending = parseMoney(object.monthlySpending);
  const minimum = parseMoney(object.minimum);
  const reportedBalance = parseMoney(object.reportedBalance);
  if (object.monthlySpending !== null && !monthlySpending) return fail();
  if (object.minimum !== null && !minimum) return fail();
  if (object.reportedBalance !== null && !reportedBalance) return fail();
  const amounts = [monthlySpending, minimum, reportedBalance].filter(
    (amount): amount is MoneyDto => amount !== null,
  );
  if (amounts.some((amount) => amount.currency !== amounts[0]?.currency)) return fail();
  let reportedBalanceOn: CalendarDate | null = null;
  if (object.reportedBalanceOn !== null) {
    if (typeof object.reportedBalanceOn !== "string") return fail();
    try {
      assertCalendarDate(object.reportedBalanceOn);
    } catch {
      return fail();
    }
    reportedBalanceOn = object.reportedBalanceOn;
  }
  if (reportedBalance === null && reportedBalanceOn !== null) return fail();
  return {
    id: object.id,
    label: object.label,
    months: monthsValue,
    monthlySpending,
    minimum,
    reportedBalance,
    reportedBalanceOn,
    source: object.source,
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function token(value: unknown, max: number): value is string {
  return (
    typeof value === "string" && value.length <= max && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)
  );
}
function text(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}
function parseMoney(value: unknown): MoneyDto | null {
  const object = record(value);
  if (
    !object ||
    Object.keys(object).length !== 2 ||
    typeof object.currency !== "string" ||
    !/^[A-Z]{3}$/.test(object.currency) ||
    typeof object.minor !== "string" ||
    object.minor.length > 64
  )
    return null;
  try {
    const parsed = moneyFromDto({ currency: object.currency, minor: object.minor });
    if (parsed.minor < 0n) return null;
    return { currency: object.currency, minor: object.minor };
  } catch {
    return null;
  }
}
