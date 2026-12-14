import type {
  IncomePayDto,
  IncomeSourceDto,
  PayrollDeductionDto,
  SetupDraftDto,
  AvailableFundsEvidence,
  SetupObligationDto,
  SetupValue,
} from "./setup.ts";
import type { CalendarDate, CalendarDay, PaymentSchedule } from "./schedules.ts";
import { isCalendarDate } from "./schedules.ts";
import type { MoneyDto } from "./money.ts";

const MAX_ID_LENGTH = 128;
const MAX_LABEL_LENGTH = 256;
const MAX_TEXT_LENGTH = 512;
const MAX_TIME_ZONE_LENGTH = 128;
const MAX_INCOME_SOURCES = 100;
const MAX_OBLIGATIONS = 500;
const MAX_DEDUCTIONS = 64;
const MAX_IRREGULAR_DATES = 512;
const CURRENCY = /^[A-Z]{3}$/;
const MINOR = /^(?:0|[1-9]\d*|-[1-9]\d*)$/;

/** A deterministic boundary error for untrusted setup payloads. */
export class InvalidSetupDraftError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSetupDraftError";
  }
}

/**
 * Strictly parses a JSON-like setup draft. It accepts incomplete entries only
 * through the explicit `not-entered` status and never removes or invents data.
 */
export function parseSetupDraft(value: unknown): SetupDraftDto {
  const object = record(value, "setup draft");
  exactKeys(
    object,
    [
      "baseCurrency",
      "householdTimeZone",
      "asOfOn",
      "availableFunds",
      "incomeSources",
      "obligations",
      "emptyObligationsAcknowledged",
      ...(Object.hasOwn(object, "availableFundsEvidence") ? ["availableFundsEvidence"] : []),
    ],
    "setup draft",
  );

  const incomeSources = setupValue(
    object.incomeSources,
    (entry, path) => arrayOf(entry, path, MAX_INCOME_SOURCES, incomeSource),
    "incomeSources",
  );
  if (incomeSources.status !== "not-entered") {
    assertUniqueIds(incomeSources.value, "incomeSources");
  }
  const obligations = setupValue(
    object.obligations,
    (entry, path) => arrayOf(entry, path, MAX_OBLIGATIONS, obligation),
    "obligations",
  );
  if (obligations.status !== "not-entered") {
    assertUniqueIds(obligations.value, "obligations");
  }

  const baseCurrency = setupValue(object.baseCurrency, currency, "baseCurrency");
  const householdTimeZone = setupValue(
    object.householdTimeZone,
    (entry, path) => boundedString(entry, path, MAX_TIME_ZONE_LENGTH),
    "householdTimeZone",
  );
  const asOfOn = setupValue(object.asOfOn, calendarDate, "asOfOn");
  const availableFunds = setupValue(object.availableFunds, money, "availableFunds");
  const availableFundsEvidence = Object.hasOwn(object, "availableFundsEvidence")
    ? fundsEvidence(object.availableFundsEvidence)
    : undefined;
  if (availableFundsEvidence) {
    if (
      availableFunds.status !== "known" ||
      availableFunds.value.currency !== availableFundsEvidence.amount.currency ||
      availableFunds.value.minor !== availableFundsEvidence.amount.minor ||
      baseCurrency.status !== "known" ||
      baseCurrency.value !== availableFundsEvidence.amount.currency ||
      asOfOn.status !== "known" ||
      householdTimeZone.status !== "known" ||
      dateInTimeZone(availableFundsEvidence.observedAt, householdTimeZone.value) !== asOfOn.value
    )
      fail(
        "availableFundsEvidence must match the known available funds, currency, and household date.",
      );
  }
  return {
    baseCurrency,
    householdTimeZone,
    asOfOn,
    availableFunds,
    ...(availableFundsEvidence ? { availableFundsEvidence } : {}),
    incomeSources,
    obligations,
    emptyObligationsAcknowledged: boolean(
      object.emptyObligationsAcknowledged,
      "emptyObligationsAcknowledged",
    ),
  };
}

