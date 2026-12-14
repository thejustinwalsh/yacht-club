import { assertSameCurrency, type Money, type MoneyDto } from "./money.ts";
import { isCalendarDate } from "./schedules.ts";

const MAX_INTEGER_DIGITS = 60;
const CURRENCY = /^[A-Z]{3}$/;
const CANONICAL_NONNEGATIVE_INTEGER = /^(?:0|[1-9]\d*)$/;
const CANONICAL_PERCENT = /^(?:0|[1-9]\d*)(?:\.(\d{1,6}))?$/;

/** Explicit fixed-note-rate inputs. Escrow is modeled as cash flow, never principal. */
export interface FixedRateMortgageInput {
  readonly principal: MoneyDto;
  /**
   * Contractual annual note interest rate as a canonical decimal percent, not
   * APR. For example, `6.125` represents an exact 6.125 percent annual rate.
   */
  readonly annualInterestRatePercent: string;
  readonly monthlyPrincipalAndInterest: MoneyDto;
  readonly monthlyEscrow: MoneyDto;
  readonly extraMonthlyPrincipal: MoneyDto;
  /** Dated committed contributions applied on the next contractual payment date. */
  readonly extraPrincipalEvents?: readonly MortgageExtraPrincipalEvent[];
  readonly firstPaymentOn: string;
  /** Lower bound for dated events when projecting from a statement boundary. */
  readonly projectionStartOn?: string;
  /** Original contractual day, preserved when resuming after a clamped month. */
  readonly paymentAnchorDay?: number;
  readonly maxPayments: number;
}

export interface MortgageExtraPrincipalEvent {
  readonly allocationId: string;
  readonly on: string;
  readonly amount: MoneyDto;
}

export interface MortgageProjectionRowDto {
  readonly paymentOn: string;
  readonly openingPrincipal: MoneyDto;
  readonly interest: MoneyDto;
  readonly scheduledPI: MoneyDto;
  readonly extraPrincipal: MoneyDto;
  readonly principalPaid: MoneyDto;
  readonly closingPrincipal: MoneyDto;
  readonly escrow: MoneyDto;
  readonly totalCashOutflow: MoneyDto;
  readonly appliedExtraPrincipalEvents?: readonly Readonly<{
    allocationId: string;
    on: string;
    amount: MoneyDto;
  }>[];
}

export interface FixedRateMortgageProjection {
  readonly status: "paid-off" | "non-amortizing" | "horizon-exceeded";
  readonly rows: readonly MortgageProjectionRowDto[];
  readonly totalInterest: MoneyDto;
  readonly totalPrincipal: MoneyDto;
  readonly totalEscrow: MoneyDto;
  readonly totalCash: MoneyDto;
  readonly payoffOn: string | null;
  readonly model: Readonly<{
    kind: "fixed-rate-note-monthly";
    annualInterestRatePercent: string;
    monthlyNoteRate: Readonly<{ numerator: string; denominator: string }>;
    interestRounding: "half-up-minor";
    paymentDatePolicy: "original-anchor-day-clamp-month-end";
    escrow: "separate-cashflow";
    extraPrincipalPolicy?: "monthly-fixed" | "dated-events-on-next-contractual-payment";
    /** Off-cycle dates do not earn additional daily-interest savings in this monthly model. */
    extraPrincipalInterestConvention?: "monthly-balance-at-contractual-payment";
  }>;
  readonly unappliedExtraPrincipalEvents?: readonly MortgageExtraPrincipalEvent[];
}

export class InvalidMortgageProjectionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidMortgageProjectionInputError";
  }
}

/**
 * Projects a hypothetical fixed-note-rate monthly amortization. It uses the
 * stated note rate divided by twelve and does not claim a servicer's actual
 * payment schedule, APR, escrow analysis, or payoff quote.
 */
