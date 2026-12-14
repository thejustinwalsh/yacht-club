import {
  CurrencyMismatchError,
  moneyFromDto,
  moneyToDto,
  subtractMoney,
  sumMoney,
  type Money,
  type MoneyDto,
} from "./money.ts";
import {
  addCalendarDays,
  assertCalendarDate,
  compareCalendarDates,
  nextScheduledDateAfter,
  scheduledDatesBetween,
  type CalendarDate,
} from "./schedules.ts";
import {
  previewIncomeNetAmount,
  type IncomeSourceDto,
  type SetupDraftDto,
  type SetupObligationDto,
  type SetupValue,
} from "./setup.ts";
import type { AllocationTarget } from "./household-strategy.ts";

/** A reconciled deposit must be explicitly classified before it opens a review. */
export interface ConfirmedPaycheckDepositDto {
  readonly eventId: string;
  readonly kind: "paycheck";
  readonly confirmedOn: CalendarDate;
  readonly sourceIncomeId: string;
  readonly amount: MoneyDto;
}

/** Savings is a proposal reservation, never an instruction to transfer money. */
export interface PaycheckReviewInput {
  readonly reviewId: string;
  readonly setup: SetupDraftDto;
  readonly deposit: ConfirmedPaycheckDepositDto;
  /** Explicit gross amount observed for this confirmed paycheck, when supplied. */
  readonly confirmedGrossPay?: MoneyDto;
  readonly savingsAllocation: SetupValue<MoneyDto>;
}

export type PaycheckReviewMissingInput =
  | "base-currency"
  | "obligations"
  | "empty-obligations-acknowledgement"
  | "savings-allocation"
  | `income-source:${string}`
  | `income-pay:${string}`
  | `income-deductions:${string}`
  | `next-expected-payday:${string}`
  | `obligation-amount:${string}`
  | `overdue-obligation:${string}`;

export interface PaycheckObligationReservationDto {
  readonly obligationId: string;
  readonly dueOn: CalendarDate;
  readonly amount: MoneyDto;
  readonly essential: boolean;
}

export interface PaycheckReviewAllocationDto {
  readonly reserved: MoneyDto | null;
  readonly savings: MoneyDto | null;
  /** May be negative, which honestly describes a pay-period shortfall. */
  readonly flexibleRemainder: MoneyDto | null;
}

export interface PaycheckReviewDto {
  readonly id: string;
  readonly revision: number;
  readonly status: "blocked" | "ready" | "estimated" | "shortfall" | "completed";
  readonly deposit: ConfirmedPaycheckDepositDto;
  /** Explicit gross amount observed for this confirmed paycheck, when supplied. */
  readonly confirmedGrossPay?: MoneyDto;
  readonly expectedIncome: MoneyDto | null;
  readonly actualIncome: MoneyDto;
  readonly incomeVariance: MoneyDto | null;
  readonly period: Readonly<{ startsOn: CalendarDate; endsOn: CalendarDate }> | null;
  readonly reservations: readonly PaycheckObligationReservationDto[];
  readonly allocation: PaycheckReviewAllocationDto;
  readonly missing: readonly PaycheckReviewMissingInput[];
}

export type CreatePaycheckReviewResult =
  | Readonly<{ kind: "duplicate"; review: PaycheckReviewDto }>
  | Readonly<{ kind: "created"; review: PaycheckReviewDto }>;

export interface PayPeriodPlanProposalDto {
  readonly id: string;
  readonly version: number;
  readonly status: "proposed";
  readonly sourceReviewId: string;
  readonly sourceDepositEventId: string;
  /** Strategy snapshot reviewed for this proposal; absent on legacy proposals. */
  readonly strategyRevision?: number;
  readonly spentSinceDeposit?: MoneyDto;
  readonly strategyAllocations?: readonly StrategyProposalAllocationDto[];
  /** Missing on historic proposals; those keep their original separate-savings meaning. */
  readonly savingsTreatment?: PaycheckSavingsTreatmentDto;
  readonly period: Readonly<{ startsOn: CalendarDate; endsOn: CalendarDate }>;
  readonly allocations: readonly Readonly<{
    id: "obligations" | "savings" | "flexible-remainder";
    kind: "reserved" | "savings" | "spendable";
    amount: MoneyDto;
  }>[];
}