function fundsEvidence(value: unknown): AvailableFundsEvidence {
  const path = "availableFundsEvidence";
  const object = record(value, path);
  exactKeys(
    object,
    [
      "kind",
      "accountId",
      "balanceKind",
      "amount",
      "observedAt",
      "receivedAt",
      "snapshotId",
      "localConnectionId",
      "providerConnectionId",
      "providerAccountId",
    ],
    path,
  );
  if (object.kind !== "provider-account-balance") fail(`${path}.kind is not supported.`);
  if (object.balanceKind !== "available-balance" && object.balanceKind !== "balance")
    fail(`${path}.balanceKind is not supported.`);
  const amount = money(object.amount, `${path}.amount`);
  if (BigInt(amount.minor) < 0n) fail(`${path}.amount must be nonnegative.`);
  const observedAt = dateTime(object.observedAt, `${path}.observedAt`);
  const receivedAt = dateTime(object.receivedAt, `${path}.receivedAt`);
  return {
    kind: "provider-account-balance",
    accountId: identifier(object.accountId, `${path}.accountId`),
    balanceKind: object.balanceKind,
    amount,
    observedAt,
    receivedAt,
    snapshotId: identifier(object.snapshotId, `${path}.snapshotId`),
    localConnectionId: identifier(object.localConnectionId, `${path}.localConnectionId`),
    providerConnectionId: identifier(object.providerConnectionId, `${path}.providerConnectionId`),
    providerAccountId: identifier(object.providerAccountId, `${path}.providerAccountId`),
  };
}

function dateTime(value: unknown, path: string): string {
  const parsed = string(value, path);
  const epoch = Date.parse(parsed);
  if (!Number.isFinite(epoch) || new Date(epoch).toISOString() !== parsed)
    fail(`${path} must be a canonical ISO date-time.`);
  return parsed;
}

function dateInTimeZone(dateTime: string, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(dateTime));
    const part = (name: string) => parts.find((entry) => entry.type === name)?.value;
    const year = part("year");
    const month = part("month");
    const day = part("day");
    return year && month && day ? `${year}-${month}-${day}` : null;
  } catch {
    return null;
  }
}

/** Lightweight schema-shaped API for boundaries that prefer an object parser. */
export const setupDraftSchema = Object.freeze({ parse: parseSetupDraft });

function setupValue<T>(
  value: unknown,
  parseValue: (value: unknown, path: string) => T,
  path: string,
): SetupValue<T> {
  const object = record(value, path);
  const status = string(object.status, `${path}.status`);
  if (status === "not-entered") {
    exactKeys(object, ["status"], path);
    return { status };
  }
  if (status === "known" || status === "estimated") {
    exactKeys(object, ["status", "value"], path);
    return { status, value: parseValue(object.value, `${path}.value`) };
  }
  fail(`${path}.status must be known, estimated, or not-entered.`);
}

function incomeSource(value: unknown, path: string): IncomeSourceDto {
  const object = record(value, path);
  exactKeys(object, ["id", "label", "schedule", "pay"], path);
  return {
    id: identifier(object.id, `${path}.id`),
    label: boundedString(object.label, `${path}.label`, MAX_LABEL_LENGTH),
    schedule: schedule(object.schedule, `${path}.schedule`),
    pay: incomePay(object.pay, `${path}.pay`),
  };
}

function incomePay(value: unknown, path: string): IncomePayDto {
  const object = record(value, path);
  const mode = string(object.mode, `${path}.mode`);
  if (mode === "net") {
    exactKeys(object, ["mode", "takeHome"], path);
    return { mode, takeHome: setupValue(object.takeHome, money, `${path}.takeHome`) };
  }
  if (mode === "gross") {
    exactKeys(object, ["mode", "grossPay", "payrollDeductions"], path);
    const payrollDeductions = setupValue(
      object.payrollDeductions,
      (entry, itemPath) => arrayOf(entry, itemPath, MAX_DEDUCTIONS, deduction),
      `${path}.payrollDeductions`,
    );
    if (payrollDeductions.status !== "not-entered") {
      assertUniqueIds(payrollDeductions.value, `${path}.payrollDeductions`);
    }
    return {
      mode,
      grossPay: setupValue(object.grossPay, money, `${path}.grossPay`),
      payrollDeductions,
    };
  }
  fail(`${path}.mode must be net or gross.`);
}

function deduction(value: unknown, path: string): PayrollDeductionDto {
  const object = record(value, path);
  exactKeys(object, ["id", "amount"], path);
  return {
    id: identifier(object.id, `${path}.id`),
    amount: money(object.amount, `${path}.amount`),
  };
}

function obligation(value: unknown, path: string): SetupObligationDto {
  const object = record(value, path);
  exactKeys(object, ["id", "label", "amount", "schedule", "nextDueOn", "essential"], path);
  return {
    id: identifier(object.id, `${path}.id`),
    label: boundedString(object.label, `${path}.label`, MAX_LABEL_LENGTH),
    amount: setupValue(object.amount, money, `${path}.amount`),
    schedule: schedule(object.schedule, `${path}.schedule`),
    nextDueOn: calendarDate(object.nextDueOn, `${path}.nextDueOn`),
    essential: boolean(object.essential, `${path}.essential`),
  };
}