export function projectFixedRateMortgage(
  input: FixedRateMortgageInput,
): FixedRateMortgageProjection {
  const principal = parseMoney(input.principal, "Principal");
  const monthlyPrincipalAndInterest = positiveMoney(
    input.monthlyPrincipalAndInterest,
    "Monthly principal and interest",
  );
  const monthlyEscrow = parseMoney(input.monthlyEscrow, "Monthly escrow");
  const extraMonthlyPrincipal = parseMoney(input.extraMonthlyPrincipal, "Extra monthly principal");
  const events = parseExtraPrincipalEvents(input.extraPrincipalEvents ?? [], principal.currency);
  assertSameCurrency(principal, monthlyPrincipalAndInterest);
  assertSameCurrency(principal, monthlyEscrow);
  assertSameCurrency(principal, extraMonthlyPrincipal);
  if (!isCalendarDate(input.firstPaymentOn)) {
    throw new InvalidMortgageProjectionInputError(
      "First payment date must be a real YYYY-MM-DD date.",
    );
  }
  const projectionStartOn = input.projectionStartOn ?? input.firstPaymentOn;
  if (!isCalendarDate(projectionStartOn))
    throw new InvalidMortgageProjectionInputError("Projection start date is invalid.");
  if (projectionStartOn > input.firstPaymentOn)
    throw new InvalidMortgageProjectionInputError(
      "Projection start cannot follow the first contractual payment.",
    );
  if (events.some((event) => event.on < projectionStartOn))
    throw new InvalidMortgageProjectionInputError(
      "Dated extra principal cannot precede the first contractual payment.",
    );
  if (
    input.paymentAnchorDay !== undefined &&
    (!Number.isInteger(input.paymentAnchorDay) ||
      input.paymentAnchorDay < 1 ||
      input.paymentAnchorDay > 31 ||
      mortgagePaymentDate(input.firstPaymentOn, 0, input.paymentAnchorDay) !== input.firstPaymentOn)
  ) {
    throw new InvalidMortgageProjectionInputError(
      "Payment anchor must match the first payment's clamped calendar day.",
    );
  }
  if (
    !Number.isSafeInteger(input.maxPayments) ||
    input.maxPayments < 1 ||
    input.maxPayments > 1_200
  ) {
    throw new InvalidMortgageProjectionInputError(
      "maxPayments must be an integer from 1 through 1200.",
    );
  }
  const rate = annualNoteRate(input.annualInterestRatePercent);
  const model = Object.freeze({
    kind: "fixed-rate-note-monthly" as const,
    annualInterestRatePercent: rate.percent,
    monthlyNoteRate: Object.freeze({
      numerator: rate.numerator.toString(),
      denominator: rate.monthlyDenominator.toString(),
    }),
    interestRounding: "half-up-minor" as const,
    paymentDatePolicy: "original-anchor-day-clamp-month-end" as const,
    escrow: "separate-cashflow" as const,
    ...(events.length > 0
      ? {
          extraPrincipalPolicy: "dated-events-on-next-contractual-payment" as const,
          extraPrincipalInterestConvention: "monthly-balance-at-contractual-payment" as const,
        }
      : {}),
  });
  const zero = money(principal.currency, 0n);
  if (principal.minor === 0n) {
    return projection("paid-off", [], zero, zero, zero, zero, null, model, events);
  }

  const firstInterest = monthlyInterest(principal.minor, rate);
  if (
    monthlyPrincipalAndInterest.minor < firstInterest ||
    (monthlyPrincipalAndInterest.minor === firstInterest &&
      extraMonthlyPrincipal.minor === 0n &&
      events.filter((event) => event.on <= input.firstPaymentOn).length === 0)
  ) {
    // This model intentionally does not invent capitalization of unpaid interest.
    return projection("non-amortizing", [], zero, zero, zero, zero, null, model, events);
  }

  const rows: MortgageProjectionRowDto[] = [];
  let remainingPrincipal = principal.minor;
  let totalInterest = 0n;
  let totalPrincipal = 0n;
  let totalEscrow = 0n;
  let totalCash = 0n;
  let pendingEvents = events.map((event) => ({ event, remaining: BigInt(event.amount.minor) }));
  for (let paymentIndex = 0; paymentIndex < input.maxPayments; paymentIndex += 1) {
    const interest = monthlyInterest(remainingPrincipal, rate);
    const scheduledPI = minimum(monthlyPrincipalAndInterest.minor, remainingPrincipal + interest);
    const scheduledPrincipal = maximum(scheduledPI - interest, 0n);
    const monthlyExtra = minimum(
      extraMonthlyPrincipal.minor,
      remainingPrincipal - scheduledPrincipal,
    );
    let eventCapacity = remainingPrincipal - scheduledPrincipal - monthlyExtra;
    const appliedEvents: Array<{ allocationId: string; on: string; amount: MoneyDto }> = [];
    const nextPendingEvents: typeof pendingEvents = [];
    for (const pending of pendingEvents) {
      if (
        pending.event.on >
          mortgagePaymentDate(input.firstPaymentOn, paymentIndex, input.paymentAnchorDay) ||
        eventCapacity === 0n
      ) {
        nextPendingEvents.push(pending);
        continue;
      }
      const applied = minimum(pending.remaining, eventCapacity);
      eventCapacity -= applied;
      if (applied > 0n)
        appliedEvents.push({
          allocationId: pending.event.allocationId,
          on: pending.event.on,
          amount: dto(principal.currency, applied),
        });
      const remaining = pending.remaining - applied;
      if (remaining > 0n) nextPendingEvents.push({ event: pending.event, remaining });
    }
    pendingEvents = nextPendingEvents;
    const datedExtra = appliedEvents.reduce((sum, event) => sum + BigInt(event.amount.minor), 0n);
    const extraPrincipal = monthlyExtra + datedExtra;
    const principalPaid = scheduledPrincipal + extraPrincipal;
    const closingPrincipal = remainingPrincipal - principalPaid;
    const totalCashOutflow = scheduledPI + extraPrincipal + monthlyEscrow.minor;
    const paymentOn = mortgagePaymentDate(
      input.firstPaymentOn,
      paymentIndex,
      input.paymentAnchorDay,
    );
    rows.push(
      Object.freeze({
        paymentOn,
        openingPrincipal: dto(principal.currency, remainingPrincipal),
        interest: dto(principal.currency, interest),
        scheduledPI: dto(principal.currency, scheduledPI),
        extraPrincipal: dto(principal.currency, extraPrincipal),
        principalPaid: dto(principal.currency, principalPaid),
        closingPrincipal: dto(principal.currency, closingPrincipal),
        escrow: dto(monthlyEscrow.currency, monthlyEscrow.minor),
        totalCashOutflow: dto(principal.currency, totalCashOutflow),
        ...(appliedEvents.length > 0 ? { appliedExtraPrincipalEvents: appliedEvents } : {}),
      }),
    );
    totalInterest += interest;
    totalPrincipal += principalPaid;
    totalEscrow += monthlyEscrow.minor;
    totalCash += totalCashOutflow;
    if (closingPrincipal === 0n) {
      return projection(
        "paid-off",
        rows,
        money(principal.currency, totalInterest),
        money(principal.currency, totalPrincipal),
        money(principal.currency, totalEscrow),
        money(principal.currency, totalCash),
        paymentOn,
        model,
        pendingEvents.map((pending) => ({
          ...pending.event,
          amount: dto(principal.currency, pending.remaining),
        })),
      );
    }
    remainingPrincipal = closingPrincipal;
  }
  return projection(
    "horizon-exceeded",
    rows,
    money(principal.currency, totalInterest),
    money(principal.currency, totalPrincipal),
    money(principal.currency, totalEscrow),
    money(principal.currency, totalCash),
    null,
    model,
    pendingEvents.map((pending) => ({
      ...pending.event,
      amount: dto(principal.currency, pending.remaining),
    })),
  );
}

