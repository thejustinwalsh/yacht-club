import type { MortgageStatementDto } from "./mortgage-statement.ts";
import { parseSaveMortgageStatementRequest } from "./mortgage-statement.ts";
import type { MortgageTermsDto } from "./mortgage-terms.ts";
import { parseSaveMortgageTermsRequest } from "./mortgage-terms.ts";
import { isCalendarDate } from "./schedules.ts";

export interface StoredMortgageTermsEvidence {
  readonly terms: MortgageTermsDto;
  readonly revision: number;
}

export interface StoredMortgageStatementEvidence {
  readonly statement: MortgageStatementDto;
  readonly revision: number;
}

/** Bounded saved evidence only; it deliberately contains no model or funds. */
export interface MortgageEligibilityInput {
  readonly terms: StoredMortgageTermsEvidence | null;
  readonly statement: StoredMortgageStatementEvidence;
  /** Household calendar date, supplied by the authoritative plan. */
  readonly asOfOn: string;
}

export type MortgageEligibilityBlocker =
  | "terms-missing"
  | "terms-statement-revision-stale"
  | "terms-statement-mortgage-mismatch"
  | "terms-statement-account-mismatch"
  | "terms-statement-currency-mismatch"
  | "terms-effective-after-household-as-of"
  | "statement-after-household-as-of"
  | "rate-type-not-fixed"
  | "amortization-not-fully-amortizing"
  | "payment-frequency-not-monthly"
  | "interest-convention-not-monthly-note-rate"
  | "servicing-status-not-current"
  | "original-principal-unknown"
  | "original-term-months-unknown"
  | "first-contractual-payment-date-unknown"
  | "terms-note-rate-unknown"
  | "terms-monthly-principal-and-interest-unknown"
  | "statement-monthly-principal-and-interest-unknown"
  | "note-rate-mismatch"
  | "monthly-principal-and-interest-mismatch"
  | "prepayment-penalty-unknown"
  | "prepayment-penalty-known-not-modeled"
  | "extra-principal-application-unknown";

export type MortgageEligibilityAssessment =
  | Readonly<{
      status: "requires-reconciliation";
      blockers: readonly [];
    }>
  | Readonly<{
      status: "unavailable";
      blockers: readonly MortgageEligibilityBlocker[];
    }>;

export class InvalidMortgageEligibilityInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidMortgageEligibilityInputError";
  }
}

/**
 * Checks whether saved evidence is eligible for a later reconciliation step.
 * It never reconciles a balance, creates a model, or changes cash reservations.
 */
