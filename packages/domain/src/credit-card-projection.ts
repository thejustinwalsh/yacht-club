import {
  assertSameCurrency,
  moneyFromDto,
  moneyToDto,
  type Money,
  type MoneyDto,
} from "./money.ts";
import {
  isCalendarDate,
  nextScheduledDateAfter,
  type CalendarDate,
  type PaymentSchedule,
} from "./schedules.ts";

const CANONICAL_PERCENT = /^(?:0|[1-9]\d*)(?:\.(\d{1,6}))?$/;

/**
 * Terms for a bounded, fixed-payment credit-card forecast. The terms are
 * supplied by an authorized account layer; this pure helper does not look up
 * accounts, minimums, fees, or transactions.
 */
export interface CreditCardPayoffInput {
  readonly balance: MoneyDto;
  /** Forecast anchor. The first modeled payment is the next monthly date after this date. */
  readonly asOfOn: string;
  /** Annual percentage rate as a canonical decimal percent, not a floating-point number. */
  readonly annualAprPercent: string;
  readonly scheduledMonthlyPayment: MoneyDto;
  readonly maxPayments: number;
}

export interface CreditCardPayoffRowDto {
  readonly paymentOn: string;
  readonly openingBalance: MoneyDto;
  readonly interest: MoneyDto;
  readonly scheduledPayment: MoneyDto;
  readonly principalPaid: MoneyDto;
  readonly closingBalance: MoneyDto;
  readonly totalCashOutflow: MoneyDto;
}

export interface CreditCardPayoffProjection {
  readonly status: "paid-off" | "non-amortizing" | "horizon-exceeded";
  readonly rows: readonly CreditCardPayoffRowDto[];
  readonly totalInterest: MoneyDto;
  readonly totalPrincipal: MoneyDto;
  readonly totalCash: MoneyDto;
  readonly payoffOn: string | null;
  readonly model: Readonly<{
    kind: "credit-card-fixed-payment-monthly";
    annualAprPercent: string;
    monthlyApr: Readonly<{ numerator: string; denominator: string }>;
    interestRounding: "half-up-minor";
    paymentDatePolicy: "next-monthly-date-after-as-of-anchor-day-clamp-month-end";
    newCharges: "none";
  }>;
}

export class InvalidCreditCardProjectionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidCreditCardProjectionInputError";
  }
}

/**
 * Projects monthly interest and a fixed scheduled payment with no new
 * charges. Interest is APR divided by twelve and rounded half-up to the
 * currency minor unit each month. The final payment is capped at the amount
 * needed to close the balance.
 */
export function projectCreditCardPayoff(input: CreditCardPayoffInput): CreditCardPayoffProjection {
  const balance = nonnegativeMoney(input.balance, "Balance");
  const scheduledMonthlyPayment = positiveMoney(
    input.scheduledMonthlyPayment,
    "Scheduled monthly payment",
  );
  assertSameCurrency(balance, scheduledMonthlyPayment);
  if (!isCalendarDate(input.asOfOn)) {
    throw new InvalidCreditCardProjectionInputError("As-of date must be a real YYYY-MM-DD date.");
  }
  if (
    !Number.isSafeInteger(input.maxPayments) ||
    input.maxPayments < 1 ||
    input.maxPayments > 1_200
  ) {
    throw new InvalidCreditCardProjectionInputError(
      "maxPayments must be an integer from 1 through 1200.",
    );
  }
  const rate = annualAprRate(input.annualAprPercent);
  const schedule = monthlySchedule(input.asOfOn);
  const model = Object.freeze({
    kind: "credit-card-fixed-payment-monthly" as const,
    annualAprPercent: rate.percent,
    monthlyApr: Object.freeze({
      numerator: rate.numerator.toString(),
      denominator: rate.monthlyDenominator.toString(),
    }),
    interestRounding: "half-up-minor" as const,
    paymentDatePolicy: "next-monthly-date-after-as-of-anchor-day-clamp-month-end" as const,
    newCharges: "none" as const,
  });
  const zero = money(balance.currency, 0n);
  if (balance.minor === 0n) {
    return projection("paid-off", [], zero, zero, zero, null, model);
  }

  const firstInterest = monthlyInterest(balance.minor, rate);
  if (scheduledMonthlyPayment.minor <= firstInterest) {
    return projection("non-amortizing", [], zero, zero, zero, null, model);
  }

  const rows: CreditCardPayoffRowDto[] = [];
  let remainingBalance = balance.minor;
  let totalInterest = 0n;
  let totalPrincipal = 0n;
  let totalCash = 0n;
  let paymentOn = input.asOfOn as CalendarDate;

  for (let paymentIndex = 0; paymentIndex < input.maxPayments; paymentIndex += 1) {
    const nextPaymentOn = nextScheduledDateAfter(schedule, paymentOn);
    if (nextPaymentOn === null) break;
    paymentOn = nextPaymentOn;
    const interest = monthlyInterest(remainingBalance, rate);
    const scheduledPayment = minimum(scheduledMonthlyPayment.minor, remainingBalance + interest);
    const principalPaid = scheduledPayment - interest;
    const closingBalance = remainingBalance - principalPaid;
    rows.push(
      Object.freeze({
        paymentOn,
        openingBalance: moneyToDto(money(balance.currency, remainingBalance)),
        interest: moneyToDto(money(balance.currency, interest)),
        scheduledPayment: moneyToDto(money(balance.currency, scheduledPayment)),
        principalPaid: moneyToDto(money(balance.currency, principalPaid)),
        closingBalance: moneyToDto(money(balance.currency, closingBalance)),
        totalCashOutflow: moneyToDto(money(balance.currency, scheduledPayment)),
      }),
    );
    totalInterest += interest;
    totalPrincipal += principalPaid;
    totalCash += scheduledPayment;
    if (closingBalance === 0n) {
      return projection(
        "paid-off",
        rows,
        money(balance.currency, totalInterest),
        money(balance.currency, totalPrincipal),
        money(balance.currency, totalCash),
        paymentOn,
        model,
      );
    }
    remainingBalance = closingBalance;
  }

  return projection(
    "horizon-exceeded",
    rows,
    money(balance.currency, totalInterest),
    money(balance.currency, totalPrincipal),
    money(balance.currency, totalCash),
    null,
    model,
  );
}

