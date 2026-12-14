import { isCalendarDate } from "./schedules.ts";
import type { MoneyDto } from "./money.ts";

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_SOURCE_LENGTH = 256;
const MAX_MINOR_DIGITS = 30;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const CURRENCY = /^[A-Z]{3}$/;
const CANONICAL_NONNEGATIVE_INTEGER = /^(?:0|[1-9]\d*)$/;
const CANONICAL_PERCENT = /^(?:0|[1-9]\d*)(?:\.(\d{1,6}))?$/;

/** A dated servicer statement snapshot, separate from original mortgage terms. */
export interface MortgageStatementDto {
  readonly id: string;
  readonly accountId: string;
  readonly obligationId: string;
  readonly planSetupRevision: number;
  readonly principal: MoneyDto;
  readonly asOfOn: string;
  readonly nextPaymentOn: string;
  /** Contractual note rate, not APR. */
  readonly annualInterestRatePercent: string;
  readonly monthlyPrincipalAndInterest: MoneyDto | null;
  readonly monthlyEscrow: MoneyDto | null;
  readonly monthlyMortgageInsurance: MoneyDto | null;
  readonly monthlyOtherCharges: MoneyDto | null;
  readonly totalMonthlyPayment: MoneyDto | null;
  readonly source: string;
}

/** Public write contract; actor, statement receipt time, and audit are server facts. */
export interface SaveMortgageStatementRequest {
  readonly householdId: string;
  readonly requestId: string;
  readonly expectedRevision: number;
  readonly statement: MortgageStatementDto;
}

export class InvalidMortgageStatementRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidMortgageStatementRequestError";
  }
}

/** Strictly parses a dated statement; nullable components stay unknown rather than zero. */
export function parseSaveMortgageStatementRequest(value: unknown): SaveMortgageStatementRequest {
  const object = record(value, "mortgage statement request");
  exactKeys(
    object,
    ["householdId", "requestId", "expectedRevision", "statement"],
    "mortgage statement request",
  );
  return {
    householdId: identifier(object.householdId, "householdId"),
    requestId: identifier(object.requestId, "requestId"),
    expectedRevision: nonnegativeRevision(object.expectedRevision, "expectedRevision"),
    statement: statement(object.statement),
  };
}

export const saveMortgageStatementRequestSchema = Object.freeze({
  parse: parseSaveMortgageStatementRequest,
});

export type MortgagePaymentBreakdownInput = Pick<
  MortgageStatementDto,
  | "monthlyPrincipalAndInterest"
  | "monthlyEscrow"
  | "monthlyMortgageInsurance"
  | "monthlyOtherCharges"
  | "totalMonthlyPayment"
>;

/** Projects entered payment evidence without distributing unknown components. */
export function projectMortgagePaymentBreakdown(
  currency: string,
  input: MortgagePaymentBreakdownInput,
) {
  if (!CURRENCY.test(currency)) fail("Invalid payment currency.");
  const components = [
    { key: "principal-interest", amount: input.monthlyPrincipalAndInterest },
    { key: "escrow", amount: input.monthlyEscrow },
    { key: "insurance", amount: input.monthlyMortgageInsurance },
    { key: "other", amount: input.monthlyOtherCharges },
  ] as const;
  const total = input.totalMonthlyPayment;
  for (const amount of [...components.map((item) => item.amount), total]) {
    if (
      amount !== null &&
      (amount.currency !== currency ||
        !CANONICAL_NONNEGATIVE_INTEGER.test(amount.minor) ||
        amount.minor.length > MAX_MINOR_DIGITS)
    )
      fail("Invalid payment amount or currency.");
  }
  const knownMinor = components.reduce(
    (sum, item) => sum + (item.amount ? BigInt(item.amount.minor) : 0n),
    0n,
  );
  const unknownCount = components.filter((item) => item.amount === null).length;
  const knownTotal = { currency, minor: knownMinor.toString() };
  const invalidPrincipal = input.monthlyPrincipalAndInterest?.minor === "0";
  const status = invalidPrincipal
    ? "invalid-principal"
    : total === null
      ? "unknown-total"
      : knownMinor > BigInt(total.minor) ||
          (unknownCount === 0 && knownMinor !== BigInt(total.minor))
        ? "mismatch"
        : unknownCount > 0
          ? "incomplete"
          : "matched";
  const unassigned =
    total !== null && unknownCount > 0 && knownMinor <= BigInt(total.minor)
      ? { currency, minor: (BigInt(total.minor) - knownMinor).toString() }
      : null;
  return { components, total, knownTotal, unknownCount, unassigned, status };
}