export interface StrategyProposalAllocationDto {
  readonly allocationId: string;
  readonly target: AllocationTarget;
  readonly on: CalendarDate;
  readonly funding: "available-cash" | "payroll-withheld";
  readonly amount: MoneyDto;
}

export type PaycheckSavingsTreatmentChoice =
  | Readonly<{ kind: "separate" }>
  | Readonly<{ kind: "included-in-reserve"; targetId: string }>;

/** Immutable evidence of how the older untyped savings line was counted. */
export type PaycheckSavingsTreatmentDto =
  | Readonly<{ kind: "separate"; originalAmount: MoneyDto }>
  | Readonly<{
      kind: "included-in-reserve";
      targetId: string;
      originalAmount: MoneyDto;
      budgetAmount: MoneyDto;
    }>;

export function eligibleSavingsReserveTargets(
  legacySavings: MoneyDto | null,
  strategyAllocations: readonly StrategyProposalAllocationDto[],
  period?: Readonly<{ startsOn: CalendarDate; endsOn: CalendarDate }>,
): readonly Readonly<{ targetId: string; amount: MoneyDto }>[] {
  if (legacySavings === null || moneyFromDto(legacySavings).minor <= 0n) return [];
  const totals = new Map<string, bigint>();
  for (const entry of strategyAllocations) {
    if (
      entry.funding !== "available-cash" ||
      entry.target.kind !== "reserve" ||
      (period !== undefined && (entry.on < period.startsOn || entry.on > period.endsOn)) ||
      BigInt(entry.amount.minor) <= 0n
    )
      continue;
    const amount = moneyFromDto(entry.amount);
    if (amount.currency !== legacySavings.currency)
      throw new CurrencyMismatchError(legacySavings.currency, amount.currency);
    totals.set(entry.target.id, (totals.get(entry.target.id) ?? 0n) + amount.minor);
  }
  return [...totals].map(([targetId, minor]) => ({
    targetId,
    amount: { currency: legacySavings.currency, minor: String(minor) },
  }));
}

export interface RebasePaycheckStrategyInput {
  readonly review: PaycheckReviewDto;
  readonly strategyRevision: number;
  readonly reserved: MoneyDto;
  readonly strategyAllocations: readonly StrategyProposalAllocationDto[];
  readonly savingsTreatment?: PaycheckSavingsTreatmentChoice;
  readonly spentSinceDeposit: MoneyDto;
  readonly proposalId: string;
  readonly proposalVersion: number;
}

