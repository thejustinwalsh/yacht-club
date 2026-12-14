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
  type PaymentSchedule,
} from "./schedules.ts";

/** A serializable input distinguishes an explicit zero from an absent answer. */
export type SetupValue<T> =
  | Readonly<{ status: "known"; value: T }>
  | Readonly<{ status: "estimated"; value: T }>
  | Readonly<{ status: "not-entered" }>;

/** Server-recorded provenance for funds explicitly adopted from one provider balance. */
export type AvailableFundsEvidence = Readonly<{
  kind: "provider-account-balance";
  accountId: string;
  balanceKind: "available-balance" | "balance";
  amount: MoneyDto;
  observedAt: string;
  receivedAt: string;
  snapshotId: string;
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
}>;

/** Safe, scoped choices for explicitly adopting a fresh provider balance. */
export type ObservedBalanceCandidate = Readonly<{
  __typename: "ObservedBalanceCandidate";
  accountId: string;
  accountName: string;
  balanceKind: "available-balance" | "balance";
  currency: string;
  amountMinor: string;
  observedAt: string;
  receivedAt: string;
  snapshotId: string;
}>;

export type SetupConfidence = "confirmed" | "estimated";

export interface PayrollDeductionDto {
  readonly id: string;
  readonly amount: MoneyDto;
}

/** Net sources deliberately have no deduction field, preventing double subtraction. */
export type IncomePayDto =
  | Readonly<{
      mode: "net";
      takeHome: SetupValue<MoneyDto>;
    }>
  | Readonly<{
      mode: "gross";
      grossPay: SetupValue<MoneyDto>;
      payrollDeductions: SetupValue<readonly PayrollDeductionDto[]>;
    }>;

export interface IncomeSourceDto {
  readonly id: string;
  readonly label: string;
  readonly schedule: PaymentSchedule;
  readonly pay: IncomePayDto;
}

export interface SetupObligationDto {
  readonly id: string;
  readonly label: string;
  readonly amount: SetupValue<MoneyDto>;
  readonly schedule: PaymentSchedule;
  /** The next unpaid due date, supplied by the owner or reconciled source. */
  readonly nextDueOn: CalendarDate;
  readonly essential: boolean;
}

/** JSON-safe W2 setup draft. Persisting it is a server/storage responsibility. */
export interface SetupDraftDto {
  readonly baseCurrency: SetupValue<string>;
  readonly householdTimeZone: SetupValue<string>;
  readonly asOfOn: SetupValue<CalendarDate>;
  /** Current reconciled/manual funds only; an expected paycheck is never added here. */
  readonly availableFunds: SetupValue<MoneyDto>;
  /** Present only when the server adopted funds from a specific observed balance. */
  readonly availableFundsEvidence?: AvailableFundsEvidence;
  readonly incomeSources: SetupValue<readonly IncomeSourceDto[]>;
  readonly obligations: SetupValue<readonly SetupObligationDto[]>;
  /** Required when a deliberately empty commitment list means “no bills.” */
  readonly emptyObligationsAcknowledged: boolean;
}

export type SetupMissingInput =
  | "base-currency"
  | "household-time-zone"
  | "as-of-date"
  | "available-funds"
  | "income-sources"
  | "next-expected-payday"
  | "obligations"
  | "empty-obligations-acknowledgement"
  | `income-pay:${string}`
  | `income-deductions:${string}`
  | `obligation-amount:${string}`
  | `overdue-obligation:${string}`;

export interface SetupCompleteness {
  readonly canPreviewPayPeriod: boolean;
  readonly confidence: SetupConfidence | null;
  readonly missing: readonly SetupMissingInput[];
}

export interface PreviewedObligationReservationDto {
  readonly obligationId: string;
  readonly dueOn: CalendarDate;
  readonly amount: MoneyDto;
  readonly essential: boolean;
}