function statement(value: unknown): MortgageStatementDto {
  const object = record(value, "statement");
  exactKeys(
    object,
    [
      "id",
      "accountId",
      "obligationId",
      "planSetupRevision",
      "principal",
      "asOfOn",
      "nextPaymentOn",
      "annualInterestRatePercent",
      "monthlyPrincipalAndInterest",
      "monthlyEscrow",
      "monthlyMortgageInsurance",
      "monthlyOtherCharges",
      "totalMonthlyPayment",
      "source",
    ],
    "statement",
  );
  const principal = money(object.principal, "statement.principal");
  const asOfOn = calendarDate(object.asOfOn, "statement.asOfOn");
  const nextPaymentOn = calendarDate(object.nextPaymentOn, "statement.nextPaymentOn");
  if (nextPaymentOn <= asOfOn) fail("statement.nextPaymentOn must be after statement.asOfOn.");
  const monthlyPrincipalAndInterest = nullableMoney(
    object.monthlyPrincipalAndInterest,
    "statement.monthlyPrincipalAndInterest",
  );
  if (monthlyPrincipalAndInterest !== null && monthlyPrincipalAndInterest.minor === "0") {
    fail("statement.monthlyPrincipalAndInterest must be positive when known.");
  }
  const monthlyEscrow = nullableMoney(object.monthlyEscrow, "statement.monthlyEscrow");
  const monthlyMortgageInsurance = nullableMoney(
    object.monthlyMortgageInsurance,
    "statement.monthlyMortgageInsurance",
  );
  const monthlyOtherCharges = nullableMoney(
    object.monthlyOtherCharges,
    "statement.monthlyOtherCharges",
  );
  const totalMonthlyPayment = nullableMoney(
    object.totalMonthlyPayment,
    "statement.totalMonthlyPayment",
  );
  const amounts = [
    monthlyPrincipalAndInterest,
    monthlyEscrow,
    monthlyMortgageInsurance,
    monthlyOtherCharges,
    totalMonthlyPayment,
  ];
  for (const amount of amounts) {
    if (amount !== null && amount.currency !== principal.currency) {
      fail("Statement money amounts must use the principal currency.");
    }
  }
  if (amounts.every((amount) => amount !== null)) {
    const components =
      BigInt(monthlyPrincipalAndInterest!.minor) +
      BigInt(monthlyEscrow!.minor) +
      BigInt(monthlyMortgageInsurance!.minor) +
      BigInt(monthlyOtherCharges!.minor);
    if (components !== BigInt(totalMonthlyPayment!.minor)) {
      fail("Known monthly statement components must equal totalMonthlyPayment.");
    }
  } else if (totalMonthlyPayment !== null) {
    const knownComponents = [
      monthlyPrincipalAndInterest,
      monthlyEscrow,
      monthlyMortgageInsurance,
      monthlyOtherCharges,
    ].reduce((sum, amount) => sum + (amount === null ? 0n : BigInt(amount.minor)), 0n);
    if (knownComponents > BigInt(totalMonthlyPayment.minor)) {
      fail("Known monthly statement components cannot exceed totalMonthlyPayment.");
    }
  }
  return {
    id: identifier(object.id, "statement.id"),
    accountId: identifier(object.accountId, "statement.accountId"),
    obligationId: identifier(object.obligationId, "statement.obligationId"),
    planSetupRevision: positiveRevision(object.planSetupRevision, "statement.planSetupRevision"),
    principal,
    asOfOn,
    nextPaymentOn,
    annualInterestRatePercent: noteRate(
      object.annualInterestRatePercent,
      "statement.annualInterestRatePercent",
    ),
    monthlyPrincipalAndInterest,
    monthlyEscrow,
    monthlyMortgageInsurance,
    monthlyOtherCharges,
    totalMonthlyPayment,
    source: source(object.source, "statement.source"),
  };
}

function nullableMoney(value: unknown, path: string): MoneyDto | null {
  return value === null ? null : money(value, path);
}

function money(value: unknown, path: string): MoneyDto {
  const object = record(value, path);
  exactKeys(object, ["currency", "minor"], path);
  if (typeof object.currency !== "string" || !CURRENCY.test(object.currency))
    fail(`${path}.currency must be an uppercase ISO currency code.`);
  if (
    typeof object.minor !== "string" ||
    object.minor.length > MAX_MINOR_DIGITS ||
    !CANONICAL_NONNEGATIVE_INTEGER.test(object.minor)
  ) {
    fail(
      `${path}.minor must be a canonical nonnegative integer of at most ${MAX_MINOR_DIGITS} digits.`,
    );
  }
  return { currency: object.currency, minor: object.minor };
}

function noteRate(value: unknown, path: string): string {
  if (typeof value !== "string") fail(`${path} must be a canonical decimal percent.`);
  const match = CANONICAL_PERCENT.exec(value);
  if (match === null || value.length > 10 || (match[1] !== undefined && match[1].endsWith("0"))) {
    fail(`${path} must be a canonical decimal percent with at most six fractional digits.`);
  }
  const [whole, fraction = ""] = value.split(".");
  if (
    whole.length > 3 ||
    (whole.length === 3 && whole > "100") ||
    (whole === "100" && fraction.length > 0)
  ) {
    fail(`${path} must be from 0 through 100.`);
  }
  return value;
}

function source(value: unknown, path: string): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > MAX_SOURCE_LENGTH ||
    /[\u0000-\u001F\u007F]/.test(value)
  ) {
    fail(`${path} must be a non-empty source string of at most ${MAX_SOURCE_LENGTH} characters.`);
  }
  return value;
}

function identifier(value: unknown, path: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_IDENTIFIER_LENGTH ||
    !IDENTIFIER.test(value)
  ) {
    fail(`${path} must be a stable identifier of at most ${MAX_IDENTIFIER_LENGTH} characters.`);
  }
  return value;
}

function calendarDate(value: unknown, path: string): string {
  if (typeof value !== "string" || !isCalendarDate(value))
    fail(`${path} must be a real YYYY-MM-DD date.`);
  return value;
}

function nonnegativeRevision(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    fail(`${path} must be a non-negative safe integer.`);
  return value;
}

function positiveRevision(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    fail(`${path} must be a positive safe integer.`);
  return value;
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    fail(`${path} must be a plain object.`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) fail(`${path} must be a plain object.`);
  return value as Record<string, unknown>;
}

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  path: string,
): void {
  for (const key of Object.keys(value))
    if (!required.includes(key)) fail(`${path}.${key} is not allowed.`);
  for (const key of required) if (!Object.hasOwn(value, key)) fail(`${path}.${key} is required.`);
}

function fail(message: string): never {
  throw new InvalidMortgageStatementRequestError(message);
}
