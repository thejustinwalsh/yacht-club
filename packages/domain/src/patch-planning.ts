import { assertSameCurrency, moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";
import {
  addCalendarDays,
  assertCalendarDate,
  compareCalendarDates,
  scheduledDatesBetween,
  type CalendarDate,
  type PaymentSchedule,
} from "./schedules.ts";

export type PlanningStatus = "fits" | "tight" | "short" | "needs-information";

export type PurchaseOperatingCostKind =
  | "insurance"
  | "maintenance"
  | "utilities"
  | "fees"
  | "taxes"
  | "service"
  | "other";

export type PurchaseOperatingCost = Readonly<{
  kind: PurchaseOperatingCostKind;
  amount: MoneyDto;
  schedule: PaymentSchedule;
}>;

export type PurchasePlanningInput = Readonly<{
  currentOn: CalendarDate;
  purchase:
    | Readonly<{ kind: "one-time"; amount: MoneyDto }>
    | Readonly<{ kind: "recurring"; amount: MoneyDto; schedule: PaymentSchedule }>
    | Readonly<{
        kind: "financed";
        upfront: MoneyDto;
        payment: MoneyDto | null;
        paymentSchedule: PaymentSchedule | null;
        termMonths: number | null;
        aprBasisPoints: number | null;
      }>;
  /** Unknown ownership costs prevent a complete affordability status. */
  operatingCosts: Readonly<{
    knownRecurring: readonly PurchaseOperatingCost[];
    unknownKinds: readonly string[];
  }>;
  cash: Readonly<{
    /** Spendable cash after existing reserves/protected funds have already been removed. */
    availableSpending: MoneyDto | null;
    /** Current balance and floor are used only to report reserve shortfall. */
    reserveBalance: MoneyDto | null;
    reserveFloor: MoneyDto | null;
  }>;
  payPeriod: Readonly<{
    startsOn: CalendarDate;
    endsOn: CalendarDate;
    schedule: PaymentSchedule | null;
    confirmedIncome: MoneyDto | null;
    /** Displayed as conditional future capacity only; never treated as received cash. */
    expectedIncome: MoneyDto | null;
    existingObligations: MoneyDto | null;
    plannedSpending: MoneyDto | null;
    plannedGoalContributions: MoneyDto | null;
  }>;
  /** Optional household-selected threshold. With no threshold, zero is the tight boundary. */
  tightRemainder?: MoneyDto;
}>;

export type PurchaseAffordabilityResult = Readonly<{
  status: PlanningStatus;
  missingInputs: readonly string[];
  assumptions: readonly string[];
  cash: Readonly<{
    before: MoneyDto | null;
    purchaseCost: MoneyDto | null;
    after: MoneyDto | null;
    reserveShortfall: Readonly<{ before: MoneyDto | null; after: MoneyDto | null }>;
    status: PlanningStatus;
  }>;
  payPeriod: Readonly<{
    confirmedIncome: MoneyDto | null;
    expectedIncome: MoneyDto | null;
    payDatesRemaining: number | null;
    capacityBefore: MoneyDto | null;
    purchaseCost: MoneyDto | null;
    capacityAfter: MoneyDto | null;
    conditionalCapacityAfterExpectedIncome: MoneyDto | null;
    status: PlanningStatus;
  }>;
  costs: Readonly<{
    upfront: MoneyDto | null;
    scheduledPaymentsInPeriod: MoneyDto | null;
    operatingCostsInPeriod: MoneyDto | null;
    knownCostInPeriod: MoneyDto | null;
  }>;
}>;

export type GoalContributionInput = Readonly<{
  currentOn: CalendarDate;
  goal: Readonly<{
    target: MoneyDto;
    alreadyFunded: MoneyDto;
    deadlineOn: CalendarDate;
  }>;
  /** Must be the household's configured pay schedule, including irregular dates where used. */
  incomeSchedule: PaymentSchedule | null;
  confirmedIncomePerPayPeriod: MoneyDto | null;
  /** Reported separately and excluded from confirmed affordability. */
  expectedIncomePerPayPeriod: MoneyDto | null;
  existingPerPayPeriodCommitments: MoneyDto | null;
  tightRemainder?: MoneyDto;
}>;

export type GoalContributionResult = Readonly<{
  status: PlanningStatus;
  missingInputs: readonly string[];
  assumptions: readonly string[];
  goalShortfall: MoneyDto;
  payDatesRemaining: number | null;
  requiredPerPaycheck: MoneyDto | null;
  confirmedCapacityPerPaycheck: MoneyDto | null;
  expectedIncomePerPaycheck: MoneyDto | null;
  conditionalCapacityPerPaycheck: MoneyDto | null;
  remainderAfterContribution: MoneyDto | null;
  contributionStatus: PlanningStatus;
}>;

export class InvalidPatchPlanningInputError extends Error {
  override name = "InvalidPatchPlanningInputError";
}

/** Computes current and pay-period affordability from exact inputs only. */
export function calculatePurchaseAffordability(
  input: PurchasePlanningInput,
): PurchaseAffordabilityResult {
  const missing = new Set<string>();
  const assumptions: string[] = [
    "Available spending is already net of protected funds; the reserve floor is reported separately.",
    "Expected income is excluded from confirmed cash and affordability status.",
    "Negative remaining capacity is short; zero through the supplied tight remainder is tight; higher capacity fits.",
  ];
  date(input.currentOn, "currentOn");
  date(input.payPeriod.startsOn, "payPeriod.startsOn");
  date(input.payPeriod.endsOn, "payPeriod.endsOn");
  if (compareCalendarDates(input.payPeriod.startsOn, input.payPeriod.endsOn) > 0)
    fail("Pay period ends before it starts.");
  if (
    compareCalendarDates(input.currentOn, input.payPeriod.startsOn) < 0 ||
    compareCalendarDates(input.currentOn, input.payPeriod.endsOn) > 0
  )
    fail("Current household date must be inside the supplied pay period.");
  const currency = firstCurrency(input);
  const tight = input.tightRemainder
    ? read(input.tightRemainder, currency, "tightRemainder").minor
    : 0n;
  if (tight < 0n) fail("tightRemainder cannot be negative.");
  const available = optionalMoney(
    input.cash.availableSpending,
    currency,
    "cash.availableSpending",
    missing,
  );
  const reserveBalance = optionalMoney(
    input.cash.reserveBalance,
    currency,
    "cash.reserveBalance",
    missing,
  );
  const reserveFloor = optionalMoney(
    input.cash.reserveFloor,
    currency,
    "cash.reserveFloor",
    missing,
  );
  const confirmedIncome = optionalMoney(
    input.payPeriod.confirmedIncome,
    currency,
    "payPeriod.confirmedIncome",
    missing,
  );
  const expectedIncome = optionalMoney(
    input.payPeriod.expectedIncome,
    currency,
    "payPeriod.expectedIncome",
    missing,
    false,
  );
  const payDatesRemaining =
    input.payPeriod.schedule === null
      ? (missing.add("payPeriod.schedule"), null)
      : scheduledDatesBetween(
          input.payPeriod.schedule,
          compareCalendarDates(input.currentOn, input.payPeriod.startsOn) < 0
            ? input.payPeriod.startsOn
            : input.currentOn,
          input.payPeriod.endsOn,
        ).length;
  const obligations = optionalMoney(
    input.payPeriod.existingObligations,
    currency,
    "payPeriod.existingObligations",
    missing,
  );
  const plannedSpending = optionalMoney(
    input.payPeriod.plannedSpending,
    currency,
    "payPeriod.plannedSpending",
    missing,
  );
  const plannedGoals = optionalMoney(
    input.payPeriod.plannedGoalContributions,
    currency,
    "payPeriod.plannedGoalContributions",
    missing,
  );
  const upfront = purchaseUpfront(input.purchase, currency);
  const corePayments = purchasePayments(input.purchase, currency, input, missing);
  const operating = operatingCosts(input, currency, missing);

  const reserveShortfall =
    reserveBalance === null || reserveFloor === null
      ? null
      : maxZero(reserveFloor - reserveBalance);
  const cashCost = upfront === null ? null : upfront + operating.immediate;
  const cashAfter = available === null || cashCost === null ? null : available - cashCost;
  const reserveShortfallAfter =
    reserveBalance === null || reserveFloor === null || cashAfter === null
      ? null
      : maxZero(reserveFloor - (reserveBalance - maxZero(-cashAfter)));

  const baseCapacity =
    confirmedIncome === null ||
    obligations === null ||
    plannedSpending === null ||
    plannedGoals === null
      ? null
      : confirmedIncome - obligations - plannedSpending - plannedGoals;
  const purchasePeriodCost =
    corePayments === null || operating.inPeriod === null
      ? null
      : corePayments + operating.inPeriod + (isImmediate(input.purchase) ? (upfront ?? 0n) : 0n);
  const capacityAfter =
    baseCapacity === null || purchasePeriodCost === null ? null : baseCapacity - purchasePeriodCost;
  const conditionalCapacity =
    capacityAfter === null || expectedIncome === null ? null : capacityAfter + expectedIncome;

  const fullySpecified = missing.size === 0;
  const cashStatus = statusFor(cashAfter, tight, fullySpecified);
  const periodStatus = statusFor(capacityAfter, tight, fullySpecified);
  const status = combineStatus(cashStatus, periodStatus, fullySpecified);
  const knownTotal =
    upfront === null || corePayments === null || operating.inPeriod === null
      ? null
      : upfront + corePayments + operating.inPeriod;
  return {
    status,
    missingInputs: [...missing],
    assumptions,
    cash: {
      before: dto(currency, available),
      purchaseCost: dto(currency, cashCost),
      after: dto(currency, cashAfter),
      reserveShortfall: {
        before: dto(currency, reserveShortfall),
        after: dto(currency, reserveShortfallAfter),
      },
      status: cashStatus,
    },
    payPeriod: {
      confirmedIncome: dto(currency, confirmedIncome),
      expectedIncome: dto(currency, expectedIncome),
      payDatesRemaining,
      capacityBefore: dto(currency, baseCapacity),
      purchaseCost: dto(currency, purchasePeriodCost),
      capacityAfter: dto(currency, capacityAfter),
      conditionalCapacityAfterExpectedIncome: dto(currency, conditionalCapacity),
      status: periodStatus,
    },
    costs: {
      upfront: dto(currency, upfront),
      scheduledPaymentsInPeriod: dto(currency, corePayments),
      operatingCostsInPeriod: dto(currency, operating.inPeriod),
      knownCostInPeriod: dto(currency, knownTotal),
    },
  };
}

/** Proposes the exact even per-paycheck amount needed to reach a dated savings goal. */
export function calculateGoalContribution(input: GoalContributionInput): GoalContributionResult {
  const missing = new Set<string>();
  const assumptions = [
    "Pay dates are counted strictly after the current household date and through the goal deadline.",
    "Expected income is excluded from confirmed per-paycheck capacity.",
    "Negative remaining capacity is short; zero through the supplied tight remainder is tight; higher capacity fits.",
  ];
  date(input.currentOn, "currentOn");
  date(input.goal.deadlineOn, "goal.deadlineOn");
  if (compareCalendarDates(input.goal.deadlineOn, input.currentOn) <= 0)
    fail("Goal deadline must be after the current household date.");
  const target = read(input.goal.target, undefined, "goal.target");
  const funded = read(input.goal.alreadyFunded, target.currency, "goal.alreadyFunded");
  if (target.minor < 0n || funded.minor < 0n) fail("Goal amounts cannot be negative.");
  const shortfall = maxZero(target.minor - funded.minor);
  const dates =
    input.incomeSchedule === null
      ? (missing.add("incomeSchedule"), null)
      : scheduledDatesBetween(
          input.incomeSchedule,
          addCalendarDays(input.currentOn, 1),
          input.goal.deadlineOn,
        ).length;
  if (dates === 0) missing.add("payDatesRemaining");
  const confirmed = optionalMoney(
    input.confirmedIncomePerPayPeriod,
    target.currency,
    "confirmedIncomePerPayPeriod",
    missing,
  );
  const expected = optionalMoney(
    input.expectedIncomePerPayPeriod,
    target.currency,
    "expectedIncomePerPayPeriod",
    missing,
    false,
  );
  const commitments = optionalMoney(
    input.existingPerPayPeriodCommitments,
    target.currency,
    "existingPerPayPeriodCommitments",
    missing,
  );
  const tight = input.tightRemainder
    ? read(input.tightRemainder, target.currency, "tightRemainder").minor
    : 0n;
  if (tight < 0n) fail("tightRemainder cannot be negative.");
  const required =
    dates === null || dates === 0 ? null : (shortfall + BigInt(dates) - 1n) / BigInt(dates);
  const capacity = confirmed === null || commitments === null ? null : confirmed - commitments;
  const remainder = required === null || capacity === null ? null : capacity - required;
  const fullySpecified = missing.size === 0;
  const contributionStatus = statusFor(remainder, tight, fullySpecified);
  return {
    status: contributionStatus,
    missingInputs: [...missing],
    assumptions,
    goalShortfall: moneyToDto({ currency: target.currency, minor: shortfall }),
    payDatesRemaining: dates,
    requiredPerPaycheck: dto(target.currency, required),
    confirmedCapacityPerPaycheck: dto(target.currency, capacity),
    expectedIncomePerPaycheck: dto(target.currency, expected),
    conditionalCapacityPerPaycheck:
      capacity === null || expected === null
        ? null
        : moneyToDto({ currency: target.currency, minor: capacity + expected }),
    remainderAfterContribution: dto(target.currency, remainder),
    contributionStatus,
  };
}

function purchaseUpfront(
  purchase: PurchasePlanningInput["purchase"],
  currency: string,
): bigint | null {
  const amount =
    purchase.kind === "financed"
      ? purchase.upfront
      : purchase.kind === "one-time"
        ? purchase.amount
        : null;
  if (amount === null) return 0n;
  return nonnegative(
    read(amount, currency, `purchase.${purchase.kind === "financed" ? "upfront" : "amount"}`),
    "purchase amount",
  );
}

function purchasePayments(
  purchase: PurchasePlanningInput["purchase"],
  currency: string,
  input: PurchasePlanningInput,
  missing: Set<string>,
): bigint | null {
  if (purchase.kind === "one-time") return 0n;
  let amount: MoneyDto;
  let schedule: PaymentSchedule;
  if (purchase.kind === "recurring") {
    amount = purchase.amount;
    schedule = purchase.schedule;
  } else {
    if (purchase.payment === null) {
      missing.add("purchase.payment");
      return null;
    }
    if (purchase.paymentSchedule === null) {
      missing.add("purchase.paymentSchedule");
      return null;
    }
    if (purchase.termMonths === null) missing.add("purchase.termMonths");
    if (purchase.aprBasisPoints === null) missing.add("purchase.aprBasisPoints");
    if (
      purchase.termMonths !== null &&
      (!Number.isSafeInteger(purchase.termMonths) || purchase.termMonths < 1)
    )
      fail("Financing term must be a positive integer number of months.");
    if (
      purchase.aprBasisPoints !== null &&
      (!Number.isSafeInteger(purchase.aprBasisPoints) || purchase.aprBasisPoints < 0)
    )
      fail("APR basis points must be a nonnegative safe integer.");
    amount = purchase.payment;
    schedule = purchase.paymentSchedule;
  }
  const parsed = nonnegative(read(amount, currency, "purchase.payment"), "purchase payment");
  return scheduledAmountInPeriod(
    schedule,
    parsed,
    input.currentOn,
    input.payPeriod.startsOn,
    input.payPeriod.endsOn,
  );
}

function operatingCosts(
  input: PurchasePlanningInput,
  currency: string,
  missing: Set<string>,
): { immediate: bigint; inPeriod: bigint | null } {
  let immediate = 0n;
  let inPeriod = 0n;
  for (const cost of input.operatingCosts.knownRecurring) {
    const amount = nonnegative(
      read(cost.amount, currency, `operatingCosts.${cost.kind}`),
      "operating cost",
    );
    if (
      compareCalendarDates(input.currentOn, input.payPeriod.startsOn) >= 0 &&
      compareCalendarDates(input.currentOn, input.payPeriod.endsOn) <= 0
    ) {
      inPeriod += scheduledAmountInPeriod(
        cost.schedule,
        amount,
        input.currentOn,
        input.payPeriod.startsOn,
        input.payPeriod.endsOn,
      );
    }
  }
  if (input.operatingCosts.unknownKinds.length > 0) {
    input.operatingCosts.unknownKinds.forEach((kind, index) => {
      if (typeof kind !== "string" || kind.trim() === "")
        fail(`Unknown operating cost ${index} must have a label.`);
      missing.add(`operatingCosts.unknownKinds.${kind}`);
    });
  }
  if (input.purchase.kind === "one-time") immediate = 0n;
  return {
    immediate,
    inPeriod:
      input.operatingCosts.knownRecurring.length === 0 &&
      input.operatingCosts.unknownKinds.length === 0
        ? 0n
        : input.operatingCosts.unknownKinds.length > 0
          ? null
          : inPeriod,
  };
}

function scheduledAmountInPeriod(
  schedule: PaymentSchedule,
  amount: bigint,
  currentOn: CalendarDate,
  startsOn: CalendarDate,
  endsOn: CalendarDate,
): bigint {
  const from = compareCalendarDates(startsOn, currentOn) < 0 ? currentOn : startsOn;
  if (compareCalendarDates(from, endsOn) > 0) return 0n;
  return amount * BigInt(scheduledDatesBetween(schedule, from, endsOn).length);
}

function isImmediate(purchase: PurchasePlanningInput["purchase"]): boolean {
  return purchase.kind === "one-time" || purchase.kind === "financed";
}

function firstCurrency(input: PurchasePlanningInput): string {
  const candidates: (MoneyDto | null)[] = [
    input.purchase.kind === "financed"
      ? input.purchase.upfront
      : input.purchase.kind === "one-time"
        ? input.purchase.amount
        : null,
    input.purchase.kind === "recurring"
      ? input.purchase.amount
      : input.purchase.kind === "financed"
        ? input.purchase.payment
        : null,
    input.cash.availableSpending,
    input.cash.reserveBalance,
    input.cash.reserveFloor,
    input.payPeriod.confirmedIncome,
    input.payPeriod.expectedIncome,
    input.payPeriod.existingObligations,
    input.payPeriod.plannedSpending,
    input.payPeriod.plannedGoalContributions,
    input.tightRemainder ?? null,
    ...input.operatingCosts.knownRecurring.map((item) => item.amount),
  ];
  const currency = candidates.find((value) => value !== null)?.currency;
  if (currency === undefined || !/^[A-Z]{3}$/.test(currency))
    fail("At least one valid money currency is required.");
  return currency;
}

function optionalMoney(
  value: MoneyDto | null,
  currency: string,
  key: string,
  missing: Set<string>,
  required = true,
): bigint | null {
  if (value === null) {
    if (required) missing.add(key);
    return null;
  }
  const amount = read(value, currency, key);
  if (amount.minor < 0n) fail(`${key} cannot be negative.`);
  return amount.minor;
}

function read(value: MoneyDto, currency: string | undefined, label: string) {
  let parsed;
  try {
    parsed = moneyFromDto(value);
  } catch {
    fail(`${label} must be canonical integer minor-unit money.`);
  }
  if (!/^[A-Z]{3}$/.test(parsed.currency))
    fail(`${label} currency must be an uppercase ISO-style code.`);
  if (currency !== undefined) assertSameCurrency({ currency, minor: 0n }, parsed);
  return parsed;
}

function nonnegative(value: ReturnType<typeof moneyFromDto>, label: string): bigint {
  if (value.minor < 0n) fail(`${label} cannot be negative.`);
  return value.minor;
}

function maxZero(value: bigint): bigint {
  return value > 0n ? value : 0n;
}

function dto(currency: string, amount: bigint | null): MoneyDto | null {
  return amount === null ? null : moneyToDto({ currency, minor: amount });
}

function statusFor(remainder: bigint | null, tight: bigint, complete: boolean): PlanningStatus {
  if (remainder === null || !complete) return "needs-information";
  if (remainder < 0n) return "short";
  if (remainder <= tight) return "tight";
  return "fits";
}

function combineStatus(
  cash: PlanningStatus,
  period: PlanningStatus,
  complete: boolean,
): PlanningStatus {
  if (!complete || cash === "needs-information" || period === "needs-information")
    return "needs-information";
  if (cash === "short" || period === "short") return "short";
  if (cash === "tight" || period === "tight") return "tight";
  return "fits";
}

function date(value: string, label: string): CalendarDate {
  try {
    assertCalendarDate(value);
  } catch {
    fail(`${label} must be a real household calendar date.`);
  }
  return value;
}

function fail(message: string): never {
  throw new InvalidPatchPlanningInputError(message);
}
