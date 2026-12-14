import {
  assessMortgageEligibility,
  type MortgageEligibilityBlocker,
  type MortgageEligibilityAssessment,
  type MortgageEligibilityInput,
} from "./mortgage-eligibility.ts";
import {
  InvalidMortgageProjectionInputError,
  projectFixedRateMortgage,
} from "./mortgage-projection.ts";
import type { MoneyDto } from "./money.ts";

export interface SignedMoneyDto {
  readonly currency: string;
  /** Signed minor-unit difference: observed minus expected. */
  readonly minor: string;
}

export type MortgageReconciliationUnavailableReason =
  | Readonly<{
      kind: "eligibility";
      blockers: readonly MortgageEligibilityBlocker[];
    }>
  | Readonly<{
      kind: "unsupported-original-schedule";
      scheduleStatus: "non-amortizing" | "horizon-exceeded";
    }>
  | Readonly<{ kind: "schedule-calendar-out-of-range" }>
  | Readonly<{ kind: "next-payment-outside-schedule" }>
  | Readonly<{
      kind: "statement-cutoff-outside-payment-period";
      previousScheduledPaymentOn: string | null;
      nextPaymentOn: string;
    }>;

export interface MortgageReconciliationBase {
  readonly eligibility: MortgageEligibilityAssessment;
  readonly statementRevision: number;
  readonly termsRevision: number;
  readonly assumption: "no-historical-extra-or-missed-payments";
}

export type MortgageReconciliationResult =
  | Readonly<
      MortgageReconciliationBase & {
        readonly status: "unavailable";
        readonly reason: MortgageReconciliationUnavailableReason;
      }
    >
  | Readonly<
      MortgageReconciliationBase & {
        readonly status:
          "matches-contractual-schedule" | "differs-from-contractual-schedule";
        readonly expectedPrincipal: MoneyDto;
        readonly observedPrincipal: MoneyDto;
        readonly difference: SignedMoneyDto;
        readonly scheduledPaymentsBeforeStatement: number;
        readonly nextPaymentOn: string;
      }
    >;

/**
 * Compares a statement balance with the original contractual fixed-rate
 * schedule. This does not verify payment history, recast a loan, or produce a
 * payoff quote; it only reports the exact balance difference at a boundary.
 */
export function reconcileMortgageBalance(
  input: MortgageEligibilityInput,
): MortgageReconciliationResult {
  const eligibility = assessMortgageEligibility(input);
  const statementRevision = input.statement.revision;
  const termsRevision = input.terms?.revision ?? 0;
  const base = {
    eligibility,
    statementRevision,
    termsRevision,
    assumption: "no-historical-extra-or-missed-payments" as const,
  };

  if (eligibility.status === "unavailable") {
    return Object.freeze({
      ...base,
      status: "unavailable" as const,
      reason: {
        kind: "eligibility" as const,
        blockers: eligibility.blockers,
      },
    });
  }

  // Eligibility's discriminant guarantees these values are present. Keep the
  // explicit check so this function remains safe if the contract evolves.
  const terms = input.terms?.terms;
  if (
    terms === undefined ||
    terms.originalPrincipal === null ||
    terms.originalTermMonths === null ||
    terms.firstContractualPaymentOn === null ||
    terms.annualInterestRatePercent === null ||
    terms.monthlyPrincipalAndInterest === null
  ) {
    throw new Error(
      "Mortgage eligibility invariant violated: required schedule facts are missing.",
    );
  }
  const statement = input.statement.statement;
  const zero = { currency: terms.currency, minor: "0" };
  let projection;
  try {
    projection = projectFixedRateMortgage({
      principal: terms.originalPrincipal,
      annualInterestRatePercent: terms.annualInterestRatePercent,
      monthlyPrincipalAndInterest: terms.monthlyPrincipalAndInterest,
      monthlyEscrow: zero,
      extraMonthlyPrincipal: zero,
      firstPaymentOn: terms.firstContractualPaymentOn,
      maxPayments: terms.originalTermMonths,
    });
  } catch (error) {
    if (error instanceof InvalidMortgageProjectionInputError) {
      return unavailable(base, { kind: "schedule-calendar-out-of-range" });
    }
    throw error;
  }

  if (
    projection.status === "non-amortizing" ||
    projection.status === "horizon-exceeded"
  ) {
    return unavailable(base, {
      kind: "unsupported-original-schedule",
      scheduleStatus: projection.status,
    });
  }

  const row = projection.rows.find(
    (candidate) => candidate.paymentOn === statement.nextPaymentOn,
  );
  if (row === undefined) {
    return unavailable(base, { kind: "next-payment-outside-schedule" });
  }

  const rowIndex = projection.rows.indexOf(row);
  const previous = rowIndex > 0 ? projection.rows[rowIndex - 1] : undefined;
  if (previous !== undefined && statement.asOfOn < previous.paymentOn) {
    return unavailable(base, {
      kind: "statement-cutoff-outside-payment-period",
      previousScheduledPaymentOn: previous.paymentOn,
      nextPaymentOn: statement.nextPaymentOn,
    });
  }

  const expectedPrincipal = row.openingPrincipal;
  const observedMinor = BigInt(statement.principal.minor);
  const expectedMinor = BigInt(expectedPrincipal.minor);
  const delta = observedMinor - expectedMinor;
  const result = {
    ...base,
    status: (delta === 0n
      ? "matches-contractual-schedule"
      : "differs-from-contractual-schedule") as
      "matches-contractual-schedule" | "differs-from-contractual-schedule",
    expectedPrincipal,
    observedPrincipal: statement.principal,
    difference: {
      currency: statement.principal.currency,
      minor: delta.toString(),
    },
    scheduledPaymentsBeforeStatement: projection.rows.filter(
      (candidate) => candidate.paymentOn <= statement.asOfOn,
    ).length,
    nextPaymentOn: statement.nextPaymentOn,
  };
  return Object.freeze(result);
}

function unavailable(
  base: MortgageReconciliationBase,
  reason: MortgageReconciliationUnavailableReason,
): MortgageReconciliationResult {
  return Object.freeze({ ...base, status: "unavailable" as const, reason });
}