function projection(
  status: CreditCardPayoffProjection["status"],
  rows: readonly CreditCardPayoffRowDto[],
  totalInterest: Money,
  totalPrincipal: Money,
  totalCash: Money,
  payoffOn: string | null,
  model: CreditCardPayoffProjection["model"],
): CreditCardPayoffProjection {
  return Object.freeze({
    status,
    rows: Object.freeze([...rows]),
    totalInterest: moneyToDto(totalInterest),
    totalPrincipal: moneyToDto(totalPrincipal),
    totalCash: moneyToDto(totalCash),
    payoffOn,
    model,
  });
}

function annualAprRate(
  value: string,
): Readonly<{ percent: string; numerator: bigint; monthlyDenominator: bigint }> {
  if (typeof value !== "string")
    throw new InvalidCreditCardProjectionInputError(
      "Annual APR must be a canonical decimal percent.",
    );
  const match = CANONICAL_PERCENT.exec(value);
  if (match === null || value.length > 10 || (match[1] !== undefined && match[1].endsWith("0"))) {
    throw new InvalidCreditCardProjectionInputError(
      "Annual APR must be a canonical decimal percent with at most six fractional digits.",
    );
  }
  const [whole, fraction = ""] = value.split(".");
  if (Number(whole) > 100 || (whole === "100" && fraction.length > 0)) {
    throw new InvalidCreditCardProjectionInputError("Annual APR must be from 0 through 100.");
  }
  return {
    percent: value,
    numerator: BigInt(`${whole}${fraction}`),
    monthlyDenominator: 100n * 12n * 10n ** BigInt(fraction.length),
  };
}

function monthlyInterest(
  balanceMinor: bigint,
  rate: Readonly<{ numerator: bigint; monthlyDenominator: bigint }>,
): bigint {
  const numerator = balanceMinor * rate.numerator;
  return (numerator * 2n + rate.monthlyDenominator) / (rate.monthlyDenominator * 2n);
}

function monthlySchedule(asOfOn: string): PaymentSchedule {
  const day = Number(asOfOn.slice(8, 10));
  return {
    kind: "monthly",
    day: day <= 28 ? { policy: "exact-day", day } : { policy: "last-day" },
  };
}

function nonnegativeMoney(dto: MoneyDto, label: string): Money {
  const value = moneyFromDto(dto);
  if (value.minor < 0n)
    throw new InvalidCreditCardProjectionInputError(`${label} cannot be negative.`);
  return value;
}

function positiveMoney(dto: MoneyDto, label: string): Money {
  const value = nonnegativeMoney(dto, label);
  if (value.minor === 0n)
    throw new InvalidCreditCardProjectionInputError(`${label} must be greater than zero.`);
  return value;
}

function money(currency: string, minor: bigint): Money {
  return { currency, minor };
}

function minimum(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}