/** Creates a new strategy proposal while preserving the completed review. */
export function rebasePaycheckReviewStrategy(
  input: RebasePaycheckStrategyInput,
): PayPeriodPlanProposalDto {
  if (input.review.status !== "completed" || input.review.period === null)
    throw new InvalidPaycheckReviewInputError(
      "Only a completed paycheck review can accept a strategy proposal.",
    );
  assertId(input.proposalId, "Proposal");
  if (!Number.isSafeInteger(input.proposalVersion) || input.proposalVersion < 1)
    throw new InvalidPaycheckReviewInputError(
      "A proposal version must be a positive safe integer.",
    );
  if (!Number.isSafeInteger(input.strategyRevision) || input.strategyRevision < 1)
    throw new InvalidPaycheckReviewInputError(
      "A strategy revision must be a positive safe integer.",
    );
  const actual = moneyFromDto(input.review.actualIncome);
  const reserved = moneyFromDto(input.reserved);
  const spending = moneyFromDto(input.spentSinceDeposit);
  const savings = input.review.allocation.savings
    ? moneyFromDto(input.review.allocation.savings)
    : null;
  if (savings === null)
    throw new InvalidPaycheckReviewInputError("The completed review has no savings reservation.");
  for (const value of [reserved, spending, savings]) {
    if (value.currency !== actual.currency)
      throw new CurrencyMismatchError(actual.currency, value.currency);
  }
  if (reserved.minor < 0n || savings.minor < 0n)
    throw new InvalidPaycheckReviewInputError("Strategy allocations cannot be negative.");
  const allocationIds = new Set<string>();
  for (const entry of input.strategyAllocations) {
    assertId(entry.allocationId, "Strategy allocation");
    if (allocationIds.has(entry.allocationId))
      throw new InvalidPaycheckReviewInputError(
        "Strategy proposal allocation identifiers must be unique.",
      );
    allocationIds.add(entry.allocationId);
    assertCalendarDate(entry.on);
    if (!entry.target.id.trim())
      throw new InvalidPaycheckReviewInputError("Strategy proposal target id is required.");
    if (
      ![
        "obligation",
        "debt",
        "mortgage-principal",
        "reserve",
        "investment",
        "budget-category",
      ].includes(entry.target.kind)
    )
      throw new InvalidPaycheckReviewInputError("Invalid strategy proposal target.");
    if (entry.funding !== "available-cash" && entry.funding !== "payroll-withheld")
      throw new InvalidPaycheckReviewInputError("Invalid strategy proposal funding.");
    const amount = moneyFromDto(entry.amount);
    if (amount.currency !== actual.currency)
      throw new CurrencyMismatchError(actual.currency, amount.currency);
    if (amount.minor < 0n)
      throw new InvalidPaycheckReviewInputError("Strategy allocations cannot be negative.");
  }
  const strategyCash = input.strategyAllocations
    .filter((entry) => entry.funding === "available-cash" && entry.target.kind !== "obligation")
    .map((entry) => moneyFromDto(entry.amount));
  for (const value of strategyCash) {
    if (value.currency !== actual.currency || value.minor < 0n)
      throw new CurrencyMismatchError(actual.currency, value.currency);
  }
  const strategyCashTotal = sumMoney(actual.currency, strategyCash);
  const reserveTargets = eligibleSavingsReserveTargets(
    input.review.allocation.savings,
    input.strategyAllocations,
    input.review.period,
  );
  if (reserveTargets.length > 0 && input.savingsTreatment === undefined)
    throw new PaycheckSavingsTreatmentRequiredError(
      "Choose whether this review's savings are additional or part of a named budget reserve.",
    );
  const treatment = input.savingsTreatment ?? { kind: "separate" as const };
  let linkedReserve: MoneyDto | null = null;
  let savingsTreatment: PaycheckSavingsTreatmentDto;
  if (treatment.kind === "included-in-reserve") {
    linkedReserve =
      reserveTargets.find((target) => target.targetId === treatment.targetId)?.amount ?? null;
    if (linkedReserve === null)
      throw new InvalidPaycheckReviewInputError(
        "Choose an active available-cash reserve from the current budget.",
      );
    savingsTreatment = {
      kind: "included-in-reserve",
      targetId: treatment.targetId,
      originalAmount: moneyToDto(savings),
      budgetAmount: linkedReserve,
    };
  } else {
    savingsTreatment = { kind: "separate", originalAmount: moneyToDto(savings) };
  }
  const savingsCountedSeparately =
    linkedReserve === null
      ? moneyToDto(savings)
      : moneyToDto({ currency: actual.currency, minor: 0n });
  // Activity is recorded separately. The proposal remains the approved
  // baseline for the confirmed paycheck; consumers derive current spendable
  // cash by subtracting spentSinceDeposit exactly once.
  const flexible = subtractMoney(
    subtractMoney(subtractMoney(actual, reserved), moneyFromDto(savingsCountedSeparately)),
    strategyCashTotal,
  );
  if (flexible.minor < 0n) throw new PaycheckReviewShortfallError(moneyToDto(flexible));
  return {
    id: input.proposalId,
    version: input.proposalVersion,
    status: "proposed",
    sourceReviewId: input.review.id,
    sourceDepositEventId: input.review.deposit.eventId,
    strategyRevision: input.strategyRevision,
    spentSinceDeposit: moneyToDto(spending),
    strategyAllocations: input.strategyAllocations,
    savingsTreatment,
    period: { ...input.review.period },
    allocations: [
      { id: "obligations", kind: "reserved", amount: moneyToDto(reserved) },
      { id: "savings", kind: "savings", amount: savingsCountedSeparately },
      { id: "flexible-remainder", kind: "spendable", amount: moneyToDto(flexible) },
    ],
  };
}

