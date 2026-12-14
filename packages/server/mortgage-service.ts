import type { HouseholdRole, VerifiedAccessIdentity } from "../security/access.ts";
import { householdRoles } from "../security/access.ts";
import {
  parseSaveMortgageStatementRequest,
  type SaveMortgageStatementRequest,
} from "../domain/src/mortgage-statement.ts";
import {
  parseSaveMortgageTermsRequest,
  type SaveMortgageTermsRequest,
} from "../domain/src/mortgage-terms.ts";
import type {
  AuditActor,
  HouseholdPlanSnapshot,
  SaveMortgageStatementInput,
  SaveMortgageTermsInput,
  StoredMortgageStatement,
  StoredMortgageTerms,
} from "../storage/index.ts";
import { isSupportedHouseholdTimeZone } from "../domain/src/setup.ts";
import {
  assessMortgageEligibility,
  type MortgageEligibilityAssessment,
} from "../domain/src/mortgage-eligibility.ts";
import type { MoneyDto } from "../domain/src/money.ts";
import type { AllocationBase } from "../domain/src/household-strategy.ts";
import { reconcileMortgageBalance } from "../domain/src/mortgage-reconciliation.ts";
import {
  parseMortgagePayoffRequest,
  isSavedStrategyMortgagePayoffRequest,
  type MortgagePayoffRequest,
} from "../domain/src/mortgage-payoff-request.ts";
import { assessMortgageScenarioReadiness } from "../domain/src/mortgage-scenario.ts";
import {
  compareFixedRateMortgagePlans,
  compareFixedRateMortgagePlansWithEvents,
} from "../domain/src/mortgage-comparison.ts";
import { resolveMortgageStrategyEvents } from "../domain/src/mortgage-strategy-events.ts";
import {
  mortgagePaymentDate,
  type MortgageExtraPrincipalEvent,
} from "../domain/src/mortgage-projection.ts";
import { addCalendarDays } from "../domain/src/schedules.ts";
import type { AccessIdentityVerifier } from "./access.ts";

export type MortgageServiceRequest = Readonly<{
  accessToken: string;
  householdId: string;
}>;

/** Storage facts required by the mortgage boundary. */
export type MortgageServiceStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
  listMortgageStatements(
    householdId: string,
  ): Promise<readonly StoredMortgageStatement[]> | readonly StoredMortgageStatement[];
  listMortgageTerms(
    householdId: string,
  ): Promise<readonly StoredMortgageTerms[]> | readonly StoredMortgageTerms[];
  getHouseholdPlan(
    householdId: string,
  ): Promise<HouseholdPlanSnapshot | null> | HouseholdPlanSnapshot | null;
  householdStrategy?: () => Readonly<{
    latestSnapshot(
      householdId: string,
    ): import("../domain/src/household-strategy.ts").HouseholdStrategy | null;
    snapshotAtRevision(
      householdId: string,
      revision: number,
    ): import("../domain/src/household-strategy.ts").HouseholdStrategy | null;
  }>;
  listEffectiveCompletedPaycheckBases?(householdId: string): readonly AllocationBase[];
  saveMortgageStatement(input: SaveMortgageStatementInput): Promise<unknown> | unknown;
  saveMortgageTerms(input: SaveMortgageTermsInput): Promise<unknown> | unknown;
}>;

/** Authorized, non-projecting mortgage evidence. */
export type HouseholdMortgageBook = Readonly<{
  householdId: string;
  role: HouseholdRole;
  statements: readonly StoredMortgageStatement[];
  terms: readonly StoredMortgageTerms[];
  eligibility: readonly Readonly<{
    mortgageId: string;
    asOfOn: string | null;
    assessment: MortgageEligibilityAssessment | null;
    balanceComparison: ReturnType<typeof reconcileMortgageBalance> | null;
  }>[];
  budgetLinks: readonly MortgageBudgetLink[];
  strategyRevision: number;
}>;

/** Reconciliation only; a statement never rewrites the saved household plan. */
export type MortgageBudgetLink = Readonly<{
  mortgageId: string;
  status: "matched" | "amount-mismatch" | "unknown" | "stale-plan";
  plannedAmount: MoneyDto | null;
  statementAmount: MoneyDto | null;
}>;