export interface SetupPayPeriodPreviewDto {
  readonly status: "incomplete" | "estimated" | "ready";
  readonly missing: readonly SetupMissingInput[];
  readonly nextExpectedPaydayOn: CalendarDate | null;
  /** Starts today and ends the day before an expected, unconfirmed payday. */
  readonly period: Readonly<{ startsOn: CalendarDate; endsOn: CalendarDate }> | null;
  readonly reservations: readonly PreviewedObligationReservationDto[];
  readonly reserved: MoneyDto | null;
  /** Null means the setup cannot honestly state a safe-to-spend value yet. */
  readonly safeToSpend: MoneyDto | null;
}

export class InvalidSetupInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSetupInputError";
  }
}

export function isSupportedHouseholdTimeZone(timeZone: string): boolean {
  if (!timeZone.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Evaluates whether setup has the minimum inputs for a truthful plan. Unknown
 * inputs withhold safe-to-spend; known zero money and an acknowledged empty
 * obligation list remain valid answers.
 */
export function evaluateSetupCompleteness(draft: SetupDraftDto): SetupCompleteness {
  return inspectSetupCompleteness(draft, isSupportedHouseholdTimeZone);
}

function inspectSetupCompleteness(
  draft: SetupDraftDto,
  validateTimeZone: (value: string) => boolean,
): SetupCompleteness {
  const missing: SetupMissingInput[] = [];
  let hasEstimate = false;

  const inspect = <T>(value: SetupValue<T>, missingCode: SetupMissingInput): T | null => {
    if (value.status === "not-entered") {
      missing.push(missingCode);
      return null;
    }
    if (value.status === "estimated") hasEstimate = true;
    return value.value;
  };

  const currency = inspect(draft.baseCurrency, "base-currency");
  if (currency !== null && currency.trim().length === 0) missing.push("base-currency");
  const timeZone = inspect(draft.householdTimeZone, "household-time-zone");
  if (timeZone !== null && !validateTimeZone(timeZone)) missing.push("household-time-zone");
  const asOfOn = inspect(draft.asOfOn, "as-of-date");
  if (asOfOn !== null) assertCalendarDate(asOfOn);
  const funds = inspect(draft.availableFunds, "available-funds");
  if (funds !== null) moneyFromDto(funds);
  const incomes = inspect(draft.incomeSources, "income-sources");
  if (incomes !== null) {
    if (incomes.length === 0) missing.push("income-sources");
    const incomeIds = new Set<string>();
    for (const income of incomes) {
      assertIdentity(income.id, "income source");
      if (incomeIds.has(income.id))
        throw new InvalidSetupInputError(`Duplicate income source id: ${income.id}.`);
      incomeIds.add(income.id);
      if (income.label.trim().length === 0)
        throw new InvalidSetupInputError("Each income source needs a label.");
      const pay = previewIncomeNetAmount(income.pay, currency ?? undefined);
      if (pay.status === "not-entered") {
        missing.push(
          income.pay.mode === "gross" && income.pay.payrollDeductions.status === "not-entered"
            ? `income-deductions:${income.id}`
            : `income-pay:${income.id}`,
        );
      } else if (pay.status === "estimated") {
        hasEstimate = true;
      }
    }
  }
  const obligations = inspect(draft.obligations, "obligations");
  if (obligations !== null) {
    if (obligations.length === 0 && !draft.emptyObligationsAcknowledged) {
      missing.push("empty-obligations-acknowledgement");
    }
    const obligationIds = new Set<string>();
    for (const obligation of obligations) {
      assertObligation(obligation);
      if (obligationIds.has(obligation.id))
        throw new InvalidSetupInputError(`Duplicate obligation id: ${obligation.id}.`);
      obligationIds.add(obligation.id);
      if (obligation.amount.status === "not-entered")
        missing.push(`obligation-amount:${obligation.id}`);
      else if (obligation.amount.status === "estimated") hasEstimate = true;
      else {
        const amount = moneyFromDto(obligation.amount.value);
        if (amount.minor < 0n)
          throw new InvalidSetupInputError(`Obligation ${obligation.id} cannot be negative.`);
      }
      if (asOfOn !== null && compareCalendarDates(obligation.nextDueOn, asOfOn) < 0) {
        missing.push(`overdue-obligation:${obligation.id}`);
      }
    }
  }

  if (asOfOn !== null && incomes !== null && incomes.length > 0) {
    if (nextPayday(incomes, asOfOn) === null) missing.push("next-expected-payday");
  }

  return {
    canPreviewPayPeriod: missing.length === 0,
    confidence: missing.length > 0 ? null : hasEstimate ? "estimated" : "confirmed",
    missing: unique(missing),
  };
}

/** Computes a net estimate exactly once; the net mode is already post-deduction. */
export function previewIncomeNetAmount(
  pay: IncomePayDto,
  expectedCurrency?: string,
): SetupValue<Money> {
  if (pay.mode === "net") return moneyValue(pay.takeHome, expectedCurrency, "Income take-home");
  if (pay.grossPay.status === "not-entered" || pay.payrollDeductions.status === "not-entered") {
    return { status: "not-entered" };
  }
  const gross = moneyValue(pay.grossPay, expectedCurrency, "Gross income");
  const deductions = pay.payrollDeductions;
  const deductionAmounts = deductions.value.map((deduction) => {
    assertIdentity(deduction.id, "payroll deduction");
    const amount = moneyFromDto(deduction.amount);
    if (amount.minor < 0n)
      throw new InvalidSetupInputError(`Payroll deduction ${deduction.id} cannot be negative.`);
    if (expectedCurrency !== undefined && amount.currency !== expectedCurrency) {
      throw new CurrencyMismatchError(expectedCurrency, amount.currency);
    }
    return amount;
  });
  const grossMoney = enteredValue(gross);
  const totalDeductions = sumMoney(grossMoney.currency, deductionAmounts);
  const net = subtractMoney(grossMoney, totalDeductions);
  if (net.minor < 0n)
    throw new InvalidSetupInputError("Payroll deductions cannot exceed gross income.");
  return {
    status:
      gross.status === "estimated" || deductions.status === "estimated" ? "estimated" : "known",
    value: net,
  };
}

/**
 * Reserves obligations due from today through the day before the next expected
 * payday. The expected payday contributes no money: only `availableFunds` does.
 */
export function createSetupPayPeriodPreview(draft: SetupDraftDto): SetupPayPeriodPreviewDto {
  return previewSetupPayPeriod(draft, evaluateSetupCompleteness(draft));
}

/**
 * Read compatibility for snapshots saved before supported-zone validation.
 * This calculation uses explicit calendar dates only, never converts an instant
 * using the legacy zone. New saves and completion must use the strict preview.
 */
export function recreateLegacySetupPayPeriodPreview(
  draft: SetupDraftDto,
): SetupPayPeriodPreviewDto {
  return previewSetupPayPeriod(
    draft,
    inspectSetupCompleteness(draft, (value) => value.trim().length > 0),
  );
}

function previewSetupPayPeriod(
  draft: SetupDraftDto,
  completeness: SetupCompleteness,
): SetupPayPeriodPreviewDto {
  const asOfOn = draft.asOfOn.status === "not-entered" ? null : draft.asOfOn.value;
  const incomes = draft.incomeSources.status === "not-entered" ? null : draft.incomeSources.value;
  const nextExpectedPaydayOn =
    asOfOn === null || incomes === null ? null : nextPayday(incomes, asOfOn);

  if (!completeness.canPreviewPayPeriod || asOfOn === null || nextExpectedPaydayOn === null) {
    return {
      status: "incomplete",
      missing: completeness.missing,
      nextExpectedPaydayOn,
      period: null,
      reservations: [],
      reserved: null,
      safeToSpend: null,
    };
  }

  const endsOn = addCalendarDays(nextExpectedPaydayOn, -1);
  const currency = enteredValue(draft.baseCurrency);
  const reservations = obligationReservations(
    enteredValue(draft.obligations),
    asOfOn,
    endsOn,
    currency,
  );
  const reserved = sumMoney(
    currency,
    reservations.map((reservation) => moneyFromDto(reservation.amount)),
  );
  const safeToSpend = subtractMoney(moneyFromDto(enteredValue(draft.availableFunds)), reserved);
  return {
    status: completeness.confidence === "estimated" ? "estimated" : "ready",
    missing: [],
    nextExpectedPaydayOn,
    period: { startsOn: asOfOn, endsOn },
    reservations,
    reserved: moneyToDto(reserved),
    safeToSpend: moneyToDto(safeToSpend),
  };
}

function nextPayday(
  incomes: readonly IncomeSourceDto[],
  asOfOn: CalendarDate,
): CalendarDate | null {
  const dates = incomes
    .map((income) => nextScheduledDateAfter(income.schedule, asOfOn))
    .filter((date): date is CalendarDate => date !== null)
    .sort(compareCalendarDates);
  return dates[0] ?? null;
}

function obligationReservations(
  obligations: readonly SetupObligationDto[],
  startsOn: CalendarDate,
  endsOn: CalendarDate,
  currency: string,
): readonly PreviewedObligationReservationDto[] {
  const reservations: PreviewedObligationReservationDto[] = [];
  for (const obligation of obligations) {
    const amount = moneyFromDto(enteredValue(obligation.amount));
    if (amount.currency !== currency) throw new CurrencyMismatchError(currency, amount.currency);
    if (amount.minor < 0n)
      throw new InvalidSetupInputError(`Obligation ${obligation.id} cannot be negative.`);
    const dueDates = new Set<CalendarDate>();
    if (
      compareCalendarDates(obligation.nextDueOn, startsOn) >= 0 &&
      compareCalendarDates(obligation.nextDueOn, endsOn) <= 0
    ) {
      dueDates.add(obligation.nextDueOn);
    }
    for (const dueOn of scheduledDatesBetween(obligation.schedule, startsOn, endsOn)) {
      if (compareCalendarDates(dueOn, obligation.nextDueOn) > 0) dueDates.add(dueOn);
    }
    for (const dueOn of dueDates) {
      reservations.push({
        obligationId: obligation.id,
        dueOn,
        amount: moneyToDto(amount),
        essential: obligation.essential,
      });
    }
  }
  return reservations.sort((left, right) => compareCalendarDates(left.dueOn, right.dueOn));
}

function moneyValue(
  value: SetupValue<MoneyDto>,
  expectedCurrency: string | undefined,
  context: string,
): SetupValue<Money> {
  if (value.status === "not-entered") return value;
  const money = moneyFromDto(value.value);
  if (money.minor < 0n) throw new InvalidSetupInputError(`${context} cannot be negative.`);
  if (
    expectedCurrency !== undefined &&
    expectedCurrency.trim().length > 0 &&
    money.currency !== expectedCurrency
  ) {
    throw new CurrencyMismatchError(expectedCurrency, money.currency);
  }
  return { status: value.status, value: money };
}

function assertObligation(obligation: SetupObligationDto): void {
  assertIdentity(obligation.id, "obligation");
  if (obligation.label.trim().length === 0)
    throw new InvalidSetupInputError("Each obligation needs a label.");
  assertCalendarDate(obligation.nextDueOn);
}

function assertIdentity(value: string, kind: string): void {
  if (value.trim().length === 0) throw new InvalidSetupInputError(`Each ${kind} needs an id.`);
}

function unique<T>(values: readonly T[]): readonly T[] {
  return [...new Set(values)];
}

function enteredValue<T>(value: SetupValue<T>): T {
  if (value.status === "not-entered") {
    throw new InvalidSetupInputError("A required setup value has not been entered.");
  }
  return value.value;
}