export interface CompletePaycheckReviewInput {
  readonly review: PaycheckReviewDto;
  readonly expectedRevision: number;
  readonly proposalId: string;
  readonly proposalVersion: number;
}

export interface CompletedPaycheckReview {
  readonly review: PaycheckReviewDto;
  readonly proposal: PayPeriodPlanProposalDto;
}

export class InvalidPaycheckReviewInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPaycheckReviewInputError";
  }
}

export class PaycheckReviewBlockedError extends Error {
  constructor(missing: readonly PaycheckReviewMissingInput[]) {
    super(`Paycheck review is blocked by: ${missing.join(", ")}.`);
    this.name = "PaycheckReviewBlockedError";
  }
}

export class PaycheckReviewRevisionConflictError extends Error {
  constructor(expected: number, actual: number) {
    super(`Paycheck review revision ${actual} does not match expected revision ${expected}.`);
    this.name = "PaycheckReviewRevisionConflictError";
  }
}

export class PaycheckReviewShortfallError extends Error {
  constructor(remainder: MoneyDto) {
    super(`Paycheck review has an unfunded shortfall of ${remainder.minor} minor units.`);
    this.name = "PaycheckReviewShortfallError";
  }
}

export class PaycheckSavingsTreatmentRequiredError extends Error {
  override name = "PaycheckSavingsTreatmentRequiredError";
}

/**
 * Opens one review for one confirmed paycheck event. Supplying previously
 * persisted reviews makes retries idempotent by event identity: the existing
 * review wins and the fresh request cannot create a second plan.
 */
export function createPaycheckReview(
  input: PaycheckReviewInput,
  existingReviews: readonly PaycheckReviewDto[] = [],
): CreatePaycheckReviewResult {
  assertId(input.reviewId, "Review");
  assertDeposit(input.deposit);
  const actualIncome = moneyFromDto(input.deposit.amount);
  if (actualIncome.minor <= 0n) {
    throw new InvalidPaycheckReviewInputError(
      "A confirmed paycheck deposit must be greater than zero.",
    );
  }
  const confirmedGrossPay =
    input.confirmedGrossPay === undefined ? undefined : moneyFromDto(input.confirmedGrossPay);
  if (confirmedGrossPay !== undefined) {
    if (confirmedGrossPay.currency !== actualIncome.currency)
      throw new CurrencyMismatchError(actualIncome.currency, confirmedGrossPay.currency);
    if (confirmedGrossPay.minor < 0n)
      throw new InvalidPaycheckReviewInputError("Confirmed gross pay cannot be negative.");
  }
  const duplicates = existingReviews.filter(
    (review) => review.deposit.eventId === input.deposit.eventId,
  );
  if (duplicates.length > 1) {
    throw new InvalidPaycheckReviewInputError(
      "Persisted paycheck reviews contain duplicate deposit event identities.",
    );
  }
  const duplicate = duplicates[0];
  if (duplicate !== undefined) {
    if (!sameDeposit(duplicate.deposit, input.deposit, actualIncome)) {
      throw new InvalidPaycheckReviewInputError(
        "A duplicate deposit event id has conflicting confirmed paycheck details.",
      );
    }
    return { kind: "duplicate", review: duplicate };
  }

  const missing: PaycheckReviewMissingInput[] = [];
  let estimated = false;
  const currency = configuredCurrency(input.setup, missing, (value) => {
    estimated ||= value;
  });
  if (currency !== null && actualIncome.currency !== currency) {
    throw new CurrencyMismatchError(currency, actualIncome.currency);
  }

  const source = incomeSource(input.setup, input.deposit.sourceIncomeId, missing, (value) => {
    estimated ||= value;
  });
  const expected =
    source === null || currency === null
      ? null
      : expectedIncome(source, currency, missing, (value) => {
          estimated ||= value;
        });
  const period = source === null ? null : reviewPeriod(source, input.deposit.confirmedOn, missing);
  const reservations =
    currency === null || period === null
      ? []
      : obligationReservations(input.setup, period, currency, missing, (value) => {
          estimated ||= value;
        });
  const savings = savingsReservation(input.savingsAllocation, currency, missing, (value) => {
    estimated ||= value;
  });

  if (missing.length > 0 || expected === null || period === null || savings === null) {
    return {
      kind: "created",
      review: {
        id: input.reviewId,
        revision: 0,
        status: "blocked",
        deposit: { ...input.deposit, amount: moneyToDto(actualIncome) },
        ...(confirmedGrossPay === undefined
          ? {}
          : { confirmedGrossPay: moneyToDto(confirmedGrossPay) }),
        expectedIncome: null,
        actualIncome: moneyToDto(actualIncome),
        incomeVariance: null,
        period: null,
        reservations: [],
        allocation: { reserved: null, savings: null, flexibleRemainder: null },
        missing: unique(missing),
      },
    };
  }

  const reserved = sumMoney(
    currency!,
    reservations.map((reservation) => moneyFromDto(reservation.amount)),
  );
  const flexibleRemainder = subtractMoney(subtractMoney(actualIncome, reserved), savings);
  return {
    kind: "created",
    review: {
      id: input.reviewId,
      revision: 0,
      status: flexibleRemainder.minor < 0n ? "shortfall" : estimated ? "estimated" : "ready",
      deposit: { ...input.deposit, amount: moneyToDto(actualIncome) },
      ...(confirmedGrossPay === undefined
        ? {}
        : { confirmedGrossPay: moneyToDto(confirmedGrossPay) }),
      expectedIncome: moneyToDto(expected),
      actualIncome: moneyToDto(actualIncome),
      incomeVariance: moneyToDto(subtractMoney(actualIncome, expected)),
      period,
      reservations,
      allocation: {
        reserved: moneyToDto(reserved),
        savings: moneyToDto(savings),
        flexibleRemainder: moneyToDto(flexibleRemainder),
      },
      missing: [],
    },
  };
}

