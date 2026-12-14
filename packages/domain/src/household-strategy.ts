import { moneyFromDto, type MoneyDto } from "./money.ts";
import {
  assertCalendarDate,
  scheduledDatesBetween,
  type CalendarDate,
  type PaymentSchedule,
} from "./schedules.ts";
import { validateInvestmentCoveragePolicy, type InvestmentCoveragePolicy } from "./investment-coverage-policy.ts";

export type PerPaycheckSchedule = Readonly<{ kind: "per-paycheck"; incomeSourceId: string }>;
export type BudgetSchedule = PaymentSchedule | PerPaycheckSchedule;

/** Targets identify existing household records, never labels or provider identifiers. */
export type AllocationTarget = Readonly<{
  kind: "obligation" | "debt" | "mortgage-principal" | "reserve" | "investment" | "budget-category";
  id: string;
}>;
export type AllocationAmount =
  | Readonly<{ kind: "fixed"; amount: MoneyDto }>
  | Readonly<{
      kind: "percentage";
      basis: "gross-pay" | "confirmed-net-pay";
      incomeSourceId: string;
      basisPoints: number;
    }>;
export type StrategyAllocation = Readonly<{
  id: string;
  label: string;
  target: AllocationTarget;
  funding: "available-cash" | "payroll-withheld";
  amount: AllocationAmount;
  schedule: BudgetSchedule;
  startsOn: CalendarDate;
  endsOn: CalendarDate | null;
}>;
export type HouseholdStrategyCatalog = Readonly<{
  currency: string;
  targets: readonly Readonly<AllocationTarget & { label: string; currency: string }>[];
  incomeSources: readonly Readonly<{ id: string; label: string }>[];
}>;
export type BudgetCategory = Readonly<{ id: string; label: string }>;
export type HouseholdStrategy = Readonly<{
  householdId: string;
  revision: number;
  currency: string;
  allocations: readonly StrategyAllocation[];
  categories?: readonly BudgetCategory[];
  investmentCoverage?: InvestmentCoveragePolicy | null;
}>;
export type AllocationBase = Readonly<{
  incomeSourceId: string;
  on: CalendarDate;
  basis: "gross-pay" | "confirmed-net-pay";
  amount: MoneyDto;
}>;
export type IncomeSchedule = Readonly<{
  incomeSourceId: string;
  schedule: PaymentSchedule;
}>;
export class InvalidHouseholdStrategyError extends TypeError {}
const fail = (message: string): never => {
  throw new InvalidHouseholdStrategyError(message);
};
function id(value: string) {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
    fail("Invalid strategy identifier.");
}
function amount(value: MoneyDto, currency: string): bigint {
  const result = moneyFromDto(value);
  if (result.currency !== currency || result.minor < 0n)
    fail("Allocation amounts must be nonnegative and use the household currency.");
  return result.minor;
}

/** Referential checks belong to the authorized service, using its household-scoped records. */
export function validateHouseholdStrategy(
  strategy: HouseholdStrategy,
  references?: Readonly<{
    targetExists(target: AllocationTarget): boolean;
    incomeSourceExists(id: string): boolean;
  }>,
): HouseholdStrategy {
  id(strategy.householdId);
  if (!Number.isSafeInteger(strategy.revision) || strategy.revision < 1)
    fail("Invalid strategy revision.");
  if (!/^[A-Z]{3}$/.test(strategy.currency)) fail("Invalid household currency.");
  if (strategy.investmentCoverage != null)
    validateInvestmentCoveragePolicy(strategy.investmentCoverage, strategy.currency);
  if (!Array.isArray(strategy.allocations) || strategy.allocations.length > 256)
    fail("Too many allocations.");
  const categoryIds = new Set<string>();
  if (
    strategy.categories !== undefined &&
    (!Array.isArray(strategy.categories) || strategy.categories.length > 256)
  )
    fail("Invalid budget categories.");
  for (const category of strategy.categories ?? []) {
    id(category.id);
    if (
      categoryIds.has(category.id) ||
      typeof category.label !== "string" ||
      !category.label.trim() ||
      category.label.length > 160
    )
      fail("Invalid budget category.");
    categoryIds.add(category.id);
  }
  const ids = new Set<string>();
  const targets = new Set<string>();
  for (const rule of strategy.allocations) {
    id(rule.id);
    id(rule.target.id);
    if (ids.has(rule.id)) fail("Duplicate allocation identifier.");
    ids.add(rule.id);
    if (typeof rule.label !== "string" || !rule.label.trim() || rule.label.length > 160)
      fail("Invalid allocation label.");
    if (
      ![
        "obligation",
        "debt",
        "mortgage-principal",
        "reserve",
        "investment",
        "budget-category",
      ].includes(rule.target.kind)
    )
      fail("Invalid allocation target.");
    // One active rule per destination keeps a committed amount from being reserved twice.
    // A later change is a new strategy revision, rather than an overlapping rule.
    const target = `${rule.target.kind}:${rule.target.id}`;
    if (targets.has(target)) fail("Duplicate allocation destination.");
    targets.add(target);
    if (rule.target.kind === "budget-category" && !categoryIds.has(rule.target.id))
      fail("Budget category is not defined in this strategy.");
    if (
      references &&
      rule.target.kind !== "budget-category" &&
      !references.targetExists(rule.target)
    )
      fail("Allocation destination is not in this household.");
    if (rule.funding !== "available-cash" && rule.funding !== "payroll-withheld")
      fail("Invalid funding treatment.");
    if (
      rule.funding === "payroll-withheld" &&
      rule.target.kind !== "investment" &&
      rule.target.kind !== "reserve"
    )
      fail("This destination cannot be funded through payroll withholding.");
    assertCalendarDate(rule.startsOn);
    if (rule.endsOn !== null) {
      assertCalendarDate(rule.endsOn);
      if (rule.endsOn < rule.startsOn) fail("Allocation ends before it starts.");
    }
    if (rule.schedule.kind === "per-paycheck") {
      id(rule.schedule.incomeSourceId);
      if (references && !references.incomeSourceExists(rule.schedule.incomeSourceId))
        fail("Per-paycheck schedule income source is not in this household.");
    } else {
      scheduledDatesBetween(rule.schedule, rule.startsOn, rule.startsOn);
    }
    if (rule.amount.kind === "fixed") amount(rule.amount.amount, strategy.currency);
    else if (rule.amount.kind === "percentage") {
      id(rule.amount.incomeSourceId);
      if (references && !references.incomeSourceExists(rule.amount.incomeSourceId))
        fail("Income source is not in this household.");
      if (!["gross-pay", "confirmed-net-pay"].includes(rule.amount.basis))
        fail("Invalid percentage basis.");
      if (rule.funding === "payroll-withheld" && rule.amount.basis !== "gross-pay")
        fail("Payroll withholding requires a gross basis.");
      if (
        !Number.isSafeInteger(rule.amount.basisPoints) ||
        rule.amount.basisPoints < 0 ||
        rule.amount.basisPoints > 10000
      )
        fail("Invalid percentage rate.");
    } else fail("Invalid allocation amount.");
  }
  return strategy;
}

