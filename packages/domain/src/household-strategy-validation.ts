import {
  type AllocationAmount,
  type AllocationTarget,
  type HouseholdStrategy,
  type StrategyAllocation,
  type BudgetSchedule,
} from "./household-strategy.ts";
import {
  parseInvestmentCoveragePolicy,
  type InvestmentCoveragePolicy,
} from "./investment-coverage-policy.ts";

export type HouseholdStrategyInput = Readonly<{
  currency: string;
  allocations: readonly StrategyAllocation[];
  categories?: HouseholdStrategy["categories"];
  investmentCoverage?: InvestmentCoveragePolicy | null;
  expectedRevision: number;
  requestId: string;
}>;

export const parseHouseholdStrategyIdentifier = (value: unknown, label: string): string => {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
};
function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${label} must be an object.`);
  return value as Record<string, unknown>;
}
function exact(value: Record<string, unknown>, fields: readonly string[], label: string): void {
  const actual = Object.keys(value).sort(),
    expected = [...fields].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index]))
    throw new TypeError(`${label} contains unsupported fields.`);
}
function date(value: unknown, label: string): string {
  if (typeof value !== "string") throw new TypeError(`${label} is invalid.`);
  return value;
}
const isAllocationTargetKind = (value: unknown): value is AllocationTarget["kind"] =>
  ["obligation", "debt", "mortgage-principal", "reserve", "investment", "budget-category"].some(
    (kind) => kind === value,
  );
function parseTarget(value: unknown): AllocationTarget {
  const target = object(value, "Allocation target");
  exact(target, ["kind", "id"], "Allocation target");
  if (!isAllocationTargetKind(target.kind)) throw new TypeError("Allocation target is invalid.");
  return {
    kind: target.kind,
    id: parseHouseholdStrategyIdentifier(target.id, "Target id"),
  };
}
function parseMoney(value: unknown): { currency: string; minor: string } {
  const money = object(value, "Allocation amount");
  exact(money, ["currency", "minor"], "Allocation amount");
  if (typeof money.currency !== "string" || typeof money.minor !== "string")
    throw new TypeError("Allocation amount is invalid.");
  return { currency: money.currency, minor: money.minor };
}
function parseAmount(value: unknown): AllocationAmount {
  const amount = object(value, "Allocation funding");
  if (amount.kind === "fixed") {
    exact(amount, ["kind", "amount"], "Fixed allocation");
    return { kind: "fixed", amount: parseMoney(amount.amount) };
  }
  exact(amount, ["kind", "basis", "incomeSourceId", "basisPoints"], "Percentage allocation");
  if (
    amount.kind !== "percentage" ||
    (amount.basis !== "gross-pay" && amount.basis !== "confirmed-net-pay") ||
    !Number.isSafeInteger(amount.basisPoints)
  )
    throw new TypeError("Percentage allocation is invalid.");
  return {
    kind: "percentage",
    basis: amount.basis,
    incomeSourceId: parseHouseholdStrategyIdentifier(amount.incomeSourceId, "Income source id"),
    basisPoints: Number(amount.basisPoints),
  };
}
function parseDay(value: unknown): { policy: "exact-day"; day: number } | { policy: "last-day" } {
  const day = object(value, "Schedule day");
  if (day.policy === "last-day") {
    exact(day, ["policy"], "Schedule day");
    return { policy: "last-day" };
  }
  exact(day, ["policy", "day"], "Schedule day");
  if (day.policy !== "exact-day" || !Number.isSafeInteger(day.day))
    throw new TypeError("Schedule day is invalid.");
  return { policy: "exact-day", day: Number(day.day) };
}
function parseSchedule(value: unknown): BudgetSchedule {
  const schedule = object(value, "Allocation schedule");
  if (schedule.kind === "per-paycheck") {
    exact(schedule, ["kind", "incomeSourceId"], "Allocation schedule");
    return {
      kind: "per-paycheck",
      incomeSourceId: parseHouseholdStrategyIdentifier(
        schedule.incomeSourceId,
        "Schedule income source id",
      ),
    };
  }
  if (schedule.kind === "weekly" || schedule.kind === "fortnightly") {
    exact(schedule, ["kind", "anchorOn"], "Allocation schedule");
    return { kind: schedule.kind, anchorOn: date(schedule.anchorOn, "Schedule anchor") };
  }
  if (schedule.kind === "monthly") {
    exact(schedule, ["kind", "day"], "Allocation schedule");
    return { kind: "monthly", day: parseDay(schedule.day) };
  }
  if (schedule.kind === "semimonthly") {
    exact(schedule, ["kind", "firstDay", "secondDay"], "Allocation schedule");
    return {
      kind: "semimonthly",
      firstDay: parseDay(schedule.firstDay),
      secondDay: parseDay(schedule.secondDay),
    };
  }
  exact(schedule, ["kind", "expectedOn"], "Allocation schedule");
  if (schedule.kind !== "irregular" || !Array.isArray(schedule.expectedOn))
    throw new TypeError("Allocation schedule is invalid.");
  return {
    kind: "irregular",
    expectedOn: schedule.expectedOn.map((item) => date(item, "Expected date")),
  };
}
function parseAllocation(value: unknown): StrategyAllocation {
  const allocation = object(value, "Strategy allocation");
  exact(
    allocation,
    ["id", "label", "target", "funding", "amount", "schedule", "startsOn", "endsOn"],
    "Strategy allocation",
  );
  if (
    typeof allocation.label !== "string" ||
    (allocation.funding !== "available-cash" && allocation.funding !== "payroll-withheld")
  )
    throw new TypeError("Strategy allocation is invalid.");
  return {
    id: parseHouseholdStrategyIdentifier(allocation.id, "Allocation id"),
    label: allocation.label,
    target: parseTarget(allocation.target),
    funding: allocation.funding,
    amount: parseAmount(allocation.amount),
    schedule: parseSchedule(allocation.schedule),
    startsOn: date(allocation.startsOn, "Allocation start"),
    endsOn: allocation.endsOn === null ? null : date(allocation.endsOn, "Allocation end"),
  };
}
function parseCategories(value: unknown): NonNullable<HouseholdStrategy["categories"]> {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 256)
    throw new TypeError("Invalid budget categories.");
  return value.map((item) => {
    const category = object(item, "Budget category");
    exact(category, ["id", "label"], "Budget category");
    if (typeof category.label !== "string") throw new TypeError("Invalid category label.");
    return {
      id: parseHouseholdStrategyIdentifier(category.id, "Category id"),
      label: category.label,
    };
  });
}

export function parseHouseholdStrategyInput(value: unknown): HouseholdStrategyInput {
  const input = object(value, "Household strategy input");
  exact(
    input,
    [
      "currency",
      "allocations",
      "expectedRevision",
      "requestId",
      ...(Object.hasOwn(input, "categories") ? ["categories"] : []),
      ...(Object.hasOwn(input, "investmentCoverage") ? ["investmentCoverage"] : []),
    ],
    "Household strategy input",
  );
  if (
    typeof input.currency !== "string" ||
    !/^[A-Z]{3}$/.test(input.currency) ||
    !Number.isSafeInteger(input.expectedRevision) ||
    Number(input.expectedRevision) < 0 ||
    !Array.isArray(input.allocations) ||
    input.allocations.length > 256
  )
    throw new TypeError("Household strategy input is invalid.");
  const parsed: {
    currency: string;
    allocations: readonly StrategyAllocation[];
    categories?: HouseholdStrategy["categories"];
    investmentCoverage?: InvestmentCoveragePolicy | null;
    expectedRevision: number;
    requestId: string;
  } = {
    currency: input.currency,
    allocations: input.allocations.map(parseAllocation),
    expectedRevision: Number(input.expectedRevision),
    requestId: parseHouseholdStrategyIdentifier(input.requestId, "Request id"),
  };
  if (Object.hasOwn(input, "categories")) parsed.categories = parseCategories(input.categories);
  if (Object.hasOwn(input, "investmentCoverage"))
    parsed.investmentCoverage =
      input.investmentCoverage === null
        ? null
        : parseInvestmentCoveragePolicy(input.investmentCoverage);
  return parsed;
}