/**
 * Produces a versioned allocation proposal from a review. It never contains a
 * transfer, account mutation, or instruction to execute a payment.
 */
export function completePaycheckReview(
  input: CompletePaycheckReviewInput,
): CompletedPaycheckReview {
  assertId(input.proposalId, "Proposal");
  if (!Number.isSafeInteger(input.proposalVersion) || input.proposalVersion < 1) {
    throw new InvalidPaycheckReviewInputError(
      "A proposal version must be a positive safe integer.",
    );
  }
  if (input.review.revision !== input.expectedRevision) {
    throw new PaycheckReviewRevisionConflictError(input.expectedRevision, input.review.revision);
  }
  assertReviewStatus(input.review.status);
  if (input.review.status === "blocked") throw new PaycheckReviewBlockedError(input.review.missing);
  if (input.review.status === "completed") {
    throw new InvalidPaycheckReviewInputError(
      "A completed paycheck review cannot be completed again.",
    );
  }
  if (
    input.review.period === null ||
    input.review.allocation.reserved === null ||
    input.review.allocation.savings === null ||
    input.review.allocation.flexibleRemainder === null
  ) {
    throw new InvalidPaycheckReviewInputError(
      "A completable paycheck review needs a complete allocation.",
    );
  }
  assertCalendarDate(input.review.period.startsOn);
  assertCalendarDate(input.review.period.endsOn);
  const allocation = validatedAllocation(input.review);
  if (input.review.status === "shortfall" || allocation.flexibleRemainder.minor < 0n) {
    throw new PaycheckReviewShortfallError(moneyToDto(allocation.flexibleRemainder));
  }

  const proposal: PayPeriodPlanProposalDto = {
    id: input.proposalId,
    version: input.proposalVersion,
    status: "proposed",
    sourceReviewId: input.review.id,
    sourceDepositEventId: input.review.deposit.eventId,
    period: { ...input.review.period },
    allocations: [
      { id: "obligations", kind: "reserved", amount: input.review.allocation.reserved },
      { id: "savings", kind: "savings", amount: input.review.allocation.savings },
      {
        id: "flexible-remainder",
        kind: "spendable",
        amount: input.review.allocation.flexibleRemainder,
      },
    ],
  };
  return {
    review: { ...input.review, revision: input.review.revision + 1, status: "completed" },
    proposal,
  };
}