export class MortgageAuthorizationError extends Error {
  override name = "MortgageAuthorizationError";
}

/** Saved evidence could not be read or reconciled at the service boundary. */
export class MortgageEvidenceReadError extends Error {
  override name = "MortgageEvidenceReadError";
  constructor() {
    super("Saved mortgage evidence could not be read.");
  }
}

export class MortgageScenarioRevisionConflictError extends Error {
  readonly expected: number;
  readonly actual: number;
  constructor(label: "statement" | "terms", expected: number, actual: number) {
    super(`Mortgage ${label} revision is stale; expected ${expected}, found ${actual}.`);
    this.name = "MortgageScenarioRevisionConflictError";
    this.expected = expected;
    this.actual = actual;
  }
}

export type MortgagePayoffResult = Readonly<{
  householdId: string;
  mortgageId: string;
  statementRevision: number;
  termsRevision: number;
  asOfOn: string | null;
  extraMonthlyPrincipal: MoneyDto;
  unavailableReasons: readonly string[];
  status: "available" | "unavailable";
  comparison: ReturnType<typeof compareFixedRateMortgagePlans> | null;
  separateKnownCharges: Readonly<{
    monthlyMortgageInsurance: MoneyDto;
    monthlyOtherCharges: MoneyDto;
    statementTotalMonthlyPayment: MoneyDto;
    projectionCashFlow: "principal-and-interest-plus-escrow-only";
  }> | null;
  readonly strategyRevision: number | null;
  readonly projectionMode: "saved-strategy" | "monthly-what-if";
}>;

function required(value: string, label: string): string {
  if (!value.trim()) throw new TypeError(`${label} is required.`);
  return value;
}

async function authorize(
  verifier: AccessIdentityVerifier,
  store: MortgageServiceStore,
  request: MortgageServiceRequest,
  write: boolean,
): Promise<Readonly<{ actor: VerifiedAccessIdentity; role: HouseholdRole }>> {
  const householdId = required(request.householdId, "Household id");
  const actor = await verifier.authenticate(request.accessToken);
  const membership = await store.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId,
  });
  if (
    !membership ||
    membership.householdId !== householdId ||
    !householdRoles.includes(membership.role)
  ) {
    throw new MortgageAuthorizationError(
      "The authenticated identity cannot access this household mortgages.",
    );
  }
  if (write && membership.role === "read-only") {
    throw new MortgageAuthorizationError(
      "Read-only household access cannot change mortgage evidence.",
    );
  }
  return { actor, role: membership.role };
}

function matchingHousehold(expectedHouseholdId: string, actualHouseholdId: string): void {
  if (actualHouseholdId !== expectedHouseholdId) {
    throw new MortgageAuthorizationError(
      "Mortgage evidence household does not match the authorized household.",
    );
  }
}

function budgetLinks(
  plan: HouseholdPlanSnapshot | null,
  statements: readonly StoredMortgageStatement[],
): readonly MortgageBudgetLink[] {
  return statements.map((stored) => {
    const { statement } = stored;
    const statementAmount = statement.totalMonthlyPayment;
    if (plan === null || plan.setupRevision !== statement.planSetupRevision) {
      return {
        mortgageId: statement.id,
        status: "stale-plan",
        plannedAmount: null,
        statementAmount,
      };
    }
    const obligation =
      plan.sourceDraft.obligations.status === "not-entered"
        ? undefined
        : plan.sourceDraft.obligations.value.find(
            (candidate) => candidate.id === statement.obligationId,
          );
    if (obligation === undefined) {
      return {
        mortgageId: statement.id,
        status: "stale-plan",
        plannedAmount: null,
        statementAmount,
      };
    }
    if (obligation.amount.status === "not-entered" || statementAmount === null) {
      return {
        mortgageId: statement.id,
        status: "unknown",
        plannedAmount: obligation.amount.status === "not-entered" ? null : obligation.amount.value,
        statementAmount,
      };
    }
    return {
      mortgageId: statement.id,
      status:
        obligation.amount.value.currency === statementAmount.currency &&
        obligation.amount.value.minor === statementAmount.minor
          ? "matched"
          : "amount-mismatch",
      plannedAmount: obligation.amount.value,
      statementAmount,
    };
  });
}

