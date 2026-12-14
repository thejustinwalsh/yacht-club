import type { MoneyDto } from "./money.ts";

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const CURRENCY = /^[A-Z]{3}$/;
const INTEGER = /^(?:0|[1-9]\d*)$/;
const MAX_IDENTIFIER_LENGTH = 128;
const MAX_MINOR_DIGITS = 30;

export type MonthlyMortgagePayoffRequest = {
  readonly householdId: string;
  readonly mortgageId: string;
  readonly statementRevision: number;
  readonly termsRevision: number;
  readonly extraMonthlyPrincipal: MoneyDto;
};
export type SavedStrategyMortgagePayoffRequest = Readonly<{
  readonly householdId: string;
  readonly mortgageId: string;
  readonly statementRevision: number;
  readonly termsRevision: number;
  readonly mode: "saved-strategy";
  readonly strategyRevision: number;
}>;
export type MortgagePayoffRequest =
  | MonthlyMortgagePayoffRequest
  | SavedStrategyMortgagePayoffRequest;

export function isSavedStrategyMortgagePayoffRequest(
  input: MortgagePayoffRequest,
): input is SavedStrategyMortgagePayoffRequest {
  return "mode" in input && input.mode === "saved-strategy";
}

export class InvalidMortgagePayoffRequestError extends TypeError {
  override name = "InvalidMortgagePayoffRequestError";
}

export function parseMortgagePayoffRequest(value: unknown): MortgagePayoffRequest {
  const object = record(value, "mortgage payoff request");
  const base = {
    householdId: identifier(object.householdId, "householdId"),
    mortgageId: identifier(object.mortgageId, "mortgageId"),
    statementRevision: positiveRevision(object.statementRevision, "statementRevision"),
    termsRevision: positiveRevision(object.termsRevision, "termsRevision"),
  };
  if (object.mode === "saved-strategy") {
    exactKeys(
      object,
      [
        "householdId",
        "mortgageId",
        "statementRevision",
        "termsRevision",
        "mode",
        "strategyRevision",
      ],
      "mortgage payoff request",
    );
    if (
      typeof object.strategyRevision !== "number" ||
      !Number.isSafeInteger(object.strategyRevision) ||
      object.strategyRevision < 0
    )
      fail("strategyRevision must be zero or a positive safe integer.");
    return { ...base, mode: "saved-strategy", strategyRevision: object.strategyRevision };
  }
  exactKeys(
    object,
    ["householdId", "mortgageId", "statementRevision", "termsRevision", "extraMonthlyPrincipal"],
    "mortgage payoff request",
  );
  return {
    ...base,
    extraMonthlyPrincipal: money(object.extraMonthlyPrincipal, "extraMonthlyPrincipal"),
  };
}

export const mortgagePayoffRequestSchema = Object.freeze({
  parse: parseMortgagePayoffRequest,
});

function money(value: unknown, label: string): MoneyDto {
  const object = record(value, label);
  exactKeys(object, ["currency", "minor"], label);
  if (typeof object.currency !== "string" || !CURRENCY.test(object.currency)) {
    fail(`${label}.currency must be an uppercase ISO currency code.`);
  }
  if (
    typeof object.minor !== "string" ||
    object.minor.length > MAX_MINOR_DIGITS ||
    !INTEGER.test(object.minor)
  ) {
    fail(
      `${label}.minor must be a canonical nonnegative integer of at most ${MAX_MINOR_DIGITS} digits.`,
    );
  }
  return { currency: object.currency, minor: object.minor };
}

function identifier(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_IDENTIFIER_LENGTH ||
    !IDENTIFIER.test(value)
  ) {
    fail(`${label} must be a bounded identifier.`);
  }
  return value;
}

function positiveRevision(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    fail(`${label} must be a positive safe integer.`);
  }
  return value;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    fail(`${label} must be a plain object.`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    fail(`${label} must be a plain object.`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  for (const key of Object.keys(value))
    if (!keys.includes(key)) fail(`${label}.${key} is not allowed.`);
  for (const key of keys) if (!Object.hasOwn(value, key)) fail(`${label}.${key} is required.`);
}

function fail(message: string): never {
  throw new InvalidMortgagePayoffRequestError(message);
}