function projection(
  status: FixedRateMortgageProjection["status"],
  rows: readonly MortgageProjectionRowDto[],
  totalInterest: Money,
  totalPrincipal: Money,
  totalEscrow: Money,
  totalCash: Money,
  payoffOn: string | null,
  model: FixedRateMortgageProjection["model"],
  unappliedEvents: readonly MortgageExtraPrincipalEvent[] = [],
): FixedRateMortgageProjection {
  return Object.freeze({
    status,
    rows: Object.freeze([...rows]),
    totalInterest: dto(totalInterest.currency, totalInterest.minor),
    totalPrincipal: dto(totalPrincipal.currency, totalPrincipal.minor),
    totalEscrow: dto(totalEscrow.currency, totalEscrow.minor),
    totalCash: dto(totalCash.currency, totalCash.minor),
    payoffOn,
    model,
    ...(unappliedEvents.length > 0
      ? { unappliedExtraPrincipalEvents: Object.freeze([...unappliedEvents]) }
      : {}),
  });
}

function parseExtraPrincipalEvents(
  events: readonly MortgageExtraPrincipalEvent[],
  currency: string,
): readonly MortgageExtraPrincipalEvent[] {
  if (events.length > 4096)
    throw new InvalidMortgageProjectionInputError("Too many dated extra principal events.");
  const seen = new Set<string>();
  return events
    .map((event) => {
      if (event.allocationId.length === 0 || event.allocationId.length > 128)
        throw new InvalidMortgageProjectionInputError(
          "Dated extra principal allocation id is invalid.",
        );
      if (!isCalendarDate(event.on))
        throw new InvalidMortgageProjectionInputError("Dated extra principal date is invalid.");
      const amount = parseMoney(event.amount, "Dated extra principal");
      if (amount.currency !== currency)
        throw new InvalidMortgageProjectionInputError(
          "Dated extra principal currency does not match principal.",
        );
      const key = `${event.allocationId}\u0000${event.on}`;
      if (seen.has(key))
        throw new InvalidMortgageProjectionInputError(
          "Dated extra principal events must be unique by allocation and date.",
        );
      seen.add(key);
      return {
        allocationId: event.allocationId,
        on: event.on,
        amount: dto(currency, amount.minor),
      };
    })
    .sort(
      (left, right) =>
        left.on.localeCompare(right.on) || left.allocationId.localeCompare(right.allocationId),
    );
}

