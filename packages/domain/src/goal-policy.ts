import {
  calculateSaleGoalCoverage,
  type SaleGoalCoverageDto,
  type SaleGoalCoverageInput,
} from "./sale-goal-coverage.ts";
import { assertSameCurrency, moneyFromDto, type MoneyDto } from "./money.ts";
import { assertCalendarDate, type CalendarDate } from "./schedules.ts";

export type GoalPolicyDto = Readonly<{
  id: string;
  label: string;
  target: MoneyDto;
  targetOn: CalendarDate | null;
  priority: number;
  source: string;
}>;

export type ReservePolicyDto = Readonly<{
  id: string;
  label: string;
  minimum: MoneyDto;
  target: MoneyDto | null;
  targetBasis?: Readonly<{
    kind: "essential-expenses";
    months: number;
    monthlySpending: MoneyDto | null;
    source: string;
  }>;
  balanceEvidence?: Readonly<{ amount: MoneyDto; asOfOn: CalendarDate; source: string }>;
  source: string;
}>;

export type GoalCoverageInputsDto = Readonly<{
  goalId: string;
  alreadyAllocatedToGoal: MoneyDto | null;
  protectedReserveShortfall: MoneyDto | null;
  allocationSource: string;
  reserveSource: string;
}>;

export type GoalPolicySnapshotDto = Readonly<{
  householdId: string;
  revision: number;
  asOfOn: CalendarDate;
  goals: readonly GoalPolicyDto[];
  reserves: readonly ReservePolicyDto[];
  coverageInputs: readonly GoalCoverageInputsDto[];
}>;

export type GoalCoverageResult =
  | Readonly<{ status: "unknown"; missing: readonly ("goal-allocation" | "reserve-shortfall")[] }>
  | Readonly<{ status: "ready"; coverage: SaleGoalCoverageDto }>;

export class InvalidGoalPolicyError extends Error {
  override name = "InvalidGoalPolicyError";
}

/** Validates one immutable household goal snapshot without supplying defaults. */
export function validateGoalPolicySnapshot(input: GoalPolicySnapshotDto): GoalPolicySnapshotDto {
  id(input.householdId, "Household");
  if (!Number.isSafeInteger(input.revision) || input.revision < 1)
    throw new InvalidGoalPolicyError("Revision must be positive.");
  date(input.asOfOn, "Snapshot date");
  if (
    !Array.isArray(input.goals) ||
    !Array.isArray(input.reserves) ||
    !Array.isArray(input.coverageInputs)
  ) {
    throw new InvalidGoalPolicyError("Goals, reserves, and coverage inputs must be arrays.");
  }
  const currencies = new Set<string>();
  const goalIds = new Set<string>();
  for (const goal of input.goals) {
    if (!goal || typeof goal !== "object" || Array.isArray(goal))
      throw new InvalidGoalPolicyError("Goal must be an object.");
    if (goalIds.has(goal.id)) throw new InvalidGoalPolicyError("Goal identifiers must be unique.");
    goalIds.add(id(goal.id, "Goal"));
    text(goal.label, "Goal label");
    money(goal.target, "Goal target", currencies);
    if (goal.targetOn !== null) date(goal.targetOn, "Goal target date");
    if (!Number.isSafeInteger(goal.priority) || goal.priority < 1)
      throw new InvalidGoalPolicyError("Goal priority must be a positive safe integer.");
    text(goal.source, "Goal source");
  }
  const reserveIds = new Set<string>();
  for (const reserve of input.reserves) {
    if (!reserve || typeof reserve !== "object" || Array.isArray(reserve))
      throw new InvalidGoalPolicyError("Reserve must be an object.");
    if (reserveIds.has(reserve.id))
      throw new InvalidGoalPolicyError("Reserve identifiers must be unique.");
    reserveIds.add(id(reserve.id, "Reserve"));
    text(reserve.label, "Reserve label");
    money(reserve.minimum, "Reserve minimum", currencies);
    if (reserve.target !== null) {
      const target = money(reserve.target, "Reserve target", currencies);
      if (target.minor < moneyFromDto(reserve.minimum).minor)
        throw new InvalidGoalPolicyError("Reserve target cannot be below its minimum.");
    }
    if (reserve.targetBasis !== undefined) {
      const basis = reserve.targetBasis;
      if (
        !basis ||
        basis.kind !== "essential-expenses" ||
        !Number.isSafeInteger(basis.months) ||
        basis.months < 1 ||
        basis.months > 120
      )
        throw new InvalidGoalPolicyError("Reserve target basis is invalid.");
      text(basis.source, "Reserve target basis source");
      if (basis.monthlySpending === null) {
        if (reserve.target !== null)
          throw new InvalidGoalPolicyError("Unknown reserve spending requires an unknown target.");
      } else {
        const spending = money(basis.monthlySpending, "Essential monthly spending", currencies);
        const exactTarget = spending.minor * BigInt(basis.months);
        if (
          reserve.target === null ||
          money(reserve.target, "Reserve target", currencies).minor !== exactTarget
        )
          throw new InvalidGoalPolicyError(
            "Reserve target must equal its essential-expense basis.",
          );
      }
    }
    if (reserve.balanceEvidence !== undefined) {
      const evidence = reserve.balanceEvidence;
      if (!evidence || typeof evidence !== "object")
        throw new InvalidGoalPolicyError("Reserve balance evidence is invalid.");
      money(evidence.amount, "Reported reserve balance", currencies);
      if (compareDates(date(evidence.asOfOn, "Reserve balance date"), input.asOfOn) > 0)
        throw new InvalidGoalPolicyError("Reserve balance date cannot be after the snapshot date.");
      text(evidence.source, "Reserve balance source");
    }
    text(reserve.source, "Reserve source");
  }
  const coverageIds = new Set<string>();
  for (const coverage of input.coverageInputs) {
    if (!coverage || typeof coverage !== "object" || Array.isArray(coverage))
      throw new InvalidGoalPolicyError("Coverage input must be an object.");
    if (coverageIds.has(coverage.goalId))
      throw new InvalidGoalPolicyError("Coverage goal identifiers must be unique.");
    coverageIds.add(id(coverage.goalId, "Coverage goal"));
    if (!goalIds.has(coverage.goalId))
      throw new InvalidGoalPolicyError("Coverage must reference a configured goal.");
    if (coverage.alreadyAllocatedToGoal !== null)
      money(coverage.alreadyAllocatedToGoal, "Existing goal allocation", currencies);
    if (coverage.protectedReserveShortfall !== null)
      money(coverage.protectedReserveShortfall, "Reserve shortfall", currencies);
    text(coverage.allocationSource, "Goal allocation source");
    text(coverage.reserveSource, "Reserve shortfall source");
  }
  return input;
}