function configuredCurrency(
  setup: SetupDraftDto,
  missing: PaycheckReviewMissingInput[],
  markEstimated: (value: boolean) => void,
): string | null {
  if (setup.baseCurrency.status === "not-entered" || setup.baseCurrency.value.trim().length === 0) {
    missing.push("base-currency");
    return null;
  }
  if (setup.baseCurrency.status === "estimated") markEstimated(true);
  return setup.baseCurrency.value;
}

function incomeSource(
  setup: SetupDraftDto,
  sourceId: string,
  missing: PaycheckReviewMissingInput[],
  markEstimated: (value: boolean) => void,
): IncomeSourceDto | null {
  if (setup.incomeSources.status === "not-entered") {
    missing.push(`income-source:${sourceId}`);
    return null;
  }
  const source = setup.incomeSources.value.find((candidate) => candidate.id === sourceId);
  if (source === undefined) {
    missing.push(`income-source:${sourceId}`);
    return null;
  }
  if (setup.incomeSources.status === "estimated") markEstimated(true);
  return source;
}

function expectedIncome(
  source: IncomeSourceDto,
  currency: string,
  missing: PaycheckReviewMissingInput[],
  markEstimated: (value: boolean) => void,
): Money | null {
  const amount = previewIncomeNetAmount(source.pay, currency);
  if (amount.status === "not-entered") {
    missing.push(
      source.pay.mode === "gross" && source.pay.payrollDeductions.status === "not-entered"
        ? `income-deductions:${source.id}`
        : `income-pay:${source.id}`,
    );
    return null;
  }
  if (amount.status === "estimated") markEstimated(true);
  return amount.value;
}

function reviewPeriod(
  source: IncomeSourceDto,
  confirmedOn: CalendarDate,
  missing: PaycheckReviewMissingInput[],
): Readonly<{ startsOn: CalendarDate; endsOn: CalendarDate }> | null {
  const nextExpectedPaydayOn = nextScheduledDateAfter(source.schedule, confirmedOn);
  if (nextExpectedPaydayOn === null) {
    missing.push(`next-expected-payday:${source.id}`);
    return null;
  }
  return { startsOn: confirmedOn, endsOn: addCalendarDays(nextExpectedPaydayOn, -1) };
}

function obligationReservations(
  setup: SetupDraftDto,
  period: Readonly<{ startsOn: CalendarDate; endsOn: CalendarDate }>,
  currency: string,
  missing: PaycheckReviewMissingInput[],
  markEstimated: (value: boolean) => void,
): readonly PaycheckObligationReservationDto[] {
  if (setup.obligations.status === "not-entered") {
    missing.push("obligations");
    return [];
  }
  if (setup.obligations.status === "estimated") markEstimated(true);
  if (setup.obligations.value.length === 0 && !setup.emptyObligationsAcknowledged) {
    missing.push("empty-obligations-acknowledgement");
  }
  const reservations: PaycheckObligationReservationDto[] = [];
  for (const obligation of setup.obligations.value) {
    reserveObligation(obligation, period, currency, reservations, missing, markEstimated);
  }
  return reservations.sort((left, right) => compareCalendarDates(left.dueOn, right.dueOn));
}

function reserveObligation(
  obligation: SetupObligationDto,
  period: Readonly<{ startsOn: CalendarDate; endsOn: CalendarDate }>,
  currency: string,
  reservations: PaycheckObligationReservationDto[],
  missing: PaycheckReviewMissingInput[],
  markEstimated: (value: boolean) => void,
): void {
  assertCalendarDate(obligation.nextDueOn);
  if (compareCalendarDates(obligation.nextDueOn, period.startsOn) < 0) {
    missing.push(`overdue-obligation:${obligation.id}`);
    return;
  }
  if (obligation.amount.status === "not-entered") {
    missing.push(`obligation-amount:${obligation.id}`);
    return;
  }
  const amount = moneyFromDto(obligation.amount.value);
  if (amount.currency !== currency) throw new CurrencyMismatchError(currency, amount.currency);
  if (amount.minor < 0n)
    throw new InvalidPaycheckReviewInputError(`Obligation ${obligation.id} cannot be negative.`);
  if (obligation.amount.status === "estimated") markEstimated(true);
  const dueDates = new Set<CalendarDate>();
  if (
    compareCalendarDates(obligation.nextDueOn, period.startsOn) >= 0 &&
    compareCalendarDates(obligation.nextDueOn, period.endsOn) <= 0
  ) {
    dueDates.add(obligation.nextDueOn);
  }
  for (const dueOn of scheduledDatesBetween(obligation.schedule, period.startsOn, period.endsOn)) {
    if (compareCalendarDates(dueOn, obligation.nextDueOn) > 0) dueDates.add(dueOn);
  }
  for (const dueOn of [...dueDates].sort(compareCalendarDates)) {
    reservations.push({
      obligationId: obligation.id,
      dueOn,
      amount: moneyToDto(amount),
      essential: obligation.essential,
    });
  }
}

