import { isCalendarDate } from "./schedules.ts";
import type { MoneyDto } from "./money.ts";

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_SOURCE_LENGTH = 256;
const MAX_MINOR_DIGITS = 30;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const CURRENCY = /^[A-Z]{3}$/;
const CANONICAL_NONNEGATIVE_INTEGER = /^(?:0|[1-9]\d*)$/;
const CANONICAL_PERCENT = /^(?:0|[1-9]\d*)(?:\.(\d{1,6}))?$/;

export type MortgageRateType = "fixed" | "adjustable" | "unknown";
export type MortgageAmortization =
  | "fully-amortizing"
  | "interest-only"
  | "balloon"
  | "negative-amortization"
  | "unknown";
export type MortgagePaymentFrequency = "monthly" | "other" | "unknown";
export type MortgageInterestConvention =
  "monthly-note-rate" | "other" | "unknown";
export type MortgageServicingStatus =
  "current" | "delinquent" | "forbearance" | "modified" | "unknown";
export type ExtraPrincipalApplication = "principal-only" | "unknown";
export type PrepaymentPenalty = "none" | "known-not-modeled" | "unknown";

/**
 * Terms are bounded, dated evidence. They intentionally retain unsupported
 * loan and servicing facts and do not establish projection eligibility.
 */
export interface MortgageTermsDto {
  readonly mortgageId: string;
  /** Pins this term revision to one existing, immutable statement revision. */
  readonly statementRevision: number;
  readonly accountId: string;
  readonly currency: string;
  readonly rateType: MortgageRateType;
  readonly amortization: MortgageAmortization;
  readonly paymentFrequency: MortgagePaymentFrequency;
  readonly interestConvention: MortgageInterestConvention;
  readonly servicingStatus: MortgageServicingStatus;
  readonly originalPrincipal: MoneyDto | null;
  readonly originalTermMonths: number | null;
  readonly firstContractualPaymentOn: string | null;
  /** Contractual note rate, not APR; null when not known. */
  readonly annualInterestRatePercent: string | null;
  readonly monthlyPrincipalAndInterest: MoneyDto | null;
  readonly extraPrincipalApplication: ExtraPrincipalApplication;
  readonly prepaymentPenalty: PrepaymentPenalty;
  readonly effectiveOn: string;
  readonly source: string;
}

/** Public write contract; actor and receipt time belong to the service boundary. */
export interface SaveMortgageTermsRequest {
  readonly householdId: string;
  readonly requestId: string;
  readonly expectedRevision: number;
  readonly terms: MortgageTermsDto;
}

export class InvalidMortgageTermsRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidMortgageTermsRequestError";
  }
}

/** Strict parser for persisted mortgage-term evidence; unknown is never filled in. */
export function parseSaveMortgageTermsRequest(
  value: unknown,
): SaveMortgageTermsRequest {
  const object = record(value, "mortgage terms request");
  exactKeys(
    object,
    ["householdId", "requestId", "expectedRevision", "terms"],
    "mortgage terms request",
  );
  return {
    householdId: identifier(object.householdId, "householdId"),
    requestId: identifier(object.requestId, "requestId"),
    expectedRevision: nonnegativeRevision(
      object.expectedRevision,
      "expectedRevision",
    ),
    terms: terms(object.terms),
  };
}

export const saveMortgageTermsRequestSchema = Object.freeze({
  parse: parseSaveMortgageTermsRequest,
});