function compareDates(left: CalendarDate, right: CalendarDate): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Delegates exact proposal arithmetic to calculateSaleGoalCoverage. */
export function calculateGoalCoverage(
  snapshot: GoalPolicySnapshotDto,
  goalId: string,
  proposedNetProceeds: MoneyDto | null,
): GoalCoverageResult {
  validateGoalPolicySnapshot(snapshot);
  const goal = snapshot.goals.find((entry) => entry.id === goalId);
  if (!goal) throw new InvalidGoalPolicyError("Goal was not found in the snapshot.");
  const inputs = snapshot.coverageInputs.find((entry) => entry.goalId === goalId);
  if (!inputs) return { status: "unknown", missing: ["goal-allocation", "reserve-shortfall"] };
  const missing: ("goal-allocation" | "reserve-shortfall")[] = [];
  if (inputs.alreadyAllocatedToGoal === null) missing.push("goal-allocation");
  if (inputs.protectedReserveShortfall === null) missing.push("reserve-shortfall");
  if (missing.length > 0) return { status: "unknown", missing };
  const alreadyAllocatedToGoal = inputs.alreadyAllocatedToGoal!;
  const protectedReserveShortfall = inputs.protectedReserveShortfall!;
  const input: SaleGoalCoverageInput = {
    goalTarget: goal.target,
    alreadyAllocatedToGoal,
    protectedReserveShortfall,
    proposedNetProceeds,
  };
  return { status: "ready", coverage: calculateSaleGoalCoverage(input) };
}

function id(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 128 ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new InvalidGoalPolicyError(`${label} identifier is invalid.`);
  return value;
}
function text(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 512 ||
    value.trim() !== value
  )
    throw new InvalidGoalPolicyError(`${label} is invalid.`);
  return value;
}
function date(value: unknown, label: string): CalendarDate {
  try {
    assertCalendarDate(value as CalendarDate);
  } catch {
    throw new InvalidGoalPolicyError(`${label} is invalid.`);
  }
  return value as CalendarDate;
}
function money(
  value: MoneyDto | null,
  label: string,
  currencies: Set<string>,
): ReturnType<typeof moneyFromDto> {
  if (
    !value ||
    typeof value.currency !== "string" ||
    !/^[A-Z]{3}$/.test(value.currency) ||
    typeof value.minor !== "string"
  )
    throw new InvalidGoalPolicyError(`${label} is invalid.`);
  try {
    const parsed = moneyFromDto(value);
    if (parsed.minor < 0n) throw new Error("negative");
    if (currencies.size > 0)
      assertSameCurrency(parsed, { currency: [...currencies][0]!, minor: 0n });
  } catch {
    throw new InvalidGoalPolicyError(
      `${label} must be non-negative canonical money in one currency.`,
    );
  }
  currencies.add(value.currency);
  return moneyFromDto(value);
}
