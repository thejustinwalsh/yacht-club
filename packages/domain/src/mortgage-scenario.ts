import type { MoneyDto } from "./money.ts";
import {
  projectFixedRateMortgage,
  type FixedRateMortgageInput,
} from "./mortgage-projection.ts";
import {
  parseSaveMortgageStatementRequest,
  type MortgageStatementDto,
} from "./mortgage-statement.ts";

const CANONICAL_PERCENT = /^(?:0|[1-9]\d*)(?:\.(\d{1,6}))?$/;

/** A separately confirmed model; a statement alone does not establish one. */
export interface ConfirmedFixedRateMonthlyMortgageModelDto {
  readonly kind: "fixed-rate-note-monthly";
  readonly confirmed: true;
  /** Contractual note rate, independently confirmed; never an APR. */
  readonly annualInterestRatePercent: string;
  readonly maxPayments: number;
}

export interface MortgageScenarioReadinessInput {
  readonly statement: MortgageStatementDto;
  /** Null means the household has not confirmed a supported fixed-rate model. */
  readonly model: ConfirmedFixedRateMonthlyMortgageModelDto | null;
}

export type MortgageScenarioUnavailableReason =
  | "fixed-rate-monthly-model-unconfirmed"
  | "model-rate-mismatch"
  | "monthly-principal-and-interest-unknown"
  | "monthly-escrow-unknown"
  | "monthly-mortgage-insurance-unknown"
  | "monthly-other-charges-unknown";

/** Inputs shared by baseline and extra-principal comparison scenarios. */
export type ComparableMortgageScenarioInput = Omit<
  FixedRateMortgageInput,
  "extraMonthlyPrincipal"
>;

/**
 * Charges that are known from the statement but deliberately excluded from the
 * first fixed-rate engine's total cash projection.
 */
export interface MortgageScenarioSeparateChargesDto {
  readonly monthlyMortgageInsurance: MoneyDto;
  readonly monthlyOtherCharges: MoneyDto;
  readonly statementTotalMonthlyPayment: MoneyDto | null;
  readonly projectionCashFlow: "principal-and-interest-plus-escrow-only";
}

export type MortgageScenarioReadiness =
  | Readonly<{
      /** Inputs are structurally usable; no balance or loan reconciliation occurred. */
      status: "inputs-ready";
      unavailableReasons: readonly [];
      comparableInput: ComparableMortgageScenarioInput;
      separateKnownCharges: MortgageScenarioSeparateChargesDto;
      reconciliation: "not-assessed";
    }>
  | Readonly<{
      status: "unavailable";
      unavailableReasons: readonly MortgageScenarioUnavailableReason[];
      comparableInput: null;
      separateKnownCharges: null;
    }>;

export class InvalidMortgageScenarioInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidMortgageScenarioInputError";
  }
}

/**
 * Converts dated statement evidence into comparable projection inputs only
 * after a household explicitly confirms the supported note-rate model. This
 * reports only structural input readiness: it does not reconcile a balance to
 * a loan schedule, establish that a loan is supported, or authorize a
 * projection. It never treats a missing statement component as zero or
 * includes mortgage insurance/other charges in the engine's cash total.
 */
export function assessMortgageScenarioReadiness(
  input: MortgageScenarioReadinessInput,
): MortgageScenarioReadiness {
  const statement = normalizedStatement(input?.statement);
  const reasons: MortgageScenarioUnavailableReason[] = [];
  const model = input?.model;

  if (model === null || model === undefined) {
    reasons.push("fixed-rate-monthly-model-unconfirmed");
  } else {
    assertConfirmedModel(model);
    if (
      model.annualInterestRatePercent !== statement.annualInterestRatePercent
    ) {
      reasons.push("model-rate-mismatch");
    }
  }
  if (statement.monthlyPrincipalAndInterest === null) {
    reasons.push("monthly-principal-and-interest-unknown");
  }
  if (statement.monthlyEscrow === null) reasons.push("monthly-escrow-unknown");
  if (statement.monthlyMortgageInsurance === null) {
    reasons.push("monthly-mortgage-insurance-unknown");
  }
  if (statement.monthlyOtherCharges === null) {
    reasons.push("monthly-other-charges-unknown");
  }

  if (reasons.length > 0) {
    return Object.freeze({
      status: "unavailable" as const,
      unavailableReasons: Object.freeze(reasons),
      comparableInput: null,
      separateKnownCharges: null,
    });
  }

  const comparableInput: ComparableMortgageScenarioInput = Object.freeze({
    principal: statement.principal,
    annualInterestRatePercent: model!.annualInterestRatePercent,
    monthlyPrincipalAndInterest: statement.monthlyPrincipalAndInterest!,
    monthlyEscrow: statement.monthlyEscrow!,
    firstPaymentOn: statement.nextPaymentOn,
    maxPayments: model!.maxPayments,
  });
  // Validate every engine-bound value now, while preserving the no-projection
  // decision: this helper only establishes readiness.
  try {
    projectFixedRateMortgage({
      ...comparableInput,
      extraMonthlyPrincipal: {
        currency: comparableInput.principal.currency,
        minor: "0",
      },
    });
  } catch (error) {
    throw new InvalidMortgageScenarioInputError(
      error instanceof Error
        ? error.message
        : "Mortgage scenario model is invalid.",
    );
  }

  return Object.freeze({
    status: "inputs-ready" as const,
    unavailableReasons: Object.freeze([]) as readonly [],
    comparableInput,
    separateKnownCharges: Object.freeze({
      monthlyMortgageInsurance: statement.monthlyMortgageInsurance!,
      monthlyOtherCharges: statement.monthlyOtherCharges!,
      statementTotalMonthlyPayment: statement.totalMonthlyPayment,
      projectionCashFlow: "principal-and-interest-plus-escrow-only" as const,
    }),
    reconciliation: "not-assessed" as const,
  });
}

function normalizedStatement(value: unknown): MortgageStatementDto {
  try {
    return parseSaveMortgageStatementRequest({
      householdId: "mortgage-scenario",
      requestId: "mortgage-scenario",
      expectedRevision: 0,
      statement: value,
    }).statement;
  } catch (error) {
    throw new InvalidMortgageScenarioInputError(
      error instanceof Error ? error.message : "Mortgage statement is invalid.",
    );
  }
}

function assertConfirmedModel(
  model: ConfirmedFixedRateMonthlyMortgageModelDto,
): void {
  if (
    model === null ||
    typeof model !== "object" ||
    model.kind !== "fixed-rate-note-monthly" ||
    model.confirmed !== true ||
    typeof model.annualInterestRatePercent !== "string" ||
    !isCanonicalNoteRate(model.annualInterestRatePercent) ||
    !Number.isSafeInteger(model.maxPayments) ||
    model.maxPayments < 1 ||
    model.maxPayments > 1_200
  ) {
    throw new InvalidMortgageScenarioInputError(
      "A confirmed fixed-rate monthly model requires a note rate and 1 through 1200 payments.",
    );
  }
}

function isCanonicalNoteRate(value: string): boolean {
  const match = CANONICAL_PERCENT.exec(value);
  if (
    match === null ||
    value.length > 10 ||
    (match[1] !== undefined && match[1].endsWith("0"))
  ) {
    return false;
  }
  const [whole, fraction = ""] = value.split(".");
  return !(
    whole.length > 3 ||
    (whole.length === 3 && whole > "100") ||
    (whole === "100" && fraction.length > 0)
  );
}