function terms(value: unknown): MortgageTermsDto {
  const object = record(value, "terms");
  exactKeys(
    object,
    [
      "mortgageId",
      "statementRevision",
      "accountId",
      "currency",
      "rateType",
      "amortization",
      "paymentFrequency",
      "interestConvention",
      "servicingStatus",
      "originalPrincipal",
      "originalTermMonths",
      "firstContractualPaymentOn",
      "annualInterestRatePercent",
      "monthlyPrincipalAndInterest",
      "extraPrincipalApplication",
      "prepaymentPenalty",
      "effectiveOn",
      "source",
    ],
    "terms",
  );
  const currency = currencyCode(object.currency, "terms.currency");
  const originalPrincipal = nullablePositiveMoney(
    object.originalPrincipal,
    "terms.originalPrincipal",
  );
  const monthlyPrincipalAndInterest = nullablePositiveMoney(
    object.monthlyPrincipalAndInterest,
    "terms.monthlyPrincipalAndInterest",
  );
  for (const amount of [originalPrincipal, monthlyPrincipalAndInterest]) {
    if (amount !== null && amount.currency !== currency) {
      fail("Known mortgage term money must use terms.currency.");
    }
  }
  return {
    mortgageId: identifier(object.mortgageId, "terms.mortgageId"),
    statementRevision: positiveRevision(
      object.statementRevision,
      "terms.statementRevision",
    ),
    accountId: identifier(object.accountId, "terms.accountId"),
    currency,
    rateType: enumValue(
      object.rateType,
      ["fixed", "adjustable", "unknown"],
      "terms.rateType",
    ),
    amortization: enumValue(
      object.amortization,
      [
        "fully-amortizing",
        "interest-only",
        "balloon",
        "negative-amortization",
        "unknown",
      ],
      "terms.amortization",
    ),
    paymentFrequency: enumValue(
      object.paymentFrequency,
      ["monthly", "other", "unknown"],
      "terms.paymentFrequency",
    ),
    interestConvention: enumValue(
      object.interestConvention,
      ["monthly-note-rate", "other", "unknown"],
      "terms.interestConvention",
    ),
    servicingStatus: enumValue(
      object.servicingStatus,
      ["current", "delinquent", "forbearance", "modified", "unknown"],
      "terms.servicingStatus",
    ),
    originalPrincipal,
    originalTermMonths: nullableTermMonths(
      object.originalTermMonths,
      "terms.originalTermMonths",
    ),
    firstContractualPaymentOn: nullableCalendarDate(
      object.firstContractualPaymentOn,
      "terms.firstContractualPaymentOn",
    ),
    annualInterestRatePercent: nullableNoteRate(
      object.annualInterestRatePercent,
      "terms.annualInterestRatePercent",
    ),
    monthlyPrincipalAndInterest,
    extraPrincipalApplication: enumValue(
      object.extraPrincipalApplication,
      ["principal-only", "unknown"],
      "terms.extraPrincipalApplication",
    ),
    prepaymentPenalty: enumValue(
      object.prepaymentPenalty,
      ["none", "known-not-modeled", "unknown"],
      "terms.prepaymentPenalty",
    ),
    effectiveOn: calendarDate(object.effectiveOn, "terms.effectiveOn"),
    source: source(object.source, "terms.source"),
  };
}

function nullablePositiveMoney(value: unknown, path: string): MoneyDto | null {
  if (value === null) return null;
  const object = record(value, path);
  exactKeys(object, ["currency", "minor"], path);
  const currency = currencyCode(object.currency, `${path}.currency`);
  if (
    typeof object.minor !== "string" ||
    object.minor.length > MAX_MINOR_DIGITS ||
    !CANONICAL_NONNEGATIVE_INTEGER.test(object.minor) ||
    object.minor === "0"
  ) {
    fail(
      `${path}.minor must be a positive canonical integer of at most ${MAX_MINOR_DIGITS} digits.`,
    );
  }
  return { currency, minor: object.minor };
}

function nullableTermMonths(value: unknown, path: string): number | null {
  if (value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 1_200
  ) {
    fail(`${path} must be an integer from 1 through 1200 or null.`);
  }
  return value;
}

function nullableCalendarDate(value: unknown, path: string): string | null {
  return value === null ? null : calendarDate(value, path);
}

function nullableNoteRate(value: unknown, path: string): string | null {
  return value === null ? null : noteRate(value, path);
}

function enumValue<T extends string>(
  value: unknown,
  options: readonly T[],
  path: string,
): T {
  if (typeof value !== "string" || !options.includes(value as T)) {
    fail(`${path} must be one of: ${options.join(", ")}.`);
  }
  return value as T;
}

function noteRate(value: unknown, path: string): string {
  if (typeof value !== "string")
    fail(`${path} must be a canonical decimal percent or null.`);
  const match = CANONICAL_PERCENT.exec(value);
  if (
    match === null ||
    value.length > 10 ||
    (match[1] !== undefined && match[1].endsWith("0"))
  ) {
    fail(
      `${path} must be a canonical decimal percent with at most six fractional digits.`,
    );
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

function currencyCode(value: unknown, path: string): string {
  if (typeof value !== "string" || !CURRENCY.test(value)) {
    fail(`${path} must be an uppercase ISO currency code.`);
  }
  return value;
}

function calendarDate(value: unknown, path: string): string {
  if (typeof value !== "string" || !isCalendarDate(value)) {
    fail(`${path} must be a real YYYY-MM-DD date.`);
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
    fail(
      `${path} must be a non-empty source string of at most ${MAX_SOURCE_LENGTH} characters.`,
    );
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
    fail(
      `${path} must be a stable identifier of at most ${MAX_IDENTIFIER_LENGTH} characters.`,
    );
  }
  return value;
}

function nonnegativeRevision(value: unknown, path: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    fail(`${path} must be a non-negative safe integer.`);
  }
  return value as number;
}

function positiveRevision(value: unknown, path: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    fail(`${path} must be a positive safe integer.`);
  }
  return value as number;
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    fail(`${path} must be a plain object.`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    fail(`${path} must be a plain object.`);
  }
  return value as Record<string, unknown>;
}

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  path: string,
): void {
  for (const key of Object.keys(value)) {
    if (!required.includes(key)) fail(`${path}.${key} is not allowed.`);
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) fail(`${path}.${key} is required.`);
  }
}

function fail(message: string): never {
  throw new InvalidMortgageTermsRequestError(message);
}