function savingsReservation(
  value: SetupValue<MoneyDto>,
  currency: string | null,
  missing: PaycheckReviewMissingInput[],
  markEstimated: (value: boolean) => void,
): Money | null {
  if (value.status === "not-entered" || currency === null) {
    missing.push("savings-allocation");
    return null;
  }
  const amount = moneyFromDto(value.value);
  if (amount.currency !== currency) throw new CurrencyMismatchError(currency, amount.currency);
  if (amount.minor < 0n)
    throw new InvalidPaycheckReviewInputError("Savings allocation cannot be negative.");
  if (value.status === "estimated") markEstimated(true);
  return amount;
}

function assertDeposit(deposit: ConfirmedPaycheckDepositDto): void {
  assertId(deposit.eventId, "Deposit event");
  assertId(deposit.sourceIncomeId, "Income source");
  if (deposit.kind !== "paycheck") {
    throw new InvalidPaycheckReviewInputError(
      "Only an explicitly classified paycheck deposit can open this review.",
    );
  }
  assertCalendarDate(deposit.confirmedOn);
}

function sameDeposit(
  stored: ConfirmedPaycheckDepositDto,
  incoming: ConfirmedPaycheckDepositDto,
  incomingAmount: Money,
): boolean {
  const storedAmount = moneyFromDto(stored.amount);
  return (
    stored.kind === incoming.kind &&
    stored.confirmedOn === incoming.confirmedOn &&
    stored.sourceIncomeId === incoming.sourceIncomeId &&
    storedAmount.currency === incomingAmount.currency &&
    storedAmount.minor === incomingAmount.minor
  );
}

function assertId(value: string, context: string): void {
  if (value.trim().length === 0)
    throw new InvalidPaycheckReviewInputError(`${context} id is required.`);
}

function assertReviewStatus(status: string): asserts status is PaycheckReviewDto["status"] {
  if (
    status !== "blocked" &&
    status !== "ready" &&
    status !== "estimated" &&
    status !== "shortfall" &&
    status !== "completed"
  ) {
    throw new InvalidPaycheckReviewInputError(`Unknown paycheck review status: ${status}.`);
  }
}

function validatedAllocation(review: PaycheckReviewDto): {
  reserved: Money;
  savings: Money;
  flexibleRemainder: Money;
} {
  const reserved = moneyFromDto(review.allocation.reserved!);
  const savings = moneyFromDto(review.allocation.savings!);
  const flexibleRemainder = moneyFromDto(review.allocation.flexibleRemainder!);
  const actual = moneyFromDto(review.actualIncome);
  for (const amount of [reserved, savings, flexibleRemainder]) {
    if (amount.currency !== actual.currency)
      throw new CurrencyMismatchError(actual.currency, amount.currency);
  }
  if (reserved.minor < 0n || savings.minor < 0n) {
    throw new InvalidPaycheckReviewInputError(
      "Reservations and savings allocations cannot be negative.",
    );
  }
  if (sumMoney(actual.currency, [reserved, savings, flexibleRemainder]).minor !== actual.minor) {
    throw new InvalidPaycheckReviewInputError(
      "Review allocation must conserve the confirmed paycheck exactly.",
    );
  }
  return { reserved, savings, flexibleRemainder };
}

function unique<T>(values: readonly T[]): readonly T[] {
  return [...new Set(values)];
}