function money(value: unknown, path: string): MoneyDto {
  const object = record(value, path);
  exactKeys(object, ["currency", "minor"], path);
  const minor = string(object.minor, `${path}.minor`);
  if (!MINOR.test(minor)) fail(`${path}.minor must be a canonical base-10 integer string.`);
  return { currency: currency(object.currency, `${path}.currency`), minor };
}

function schedule(value: unknown, path: string): PaymentSchedule {
  const object = record(value, path);
  const kind = string(object.kind, `${path}.kind`);
  if (kind === "weekly" || kind === "fortnightly") {
    exactKeys(object, ["kind", "anchorOn"], path);
    return { kind, anchorOn: calendarDate(object.anchorOn, `${path}.anchorOn`) };
  }
  if (kind === "monthly") {
    exactKeys(object, ["kind", "day"], path);
    return { kind, day: calendarDay(object.day, `${path}.day`) };
  }
  if (kind === "semimonthly") {
    exactKeys(object, ["kind", "firstDay", "secondDay"], path);
    const firstDay = calendarDay(object.firstDay, `${path}.firstDay`);
    const secondDay = calendarDay(object.secondDay, `${path}.secondDay`);
    if (sameDay(firstDay, secondDay)) fail(`${path} requires two different calendar day policies.`);
    return { kind, firstDay, secondDay };
  }
  if (kind === "irregular") {
    exactKeys(object, ["kind", "expectedOn"], path);
    const expectedOn = arrayOf(
      object.expectedOn,
      `${path}.expectedOn`,
      MAX_IRREGULAR_DATES,
      calendarDate,
    );
    if (new Set(expectedOn).size !== expectedOn.length)
      fail(`${path}.expectedOn cannot include duplicate dates.`);
    return { kind, expectedOn };
  }
  fail(`${path}.kind is not a supported payment schedule.`);
}

function calendarDay(value: unknown, path: string): CalendarDay {
  const object = record(value, path);
  const policy = string(object.policy, `${path}.policy`);
  if (policy === "last-day") {
    exactKeys(object, ["policy"], path);
    return { policy };
  }
  if (policy === "exact-day") {
    exactKeys(object, ["policy", "day"], path);
    const day = number(object.day, `${path}.day`);
    if (!Number.isInteger(day) || day < 1 || day > 28) {
      fail(`${path}.day must be an integer from 1 through 28.`);
    }
    return { policy, day };
  }
  fail(`${path}.policy must be exact-day or last-day.`);
}

function sameDay(left: CalendarDay, right: CalendarDay): boolean {
  if (left.policy !== right.policy) return false;
  if (left.policy === "last-day") return true;
  return right.policy === "exact-day" && left.day === right.day;
}

function calendarDate(value: unknown, path: string): CalendarDate {
  const date = string(value, path);
  if (!isCalendarDate(date)) fail(`${path} must be a real YYYY-MM-DD date.`);
  return date;
}

function currency(value: unknown, path: string): string {
  const code = string(value, path);
  if (!CURRENCY.test(code)) fail(`${path} must be a three-letter uppercase currency code.`);
  return code;
}

function identifier(value: unknown, path: string): string {
  const id = boundedString(value, path, MAX_ID_LENGTH);
  if (id.trim().length === 0) fail(`${path} is required.`);
  return id;
}

function boundedString(value: unknown, path: string, maximum: number): string {
  const parsed = string(value, path);
  if (parsed.length > maximum) fail(`${path} must be at most ${maximum} characters.`);
  return parsed;
}

function arrayOf<T>(
  value: unknown,
  path: string,
  maximum: number,
  parseItem: (value: unknown, path: string) => T,
): readonly T[] {
  if (!Array.isArray(value)) fail(`${path} must be an array.`);
  if (value.length > maximum) fail(`${path} must contain at most ${maximum} items.`);
  return value.map((item, index) => parseItem(item, `${path}[${index}]`));
}

function assertUniqueIds(values: readonly Readonly<{ id: string }>[], path: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value.id)) fail(`${path} cannot include duplicate id ${value.id}.`);
    seen.add(value.id);
  }
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    fail(`${path} must be an object.`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    fail(`${path} must be a plain object.`);
  }
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[], path: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail(`${path}.${key} is not allowed.`);
  }
  for (const key of allowed) {
    if (!(key in value)) fail(`${path}.${key} is required.`);
  }
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string") fail(`${path} must be a string.`);
  return value;
}

function number(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    fail(`${path} must be a finite number.`);
  return value;
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(`${path} must be a boolean.`);
  return value;
}

function fail(message: string): never {
  throw new InvalidSetupDraftError(message);
}