function annualNoteRate(value: string): Readonly<{
  percent: string;
  numerator: bigint;
  monthlyDenominator: bigint;
}> {
  if (typeof value !== "string")
    throw new InvalidMortgageProjectionInputError(
      "Annual interest rate must be a canonical decimal percent.",
    );
  const match = CANONICAL_PERCENT.exec(value);
  if (match === null || value.length > 10 || (match[1] !== undefined && match[1].endsWith("0"))) {
    throw new InvalidMortgageProjectionInputError(
      "Annual interest rate must be a canonical decimal percent with at most six fractional digits.",
    );
  }
  const [whole, fraction = ""] = value.split(".");
  if (Number(whole) > 100 || (whole === "100" && fraction.length > 0)) {
    throw new InvalidMortgageProjectionInputError(
      "Annual interest rate percent must be from 0 through 100.",
    );
  }
  return {
    percent: value,
    numerator: BigInt(`${whole}${fraction}`),
    monthlyDenominator: 100n * 12n * 10n ** BigInt(fraction.length),
  };
}

function monthlyInterest(
  principalMinor: bigint,
  rate: Readonly<{ numerator: bigint; monthlyDenominator: bigint }>,
): bigint {
  const numerator = principalMinor * rate.numerator;
  // Half-up is expressed entirely with integers to avoid floating financial math.
  return (numerator * 2n + rate.monthlyDenominator) / (rate.monthlyDenominator * 2n);
}

function parseMoney(value: MoneyDto, label: string): Money {
  if (value === null || typeof value !== "object")
    throw new InvalidMortgageProjectionInputError(`${label} is required.`);
  const currency = currencyCode(value.currency, `${label} currency`);
  const minor = nonnegativeInteger(value.minor, `${label} minor`);
  return { currency, minor: BigInt(minor) };
}

function positiveMoney(value: MoneyDto, label: string): Money {
  const parsed = parseMoney(value, label);
  if (parsed.minor === 0n)
    throw new InvalidMortgageProjectionInputError(`${label} must be positive.`);
  return parsed;
}

function currencyCode(value: string, label: string): string {
  if (typeof value !== "string" || !CURRENCY.test(value))
    throw new InvalidMortgageProjectionInputError(
      `${label} must be an uppercase ISO currency code.`,
    );
  return value;
}

function nonnegativeInteger(value: string, label: string): string {
  if (
    typeof value !== "string" ||
    value.length > MAX_INTEGER_DIGITS ||
    !CANONICAL_NONNEGATIVE_INTEGER.test(value)
  ) {
    throw new InvalidMortgageProjectionInputError(
      `${label} must be a canonical nonnegative integer of at most ${MAX_INTEGER_DIGITS} digits.`,
    );
  }
  return value;
}

export function mortgagePaymentDate(
  firstPaymentOn: string,
  monthOffset: number,
  originalAnchorDay?: number,
): string {
  const [yearText, monthText, dayText] = firstPaymentOn.split("-");
  const firstYear = Number(yearText);
  const firstMonth = Number(monthText);
  const anchorDay = originalAnchorDay ?? Number(dayText);
  const absoluteMonth = firstYear * 12 + (firstMonth - 1) + monthOffset;
  const year = Math.floor(absoluteMonth / 12);
  const month = (absoluteMonth % 12) + 1;
  if (year < 1 || year > 9_999) {
    throw new InvalidMortgageProjectionInputError(
      "Mortgage payment schedule exceeds the supported calendar range.",
    );
  }
  const day = Math.min(anchorDay, daysInMonth(year, month));
  return `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function minimum(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}

function maximum(left: bigint, right: bigint): bigint {
  return left > right ? left : right;
}

function dto(currency: string, minor: bigint): MoneyDto {
  return { currency, minor: minor.toString() };
}

function money(currency: string, minor: bigint): Money {
  return { currency, minor };
}