export function createMortgageService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    store: MortgageServiceStore;
    clock?: () => Date;
  }>,
) {
  const getBookForAuthorizedHousehold = async (
    householdId: string,
    role: HouseholdRole,
  ): Promise<HouseholdMortgageBook> => {
    try {
      const [statements, terms, plan, strategy] = await Promise.all([
        options.store.listMortgageStatements(householdId),
        options.store.listMortgageTerms(householdId),
        options.store.getHouseholdPlan(householdId),
        options.store.householdStrategy?.().latestSnapshot(householdId) ?? null,
      ]);
      const zone = plan?.sourceDraft.householdTimeZone;
      const asOfOn =
        zone?.status !== "known" || !isSupportedHouseholdTimeZone(zone.value)
          ? null
          : householdDate((options.clock ?? (() => new Date()))(), zone.value);
      return Object.freeze({
        householdId,
        role,
        statements,
        terms,
        eligibility: statements.map((statement) => {
          const matchingTerms = terms.find(
            (entry) => entry.terms.mortgageId === statement.statement.id,
          );
          const evidence =
            asOfOn === null
              ? null
              : {
                  statement: {
                    statement: statement.statement,
                    revision: statement.revision,
                  },
                  terms: matchingTerms
                    ? {
                        terms: matchingTerms.terms,
                        revision: matchingTerms.revision,
                      }
                    : null,
                  asOfOn,
                };
          return {
            mortgageId: statement.statement.id,
            asOfOn,
            assessment: evidence === null ? null : assessMortgageEligibility(evidence),
            balanceComparison: evidence === null ? null : reconcileMortgageBalance(evidence),
          };
        }),
        budgetLinks: budgetLinks(plan, statements),
        strategyRevision: strategy?.revision ?? 0,
      });
    } catch {
      throw new MortgageEvidenceReadError();
    }
  };

  const getBook = async (request: MortgageServiceRequest): Promise<HouseholdMortgageBook> => {
    const householdId = request.householdId;
    const accessToken = request.accessToken;
    const authorized = await authorize(
      options.verifier,
      options.store,
      { householdId, accessToken },
      false,
    );
    return getBookForAuthorizedHousehold(householdId, authorized.role);
  };

  const saveStatement = async (
    request: MortgageServiceRequest & Readonly<{ input: unknown }>,
  ): Promise<HouseholdMortgageBook> => {
    const authorized = await authorize(options.verifier, options.store, request, true);
    const input: SaveMortgageStatementRequest = parseSaveMortgageStatementRequest(request.input);
    matchingHousehold(request.householdId, input.householdId);
    await options.store.saveMortgageStatement({
      ...input,
      actor: authorized.actor as AuditActor,
    });
    return getBook(request);
  };

  const saveTerms = async (
    request: MortgageServiceRequest & Readonly<{ input: unknown }>,
  ): Promise<HouseholdMortgageBook> => {
    const authorized = await authorize(options.verifier, options.store, request, true);
    const input: SaveMortgageTermsRequest = parseSaveMortgageTermsRequest(request.input);
    matchingHousehold(request.householdId, input.householdId);
    await options.store.saveMortgageTerms({
      ...input,
      actor: authorized.actor as AuditActor,
    });
    return getBook(request);
  };

  const comparePayoff = async (
    request: MortgageServiceRequest & Readonly<{ input: unknown }>,
  ): Promise<MortgagePayoffResult> => {
    await authorize(options.verifier, options.store, request, false);
    const input: MortgagePayoffRequest = parseMortgagePayoffRequest(request.input);
    matchingHousehold(request.householdId, input.householdId);
    const book = await getBook(request);
    const plan = await options.store.getHouseholdPlan(request.householdId);
    const statement = book.statements.find((entry) => entry.statement.id === input.mortgageId);
    const terms = book.terms.find((entry) => entry.terms.mortgageId === input.mortgageId);
    const actualStatementRevision = statement?.revision ?? 0;
    const actualTermsRevision = terms?.revision ?? 0;
    if (actualStatementRevision !== input.statementRevision) {
      throw new MortgageScenarioRevisionConflictError(
        "statement",
        input.statementRevision,
        actualStatementRevision,
      );
    }
    if (actualTermsRevision !== input.termsRevision) {
      throw new MortgageScenarioRevisionConflictError(
        "terms",
        input.termsRevision,
        actualTermsRevision,
      );
    }
    const base: {
      householdId: string;
      mortgageId: string;
      statementRevision: number;
      termsRevision: number;
      asOfOn: string | null;
      extraMonthlyPrincipal: MoneyDto;
      strategyRevision: number | null;
      projectionMode: "saved-strategy" | "monthly-what-if";
    } = {
      householdId: request.householdId,
      mortgageId: input.mortgageId,
      statementRevision: input.statementRevision,
      termsRevision: input.termsRevision,
      asOfOn: null,
      extraMonthlyPrincipal: isSavedStrategyMortgagePayoffRequest(input)
        ? {
            currency: statement?.statement.principal.currency ?? terms?.terms.currency ?? "USD",
            minor: "0",
          }
        : input.extraMonthlyPrincipal,
      strategyRevision: isSavedStrategyMortgagePayoffRequest(input) ? input.strategyRevision : null,
      projectionMode: isSavedStrategyMortgagePayoffRequest(input)
        ? "saved-strategy"
        : "monthly-what-if",
    };
    const unavailable = (reasons: readonly string[]): MortgagePayoffResult =>
      Object.freeze({
        ...base,
        unavailableReasons: Object.freeze([...reasons]),
        status: "unavailable" as const,
        comparison: null,
        separateKnownCharges: null,
      });
    const eligibility = book.eligibility.find((entry) => entry.mortgageId === input.mortgageId);
    const asOfOn = eligibility?.asOfOn ?? null;
    if (statement === undefined || terms === undefined || asOfOn === null) {
      return unavailable(
        [
          statement === undefined ? "statement-missing" : "",
          terms === undefined ? "terms-missing" : "",
          asOfOn === null ? "household-date-unavailable" : "",
        ].filter(Boolean),
      );
    }
    base.asOfOn = asOfOn;
    const balance = eligibility?.balanceComparison;
    if (
      balance === undefined ||
      balance === null ||
      balance.status !== "matches-contractual-schedule"
    ) {
      return unavailable(["mismatched-balance"]);
    }
    const originalTermMonths = terms.terms.originalTermMonths;
    const rate = terms.terms.annualInterestRatePercent;
    if (originalTermMonths === null || rate === null) return unavailable(["unsupported-model"]);
    const maxPayments = originalTermMonths - balance.scheduledPaymentsBeforeStatement;
    let readiness;
    try {
      readiness = assessMortgageScenarioReadiness({
        statement: statement.statement,
        model: {
          kind: "fixed-rate-note-monthly",
          confirmed: true,
          annualInterestRatePercent: rate,
          maxPayments,
        },
      });
    } catch {
      return unavailable(["unsupported-model"]);
    }
    if (readiness.status !== "inputs-ready") {
      return unavailable(["unknown-components", ...readiness.unavailableReasons]);
    }
    if (readiness.separateKnownCharges.statementTotalMonthlyPayment === null) {
      return unavailable(["unknown-components", "total-monthly-payment-unknown"]);
    }
    let comparison:
      | ReturnType<typeof compareFixedRateMortgagePlans>
      | ReturnType<typeof compareFixedRateMortgagePlansWithEvents>;
    if (isSavedStrategyMortgagePayoffRequest(input)) {
      base.extraMonthlyPrincipal = {
        currency: readiness.comparableInput.principal.currency,
        minor: "0",
      };
      const strategyStore = options.store.householdStrategy?.();
      if (strategyStore === undefined) return unavailable(["strategy-unavailable"]);
      const latestStrategy = strategyStore?.latestSnapshot(request.householdId) ?? null;
      if (input.strategyRevision === 0 && latestStrategy !== null)
        return unavailable(["strategy-revision-conflict"]);
      if (
        input.strategyRevision > 0 &&
        (latestStrategy === null || latestStrategy.revision !== input.strategyRevision)
      )
        return unavailable(["strategy-revision-conflict"]);
      const strategy =
        input.strategyRevision === 0
          ? null
          : (strategyStore?.snapshotAtRevision(request.householdId, input.strategyRevision) ??
            null);
      if (input.strategyRevision > 0 && strategy === null)
        return unavailable(["strategy-revision-conflict"]);
      const schedules =
        plan?.sourceDraft.incomeSources.status === "not-entered"
          ? []
          : (plan?.sourceDraft.incomeSources.value ?? []).map((source) => ({
              incomeSourceId: source.id,
              schedule: source.schedule,
            }));
      let events: readonly MortgageExtraPrincipalEvent[] = [];
      if (strategy !== null) {
        let horizonEnd: string;
        try {
          horizonEnd = mortgagePaymentDate(
            readiness.comparableInput.firstPaymentOn,
            maxPayments - 1,
            Number(terms.terms.firstContractualPaymentOn!.slice(8, 10)),
          );
        } catch {
          return unavailable(["strategy-horizon-unavailable"]);
        }
        const resolved = resolveMortgageStrategyEvents({
          strategy,
          mortgageId: statement.statement.accountId,
          startsOn: addCalendarDays(statement.statement.asOfOn, 1),
          endsOn: horizonEnd,
          incomeSchedules: schedules,
          confirmedBases:
            options.store
              .listEffectiveCompletedPaycheckBases?.(request.householdId)
              .filter(
                (base) => base.amount.currency === readiness.comparableInput.principal.currency,
              ) ?? [],
          currency: readiness.comparableInput.principal.currency,
        });
        if (resolved.status !== "resolved")
          return unavailable(resolved.reasons.map((reason) => `strategy-${reason}`));
        events = resolved.events;
      }
      try {
        comparison = compareFixedRateMortgagePlansWithEvents(
          {
            ...readiness.comparableInput,
            projectionStartOn: statement.statement.asOfOn,
            paymentAnchorDay: Number(terms.terms.firstContractualPaymentOn!.slice(8, 10)),
          },
          events,
        );
      } catch {
        return unavailable(["unsupported-model"]);
      }
      return Object.freeze({
        ...base,
        unavailableReasons: Object.freeze([]) as readonly string[],
        status: "available" as const,
        comparison,
        separateKnownCharges: {
          ...readiness.separateKnownCharges,
          statementTotalMonthlyPayment:
            readiness.separateKnownCharges.statementTotalMonthlyPayment!,
        },
      });
    }
    try {
      if (readiness.comparableInput.principal.currency !== input.extraMonthlyPrincipal.currency)
        return unavailable(["currency-mismatch"]);
      comparison = compareFixedRateMortgagePlans(
        {
          ...readiness.comparableInput,
          paymentAnchorDay: Number(terms.terms.firstContractualPaymentOn!.slice(8, 10)),
        },
        input.extraMonthlyPrincipal,
      );
    } catch {
      return unavailable(["unsupported-model"]);
    }
    return Object.freeze({
      ...base,
      unavailableReasons: Object.freeze([]) as readonly string[],
      status: "available" as const,
      comparison,
      separateKnownCharges: {
        ...readiness.separateKnownCharges,
        statementTotalMonthlyPayment: readiness.separateKnownCharges.statementTotalMonthlyPayment!,
      },
    });
  };

  return Object.freeze({
    getBook,
    getBookForAuthorizedHousehold,
    saveStatement,
    saveTerms,
    comparePayoff,
  });
}

/** Evaluation dates are derived from a trusted clock and saved household timezone. */
function householdDate(now: Date, timeZone: string): string {
  if (!Number.isFinite(now.getTime())) throw new TypeError("Mortgage evaluation clock is invalid.");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (name: string) => parts.find((entry) => entry.type === name)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