export function assessMortgageEligibility(
  input: unknown,
): MortgageEligibilityAssessment {
  const parsed = parseInput(input);
  const blockers: MortgageEligibilityBlocker[] = [];

  if (parsed.statement.statement.asOfOn > parsed.asOfOn) {
    blockers.push("statement-after-household-as-of");
  }

  if (parsed.terms === null) {
    blockers.push("terms-missing");
  } else {
    const { terms } = parsed.terms;
    const { statement } = parsed.statement;

    if (terms.statementRevision !== parsed.statement.revision) {
      blockers.push("terms-statement-revision-stale");
    }
    if (terms.mortgageId !== statement.id) {
      blockers.push("terms-statement-mortgage-mismatch");
    }
    if (terms.accountId !== statement.accountId) {
      blockers.push("terms-statement-account-mismatch");
    }
    if (terms.currency !== statement.principal.currency) {
      blockers.push("terms-statement-currency-mismatch");
    }
    // A source may legitimately predate a statement; only the household date
    // determines whether either evidence item is usable in this snapshot.
    if (terms.effectiveOn > parsed.asOfOn) {
      blockers.push("terms-effective-after-household-as-of");
    }
    if (terms.rateType !== "fixed") blockers.push("rate-type-not-fixed");
    if (terms.amortization !== "fully-amortizing") {
      blockers.push("amortization-not-fully-amortizing");
    }
    if (terms.paymentFrequency !== "monthly") {
      blockers.push("payment-frequency-not-monthly");
    }
    if (terms.interestConvention !== "monthly-note-rate") {
      blockers.push("interest-convention-not-monthly-note-rate");
    }
    if (terms.servicingStatus !== "current") {
      blockers.push("servicing-status-not-current");
    }
    if (terms.originalPrincipal === null) {
      blockers.push("original-principal-unknown");
    }
    if (terms.originalTermMonths === null) {
      blockers.push("original-term-months-unknown");
    }
    if (terms.firstContractualPaymentOn === null) {
      blockers.push("first-contractual-payment-date-unknown");
    }
    if (terms.annualInterestRatePercent === null) {
      blockers.push("terms-note-rate-unknown");
    } else if (
      terms.annualInterestRatePercent !== statement.annualInterestRatePercent
    ) {
      blockers.push("note-rate-mismatch");
    }
    if (terms.monthlyPrincipalAndInterest === null) {
      blockers.push("terms-monthly-principal-and-interest-unknown");
    }
    if (statement.monthlyPrincipalAndInterest === null) {
      blockers.push("statement-monthly-principal-and-interest-unknown");
    }
    if (
      terms.monthlyPrincipalAndInterest !== null &&
      statement.monthlyPrincipalAndInterest !== null &&
      (terms.monthlyPrincipalAndInterest.currency !==
        statement.monthlyPrincipalAndInterest.currency ||
        terms.monthlyPrincipalAndInterest.minor !==
          statement.monthlyPrincipalAndInterest.minor)
    ) {
      blockers.push("monthly-principal-and-interest-mismatch");
    }
    if (terms.prepaymentPenalty === "unknown") {
      blockers.push("prepayment-penalty-unknown");
    } else if (terms.prepaymentPenalty === "known-not-modeled") {
      blockers.push("prepayment-penalty-known-not-modeled");
    }
    if (terms.extraPrincipalApplication !== "principal-only") {
      blockers.push("extra-principal-application-unknown");
    }
  }

  return blockers.length === 0
    ? Object.freeze({
        status: "requires-reconciliation" as const,
        blockers: Object.freeze([]) as readonly [],
      })
    : Object.freeze({
        status: "unavailable" as const,
        blockers: Object.freeze(blockers),
      });
}

function parseInput(value: unknown): MortgageEligibilityInput {
  const input = record(value, "mortgage eligibility input");
  exactKeys(
    input,
    ["terms", "statement", "asOfOn"],
    "mortgage eligibility input",
  );
  if (typeof input.asOfOn !== "string" || !isCalendarDate(input.asOfOn)) {
    fail("mortgage eligibility input.asOfOn must be a real YYYY-MM-DD date.");
  }
  const statementEntry = evidence(input.statement, "statement");
  const statement = parseSaveMortgageStatementRequest({
    householdId: "eligibility-household",
    requestId: "eligibility-statement",
    expectedRevision: 0,
    statement: statementEntry.terms,
  }).statement;
  if (input.terms === null) {
    return {
      terms: null,
      statement: { statement, revision: statementEntry.revision },
      asOfOn: input.asOfOn,
    };
  }
  const termsEntry = evidence(input.terms, "terms");
  const terms = parseSaveMortgageTermsRequest({
    householdId: "eligibility-household",
    requestId: "eligibility-terms",
    expectedRevision: 0,
    terms: termsEntry.terms,
  }).terms;
  return {
    terms: { terms, revision: termsEntry.revision },
    statement: { statement, revision: statementEntry.revision },
    asOfOn: input.asOfOn,
  };
}

function evidence(
  value: unknown,
  label: string,
): Readonly<{ terms: unknown; revision: number }> {
  const entry = record(value, `mortgage eligibility ${label}`);
  exactKeys(entry, [label, "revision"], `mortgage eligibility ${label}`);
  const revision = entry.revision;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  ) {
    fail(
      `mortgage eligibility ${label}.revision must be a positive safe integer.`,
    );
  }
  return { terms: entry[label], revision };
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    fail(`${label} must be a plain object.`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    fail(`${label} must be a plain object.`);
  }
  return value as Record<string, unknown>;
}

function exactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
  label: string,
): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) fail(`${label}.${key} is not allowed.`);
  }
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) fail(`${label}.${key} is required.`);
  }
}

function fail(message: string): never {
  throw new InvalidMortgageEligibilityInputError(message);
}
