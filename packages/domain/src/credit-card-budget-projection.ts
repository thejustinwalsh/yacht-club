import { createMoney, moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";
import {
  resolveStrategyPeriod,
  type AllocationBase,
  type HouseholdStrategy,
  type IncomeSchedule,
} from "./household-strategy.ts";
import {
  addCalendarDays,
  assertCalendarDate,
  isCalendarDate,
  type CalendarDate,
} from "./schedules.ts";
import type { CreditCardStatement } from "./credit-card-statement.ts";

export type CreditCardBudgetProjectionRow = Readonly<{
  paymentOn: CalendarDate;
  openingBalance: MoneyDto;
  interest: MoneyDto;
  payment: MoneyDto;
  closingBalance: MoneyDto;
  appliedPayments: readonly Readonly<{
    allocationId: string;
    on: CalendarDate;
    amount: MoneyDto;
  }>[];
  minimumShortfall: MoneyDto;
}>;
export type CreditCardBudgetProjection =
  | Readonly<{ status: "unavailable"; reasons: readonly string[] }>
  | Readonly<{
      status: "available";
      strategyRevision: number | null;
      projection: Readonly<{
        rows: readonly CreditCardBudgetProjectionRow[];
        payoffOn: CalendarDate | null;
        totalInterest: MoneyDto;
        totalCash: MoneyDto;
        status: "paid-off" | "horizon-exceeded" | "schedule-exhausted";
        unusedPlannedEvents: readonly Readonly<{
          allocationId: string;
          on: CalendarDate;
          amount: MoneyDto;
        }>[];
        model: Readonly<{
          kind: "credit-card-budget-monthly";
          annualAprPercent: string;
          interestRounding: "half-up-minor";
          paymentDatePolicy: "statement-next-payment-then-monthly-anniversary-clamped";
          minimumPayment: "comparison-floor-only";
          newCharges: "none";
          fees: "none";
          apr: "fixed-current-statement-rate";
          minimum: "fixed-current-statement-amount";
        }>;
      }>;
    }>;

type CreditCardBudgetModel = Readonly<{
  kind: "credit-card-budget-monthly";
  annualAprPercent: string;
  interestRounding: "half-up-minor";
  paymentDatePolicy: "statement-next-payment-then-monthly-anniversary-clamped";
  minimumPayment: "comparison-floor-only";
  newCharges: "none";
  fees: "none";
  apr: "fixed-current-statement-rate";
  minimum: "fixed-current-statement-amount";
}>;

/** Uses only the saved debt commitment for this account; it never accepts a second payment input. */
export function projectCreditCardBudget(
  input: Readonly<{
    statement: CreditCardStatement;
    strategy: HouseholdStrategy | null;
    incomeSchedules: readonly IncomeSchedule[];
    confirmedBases?: readonly AllocationBase[];
    maxPayments: number;
  }>,
): CreditCardBudgetProjection {
  const maxPayments = input.maxPayments;
  if (!Number.isSafeInteger(maxPayments) || maxPayments < 1 || maxPayments > 600)
    throw new TypeError("maxPayments must be an integer from 1 through 600.");
  const { statement, strategy } = input;
  const asOfOn = calendarDate(statement.asOfOn);
  const firstDue = calendarDate(statement.nextPaymentOn);
  const balance = moneyFromDto(statement.balance);
  const minimum = moneyFromDto(statement.minimumPayment);
  if (balance.minor < 0n || minimum.minor < 0n || balance.currency !== minimum.currency)
    throw new TypeError("Statement amounts must be nonnegative and use one currency.");
  const rate = parseApr(statement.annualAprPercent);
  const model = modelFor(statement.annualAprPercent);
  if (balance.minor === 0n)
    return available(
      strategy?.revision ?? null,
      [],
      null,
      0n,
      0n,
      "paid-off",
      [],
      model,
      balance.currency,
    );
  const matching =
    strategy?.allocations.filter(
      (rule) => rule.target.kind === "debt" && rule.target.id === statement.accountId,
    ) ?? [];
  const reasons: string[] = [];
  if (matching.length === 0) reasons.push("debt-payment-missing");
  if (strategy && strategy.currency !== balance.currency)
    reasons.push("strategy-currency-mismatch");
  if (matching.some((rule) => missingPaycheckSchedule(rule.schedule, input.incomeSchedules)))
    reasons.push("income-schedule-missing");
  if (reasons.length)
    return { status: "unavailable", reasons: Object.freeze([...new Set(reasons)]) };

  const finiteScheduleOnly = matching.every(
    (rule) => rule.endsOn !== null || isFiniteSchedule(rule.schedule, input.incomeSchedules),
  );
  const modeledThrough = dateAtMonthlyOffset(firstDue, maxPayments - 1);
  const scheduleEndsWithinHorizon =
    finiteScheduleOnly &&
    matching
      .map((rule) => lastKnownPaymentDate(rule, input.incomeSchedules))
      .filter((date): date is CalendarDate => date !== null)
      .every((date) => modeledThrough !== null && date <= modeledThrough);
  let remaining = balance.minor;
  let totalInterest = 0n;
  let totalCash = 0n;
  let previous = asOfOn;
  let due = firstDue;
  const events: { allocationId: string; on: CalendarDate; due: CalendarDate; amount: bigint }[] =
    [];
  const rows: CreditCardBudgetProjectionRow[] = [];
  let scanPrevious = previous;
  let scanDue: CalendarDate | null = due;
  for (let index = 0; strategy && index < maxPayments && scanDue !== null; index++) {
    const periodStart = addCalendarDays(scanPrevious, 1);
    if (periodStart <= scanDue) {
      const relevantStrategy: HouseholdStrategy = { ...strategy, allocations: matching };
      const relevantSchedules = input.incomeSchedules.filter((schedule) =>
        matching.some(
          (rule) =>
            isPerPaycheck(rule.schedule) &&
            rule.schedule.incomeSourceId === schedule.incomeSourceId,
        ),
      );
      const confirmedBases = matchingBasesForPeriod(
        matching,
        input.confirmedBases ?? [],
        periodStart,
        scanDue,
        balance.currency,
      );
      if (confirmedBases === null)
        return { status: "unavailable", reasons: ["ambiguous-percentage-base"] };
      const resolved = resolveStrategyPeriod(
        relevantStrategy,
        { startsOn: periodStart, endsOn: scanDue },
        confirmedBases,
        relevantSchedules,
      );
      for (const entry of resolved.entries) {
        if (entry.target.kind !== "debt" || entry.target.id !== statement.accountId) continue;
        if (entry.amount === null)
          return { status: "unavailable", reasons: ["future-percentage-basis-unknown"] };
        const eventOn: CalendarDate = entry.on;
        events.push({
          allocationId: entry.allocationId,
          on: eventOn,
          due: scanDue,
          amount: BigInt(entry.amount.minor),
        });
      }
      if (
        resolved.unresolvedSchedule &&
        matching.some((rule) => rule.schedule.kind === "per-paycheck")
      )
        return { status: "unavailable", reasons: ["income-schedule-missing"] };
    }
    scanPrevious = scanDue;
    scanDue = dateAtMonthlyOffset(firstDue, index + 1);
  }
  if (scheduleEndsWithinHorizon && events.length === 0) {
    return { status: "unavailable", reasons: ["payment-schedule-exhausted"] };
  }
  const lastPlannedDue = scheduleEndsWithinHorizon
    ? events.reduce<CalendarDate | null>(
        (latest, event) => (latest === null || event.due > latest ? event.due : latest),
        null,
      )
    : null;
  for (let index = 0; index < maxPayments; index++) {
    if (lastPlannedDue !== null && due > lastPlannedDue) break;
    const interest = monthlyInterest(remaining, rate);
    const dueEvents = events.filter((event) => event.due === due);
    const planned = dueEvents.reduce((sum, event) => sum + event.amount, 0n);
    const payment = min(planned, remaining + interest);
    const closing = remaining + interest - payment;
    const applied: { allocationId: string; on: CalendarDate; amount: MoneyDto }[] = [];
    const unused: { allocationId: string; on: CalendarDate; amount: bigint }[] = [];
    let remainingApplied = payment;
    for (const event of dueEvents) {
      const appliedAmount = min(event.amount, remainingApplied);
      remainingApplied -= appliedAmount;
      if (appliedAmount > 0n)
        applied.push({
          allocationId: event.allocationId,
          on: event.on,
          amount: dto(balance.currency, appliedAmount),
        });
      if (event.amount > appliedAmount)
        unused.push({
          allocationId: event.allocationId,
          on: event.on,
          amount: event.amount - appliedAmount,
        });
    }
    rows.push(
      Object.freeze({
        paymentOn: due,
        openingBalance: dto(balance.currency, remaining),
        interest: dto(balance.currency, interest),
        payment: dto(balance.currency, payment),
        closingBalance: dto(balance.currency, closing),
        appliedPayments: Object.freeze(applied),
        minimumShortfall: dto(
          balance.currency,
          min(max0(minimum.minor - payment), remaining + interest - payment),
        ),
      }),
    );
    totalInterest += interest;
    totalCash += payment;
    if (closing === 0n) {
      const later = events
        .filter((event) => event.due > due)
        .map((event) => ({ allocationId: event.allocationId, on: event.on, amount: event.amount }));
      return available(
        strategy?.revision ?? null,
        rows,
        due,
        totalInterest,
        totalCash,
        "paid-off",
        [...unused, ...later],
        model,
        balance.currency,
      );
    }
    remaining = closing;
    const nextDue = dateAtMonthlyOffset(firstDue, index + 1);
    if (nextDue === null) break;
    previous = due;
    due = nextDue;
  }
  return available(
    strategy?.revision ?? null,
    rows,
    null,
    totalInterest,
    totalCash,
    scheduleEndsWithinHorizon ? "schedule-exhausted" : "horizon-exceeded",
    [],
    model,
    balance.currency,
  );
}

function matchingBasesForPeriod(
  rules: readonly HouseholdStrategy["allocations"][number][],
  bases: readonly AllocationBase[],
  startsOn: CalendarDate,
  endsOn: CalendarDate,
  currency: string,
): readonly AllocationBase[] | null {
  const required = new Set(
    rules.flatMap((rule) =>
      rule.amount.kind === "percentage" && rule.amount.basisPoints > 0
        ? [`${rule.amount.incomeSourceId}:${rule.amount.basis}`]
        : [],
    ),
  );
  const selected = bases.filter(
    (base) =>
      required.has(`${base.incomeSourceId}:${base.basis}`) &&
      base.on >= startsOn &&
      base.on <= endsOn &&
      base.amount.currency === currency,
  );
  const seen = new Set<string>();
  for (const base of selected) {
    const key = `${base.incomeSourceId}:${base.on}:${base.basis}`;
    if (seen.has(key)) return null;
    seen.add(key);
  }
  return selected;
}

function available(
  strategyRevision: number | null,
  rows: readonly CreditCardBudgetProjectionRow[],
  payoffOn: CalendarDate | null,
  interest: bigint,
  cash: bigint,
  status: "paid-off" | "horizon-exceeded" | "schedule-exhausted",
  unused: readonly { allocationId: string; on: CalendarDate; amount: bigint }[],
  model: CreditCardBudgetModel,
  currency: string,
): CreditCardBudgetProjection {
  return {
    status: "available",
    strategyRevision,
    projection: {
      rows: Object.freeze([...rows]),
      payoffOn,
      totalInterest: dto(currency, interest),
      totalCash: dto(currency, cash),
      status,
      unusedPlannedEvents: Object.freeze(
        unused.map((event) => ({
          allocationId: event.allocationId,
          on: event.on,
          amount: dto(currency, event.amount),
        })),
      ),
      model,
    },
  };
}
function dto(currency: string, minor: bigint): MoneyDto {
  return moneyToDto(createMoney(currency, minor));
}
function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}
function max0(a: bigint): bigint {
  return a > 0n ? a : 0n;
}
function monthlyInterest(amount: bigint, rate: { numerator: bigint; denominator: bigint }): bigint {
  return (amount * rate.numerator * 2n + rate.denominator) / (rate.denominator * 2n);
}
function parseApr(value: string): { numerator: bigint; denominator: bigint } {
  if (
    typeof value !== "string" ||
    !/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(value) ||
    value.length > 10
  )
    throw new TypeError("Invalid statement APR.");
  const [whole, fraction = ""] = value.split(".");
  if (
    Number(whole) > 100 ||
    (whole === "100" && fraction.length > 0) ||
    (fraction && fraction.endsWith("0"))
  )
    throw new TypeError("Invalid statement APR.");
  return {
    numerator: BigInt(`${whole}${fraction}`),
    denominator: 1200n * 10n ** BigInt(fraction.length),
  };
}
function dateAtMonthlyOffset(anchor: CalendarDate, offset: number): CalendarDate | null {
  const year = Number(anchor.slice(0, 4));
  const month = Number(anchor.slice(5, 7));
  const day = Number(anchor.slice(8, 10));
  const absoluteMonth = year * 12 + month - 1 + offset;
  const nextYear = Math.floor(absoluteMonth / 12);
  const nextMonth = (absoluteMonth % 12) + 1;
  if (nextYear > 9999) return null;
  const last = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const next = `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
  return isCalendarDate(next) ? next : null;
}
function modelFor(annualAprPercent: string): CreditCardBudgetModel {
  return Object.freeze({
    kind: "credit-card-budget-monthly",
    annualAprPercent,
    interestRounding: "half-up-minor",
    paymentDatePolicy: "statement-next-payment-then-monthly-anniversary-clamped",
    minimumPayment: "comparison-floor-only",
    newCharges: "none",
    fees: "none",
    apr: "fixed-current-statement-rate",
    minimum: "fixed-current-statement-amount",
  });
}
function calendarDate(value: string): CalendarDate {
  assertCalendarDate(value);
  return value;
}
function isPerPaycheck(
  schedule: HouseholdStrategy["allocations"][number]["schedule"],
): schedule is Extract<
  HouseholdStrategy["allocations"][number]["schedule"],
  { kind: "per-paycheck" }
> {
  return schedule.kind === "per-paycheck";
}
function isFiniteSchedule(
  schedule: HouseholdStrategy["allocations"][number]["schedule"],
  incomeSchedules: readonly IncomeSchedule[],
): boolean {
  if (isPerPaycheck(schedule)) {
    return (
      incomeSchedules.find((item) => item.incomeSourceId === schedule.incomeSourceId)?.schedule
        .kind === "irregular"
    );
  }
  return schedule.kind === "irregular";
}
function lastKnownPaymentDate(
  rule: HouseholdStrategy["allocations"][number],
  incomeSchedules: readonly IncomeSchedule[],
): CalendarDate | null {
  let schedule = rule.schedule;
  if (isPerPaycheck(schedule)) {
    const incomeSourceId = schedule.incomeSourceId;
    const incomeSchedule = incomeSchedules.find((item) => item.incomeSourceId === incomeSourceId);
    if (!incomeSchedule) return null;
    schedule = incomeSchedule.schedule;
  }
  if (schedule.kind === "irregular") {
    const dates = schedule.expectedOn.filter(
      (date) => date >= rule.startsOn && (rule.endsOn === null || date <= rule.endsOn),
    );
    if (dates.length === 0) return null;
    return dates.reduce((latest, date) => (date > latest ? date : latest));
  }
  return rule.endsOn;
}
function missingPaycheckSchedule(
  schedule: HouseholdStrategy["allocations"][number]["schedule"],
  schedules: readonly IncomeSchedule[],
): boolean {
  return (
    isPerPaycheck(schedule) &&
    !schedules.some((item) => item.incomeSourceId === schedule.incomeSourceId)
  );
}