/** Pure plan projection. Dates are explicit; expected income is never added to cash. */
export function resolveStrategyPeriod(
  strategy: HouseholdStrategy,
  period: Readonly<{
    startsOn: CalendarDate;
    endsOn: CalendarDate;
  }>,
  bases: readonly AllocationBase[],
  incomeSchedules: readonly IncomeSchedule[] = [],
) {
  validateHouseholdStrategy(strategy);
  assertCalendarDate(period.startsOn);
  assertCalendarDate(period.endsOn);
  if (period.endsOn < period.startsOn) fail("Period ends before it starts.");
  if (bases.length > 4096) fail("Too many income observations.");
  const byBase = new Map<string, bigint>();
  for (const base of bases) {
    id(base.incomeSourceId);
    assertCalendarDate(base.on);
    if (base.basis !== "gross-pay" && base.basis !== "confirmed-net-pay")
      fail("Invalid income basis.");
    const key = `${base.incomeSourceId}:${base.on}:${base.basis}`;
    if (byBase.has(key)) fail("Duplicate income observation.");
    byBase.set(key, amount(base.amount, strategy.currency));
  }
  const money = (minor: bigint): MoneyDto => ({
    currency: strategy.currency,
    minor: String(minor),
  });
  let unresolvedSchedule = false;
  const entries = strategy.allocations.flatMap((rule) => {
    const start = rule.startsOn > period.startsOn ? rule.startsOn : period.startsOn;
    const end = rule.endsOn && rule.endsOn < period.endsOn ? rule.endsOn : period.endsOn;
    if (end < start) return [];
    const dates =
      rule.schedule.kind === "per-paycheck"
        ? (() => {
            const sourceId = rule.schedule.incomeSourceId;
            const configured = incomeSchedules.find((source) => source.incomeSourceId === sourceId);
            if (incomeSchedules.length > 0 && !configured) {
              unresolvedSchedule = true;
              return [] as readonly string[];
            }
            if (configured) return scheduledDatesBetween(configured.schedule, start, end);
            const confirmedDates = Array.from(
              new Set(
                bases
                  .filter(
                    (base) =>
                      base.incomeSourceId === sourceId && base.on >= start && base.on <= end,
                  )
                  .map((base) => base.on),
              ),
            );
            if (confirmedDates.length === 0) unresolvedSchedule = true;
            return confirmedDates;
          })()
        : scheduledDatesBetween(rule.schedule, start, end);
    return dates.map((on) => {
      const value = rule.amount;
      const base =
        value.kind === "percentage"
          ? byBase.get(`${value.incomeSourceId}:${on}:${value.basis}`)
          : undefined;
      // Half-up at the currency minor unit, once per scheduled occurrence.
      const resolved =
        value.kind === "fixed"
          ? amount(value.amount, strategy.currency)
          : value.basisPoints === 0
            ? 0n
            : base === undefined
              ? null
              : (base * BigInt(value.basisPoints) + 5000n) / 10000n;
      return {
        allocationId: rule.id,
        target: rule.target,
        on,
        funding: rule.funding,
        amount: resolved === null ? null : money(resolved),
      };
    });
  });
  const total = (funding: StrategyAllocation["funding"]) => {
    if (unresolvedSchedule) return null;
    const matching = entries.filter((entry) => entry.funding === funding);
    return matching.some((entry) => entry.amount === null)
      ? null
      : money(matching.reduce((sum, entry) => sum + BigInt(entry.amount!.minor), 0n));
  };
  return {
    strategyRevision: strategy.revision,
    entries,
    cashCommitments: total("available-cash"),
    payrollWithheld: total("payroll-withheld"),
    unresolvedSchedule,
  };
}
