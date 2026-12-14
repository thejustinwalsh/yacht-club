import type { GoalPolicyDto, GoalPolicySnapshotDto } from "../domain/src/goal-policy.ts";
import { validateGoalPolicySnapshot } from "../domain/src/goal-policy.ts";
import type { GoalContributionInput, PurchasePlanningInput } from "../domain/src/patch-planning.ts";
import { validateHouseholdStrategy } from "../domain/src/household-strategy.ts";
import type { SetupDraftDto, SetupObligationDto, SetupValue } from "../domain/src/setup.ts";
import { isSupportedHouseholdTimeZone } from "../domain/src/setup.ts";
import { parseSetupDraft } from "../domain/src/setup-validation.ts";
import { moneyFromDto, moneyToDto, type MoneyDto } from "../domain/src/money.ts";
import { nextScheduledDateAfter } from "../domain/src/schedules.ts";
import type { HouseholdRole, VerifiedAccessIdentity } from "../security/access.ts";
import type { openStorage } from "../storage/index.ts";
import type {
  HouseholdPlanSnapshot,
  CurrentPaycheckAllocation,
  StoredPaycheckReview,
} from "../storage/index.ts";
import type { createSetupService } from "./setup-service.ts";
import type { createHouseholdStrategyService } from "./household-strategy-service.ts";
import type { createGoalPolicyService } from "./goal-policy-service.ts";
import type {
  PatchPlanningResource,
  PatchPlanningTrackedAction,
} from "../agent/patch-planning-contract.ts";
import type { PatchPlanningLoadedState } from "./patch-planning-service.ts";

type Storage = ReturnType<typeof openStorage>;
type SetupService = ReturnType<typeof createSetupService>;
type StrategyService = ReturnType<typeof createHouseholdStrategyService>;
type GoalService = ReturnType<typeof createGoalPolicyService>;

export type PatchPlanningCanMutateInput = Readonly<{
  identity: VerifiedAccessIdentity;
  householdId: string;
  role: HouseholdRole;
  resource: PatchPlanningResource;
  operation: "create" | "update";
}>;

/** Shared effective-rights check for planning reviews and notifications. */
export function createPatchPlanningCanMutate(storage: Storage) {
  return function canMutate(input: PatchPlanningCanMutateInput): boolean {
    const membership = storage.getMembership({
      householdId: input.householdId,
      issuer: input.identity.issuer,
      subject: input.identity.subject,
    });
    if (!membership || membership.role !== input.role || input.role === "read-only") return false;
    if (input.operation === "create")
      return input.role === "owner" || input.resource.kind === "obligation";
    const exists =
      input.resource.kind === "goal"
        ? (storage
            .goalPolicies()
            .latestSnapshot(input.householdId)
            ?.goals.some((goal) => goal.id === input.resource.id) ?? false)
        : input.resource.kind === "budget-category"
          ? (storage
              .householdStrategy()
              .latestSnapshot(input.householdId)
              ?.categories?.some((category) => category.id === input.resource.id) ?? false)
          : (() => {
              const draft = storage.getSetupDraft(input.householdId)?.draft;
              return (
                !!draft &&
                draft.obligations.status !== "not-entered" &&
                draft.obligations.value.some((obligation) => obligation.id === input.resource.id)
              );
            })();
    if (!exists) return false;
    // Current strategy and goal-policy service contracts are owner-only. Setup
    // accepts editors, so obligations retain that narrower established right.
    return input.resource.kind === "obligation" || input.role === "owner";
  };
}

type LoadedState = PatchPlanningLoadedState &
  Readonly<{
    plan: HouseholdPlanSnapshot | null;
    currentAllocation: CurrentPaycheckAllocation | null;
    activityReview: StoredPaycheckReview | null;
  }>;

/**
 * Adapts Patch planning to the existing authorized setup/strategy/goal reads
 * and the existing immutable SQLite writers. No second financial-record model
 * is introduced here.
 */
export function createPatchPlanningSources(
  options: Readonly<{
    storage: Storage;
    setupService: SetupService;
    householdStrategyService: StrategyService;
    goalPolicyService: GoalService;
    now?: () => Date;
  }>,
) {
  const now = options.now ?? (() => new Date());
  const canMutate = createPatchPlanningCanMutate(options.storage);

  async function load(householdId: string, accessToken: string): Promise<LoadedState> {
    const request = { accessToken, householdId };
    const [setup, plan, strategyRead, goalRead] = await Promise.all([
      options.setupService.getSetup(request),
      options.setupService.getPlan(request),
      options.householdStrategyService.getSnapshot(request),
      options.goalPolicyService.getSnapshot(request),
    ]);
    const strategy = strategyRead.snapshot;
    const goalPolicy = goalRead.snapshot;
    const currentAllocation = plan.currentAllocation ?? null;
    const activityReview = currentAllocation?.activity
      ? (options.storage
          .listPaycheckReviews(householdId)
          .find((review) => review.review.id === currentAllocation.activity?.reviewId) ?? null)
      : null;
    const sourceDraft = setup.draft ?? plan.plan?.sourceDraft ?? null;
    const goals = goalPolicy?.goals ?? [];
    const categories = strategy?.categories ?? [];
    const obligations = valueEntries(sourceDraft?.obligations);
    const allocations = strategy?.allocations ?? [];
    return {
      householdId,
      setup: { revision: setup.revision, draft: setup.draft ?? sourceDraft },
      strategy,
      goalPolicy,
      records: {
        goals,
        budgetCategories: categories.map((category) => ({
          category,
          allocation:
            allocations.find(
              (entry) => entry.target.kind === "budget-category" && entry.target.id === category.id,
            ) ?? null,
        })),
        obligations,
      },
      plan: plan.plan,
      currentAllocation,
      activityReview,
    };
  }

  function resources(state: PatchPlanningLoadedState): readonly PatchPlanningResource[] {
    return [
      ...state.records.goals.map((goal) => ({
        kind: "goal" as const,
        id: goal.id,
        operations: ["update"] as const,
      })),
      ...state.records.budgetCategories.map(({ category }) => ({
        kind: "budget-category" as const,
        id: category.id,
        operations: ["update"] as const,
      })),
      ...state.records.obligations.map((obligation) => ({
        kind: "obligation" as const,
        id: obligation.id,
        operations: ["update"] as const,
      })),
    ];
  }

  function validateProposal(
    input: Readonly<{
      state: PatchPlanningLoadedState;
      action: PatchPlanningTrackedAction;
      role: HouseholdRole;
    }>,
  ): void {
    const { state, action } = input;
    const found =
      action.kind === "goal"
        ? state.records.goals.some((record) => record.id === action.resourceId)
        : action.kind === "budget-category"
          ? state.records.budgetCategories.some(({ category }) => category.id === action.resourceId)
          : state.records.obligations.some((record) => record.id === action.resourceId);
    if ((action.operation === "create" && found) || (action.operation === "update" && !found))
      throw new TypeError("The requested planning record does not match its current existence.");

    if (action.kind === "goal") {
      const snapshot: GoalPolicySnapshotDto = {
        householdId: state.householdId,
        revision: Math.max(1, state.goalPolicy?.revision ?? 0),
        asOfOn: calendarDate(now(), timezone(state.setup.draft)),
        goals: [
          ...(state.goalPolicy?.goals ?? []).filter((goal) => goal.id !== action.resourceId),
          action.record,
        ],
        reserves: state.goalPolicy?.reserves ?? [],
        coverageInputs:
          state.goalPolicy?.coverageInputs.filter((entry) => entry.goalId !== action.resourceId) ??
          [],
      };
      validateGoalPolicySnapshot(snapshot);
      return;
    }
    if (action.kind === "budget-category") {
      if (
        action.record.category.id !== action.resourceId ||
        action.record.allocation.target.kind !== "budget-category" ||
        action.record.allocation.target.id !== action.resourceId
      )
        throw new TypeError("Budget category and its allocation must identify the same record.");
      const categories = [
        ...(state.strategy?.categories ?? []).filter((item) => item.id !== action.resourceId),
        action.record.category,
      ];
      const allocations = [
        ...(state.strategy?.allocations ?? []).filter(
          (item) =>
            !(item.target.kind === "budget-category" && item.target.id === action.resourceId),
        ),
        action.record.allocation,
      ];
      const currency =
        state.strategy?.currency ??
        (action.record.allocation.amount.kind === "fixed"
          ? action.record.allocation.amount.amount.currency
          : baseCurrency(state.setup.draft));
      validateHouseholdStrategy({
        householdId: state.householdId,
        revision: Math.max(1, state.strategy?.revision ?? 0),
        currency,
        categories,
        allocations,
        investmentCoverage: state.strategy?.investmentCoverage ?? null,
      });
      return;
    }
    const current = state.setup.draft;
    if (!current)
      throw new TypeError("An existing setup draft is required to change an obligation.");
    const obligations = [
      ...valueEntries(current.obligations).filter((item) => item.id !== action.resourceId),
      action.record,
    ];
    parseSetupDraft({ ...current, obligations: { status: "known", value: obligations } });
  }

  function applyProposal(
    input: Readonly<{
      state: PatchPlanningLoadedState;
      proposal: import("../agent/patch-planning-contract.ts").PatchPlanningProposal;
      reviewer: VerifiedAccessIdentity;
      sessionId?: string;
      expectedSourceRevisions: Readonly<{
        goalPolicy: number | null;
        householdStrategy: number | null;
        setup: number | null;
      }>;
      requestId: string;
    }>,
  ): unknown {
    const { state, proposal, reviewer, expectedSourceRevisions, requestId } = input;
    const action = proposal.action;
    // This callback runs inside PatchPlanningStore's BEGIN IMMEDIATE boundary.
    // Re-read both the principal's membership and all source versions here so
    // the save and proposal decision either commit together or roll back.
    const membership = options.storage.getMembership({
      householdId: state.householdId,
      issuer: reviewer.issuer,
      subject: reviewer.subject,
    });
    if (
      !membership ||
      !canMutate({
        identity: reviewer,
        householdId: state.householdId,
        role: membership.role,
        resource: { kind: action.kind, id: action.resourceId },
        operation: action.operation,
      })
    )
      throw new TypeError("Current household permissions no longer allow this proposal.");
    if (
      input.sessionId &&
      !options.storage.patchPlanning().findActiveGrant({
        householdId: state.householdId,
        user: reviewer,
        sessionId: input.sessionId,
        resourceKey: `${action.kind}:${action.resourceId}:${action.operation}`,
        now: now().toISOString(),
      })
    )
      throw new TypeError("Patch edit permission expired or was revoked before the save.");
    const currentGoalRevision =
      options.storage.goalPolicies().latestSnapshot(state.householdId)?.revision ?? null;
    const currentStrategyRevision =
      options.storage.householdStrategy().latestSnapshot(state.householdId)?.revision ?? null;
    const currentSetupRevision = options.storage.getSetupDraft(state.householdId)?.revision ?? null;
    if (
      currentGoalRevision !== expectedSourceRevisions.goalPolicy ||
      currentStrategyRevision !== expectedSourceRevisions.householdStrategy ||
      currentSetupRevision !== expectedSourceRevisions.setup
    )
      throw new TypeError("Planning sources changed; refresh before applying this proposal.");
    if (action.kind === "goal") {
      const previous = state.goalPolicy;
      const date = calendarDate(now(), timezone(state.setup.draft));
      const saved = options.storage.goalPolicies().saveSnapshot({
        householdId: state.householdId,
        asOfOn: date,
        goals:
          action.operation === "create"
            ? [...(previous?.goals ?? []), action.record]
            : (previous?.goals ?? []).map((goal) =>
                goal.id === action.resourceId ? (action.record as GoalPolicyDto) : goal,
              ),
        reserves: previous?.reserves ?? [],
        coverageInputs:
          previous?.coverageInputs.filter((entry) => entry.goalId !== action.resourceId) ?? [],
        expectedRevision: expectedSourceRevisions.goalPolicy ?? 0,
        requestId,
        actor: { ...reviewer, role: "owner" },
      });
      return saved.snapshot;
    }
    if (action.kind === "budget-category") {
      const previous = state.strategy;
      const category = action.record.category;
      const allocation = action.record.allocation;
      const categories =
        action.operation === "create"
          ? [...(previous?.categories ?? []), category]
          : (previous?.categories ?? []).map((item) => (item.id === category.id ? category : item));
      const allocations =
        action.operation === "create"
          ? [...(previous?.allocations ?? []), allocation]
          : (previous?.allocations ?? []).map((item) =>
              item.target.kind === "budget-category" && item.target.id === category.id
                ? allocation
                : item,
            );
      const currency =
        previous?.currency ??
        (allocation.amount.kind === "fixed"
          ? allocation.amount.amount.currency
          : baseCurrency(state.setup.draft));
      const saved = options.storage.householdStrategy().saveSnapshot({
        householdId: state.householdId,
        currency,
        categories,
        allocations,
        investmentCoverage: previous?.investmentCoverage ?? null,
        expectedRevision: expectedSourceRevisions.householdStrategy ?? 0,
        requestId,
        actor: { ...reviewer, role: "owner" },
      });
      return saved.snapshot;
    }
    const current = state.setup.draft;
    if (!current)
      throw new TypeError("An existing setup draft is required to change an obligation.");
    const obligations =
      action.operation === "create"
        ? [...valueEntries(current.obligations), action.record]
        : valueEntries(current.obligations).map((item) =>
            item.id === action.resourceId ? (action.record as SetupObligationDto) : item,
          );
    const draft = parseSetupDraft({
      ...current,
      obligations: { status: "known", value: obligations },
    });
    const saved = options.storage.saveSetupDraft({
      householdId: state.householdId,
      draft,
      actor: reviewer,
      expectedRevision: expectedSourceRevisions.setup ?? 0,
      requestId,
    });
    const livePlan =
      state.plan?.setupRevision === expectedSourceRevisions.setup
        ? options.storage.completeSetup({
            householdId: saved.householdId,
            expectedRevision: saved.revision,
            actor: reviewer,
          })
        : null;
    return {
      householdId: saved.householdId,
      revision: saved.revision,
      draft: saved.draft,
      ...(livePlan ? { plan: livePlan } : {}),
    };
  }

  return Object.freeze({
    load,
    resources,
    canMutate,
    validateProposal,
    applyProposal,
    purchaseInput,
    goalInput,
  });

  function purchaseInput(
    state: PatchPlanningLoadedState,
    purchase: PurchasePlanningInput["purchase"],
    operatingCosts: PurchasePlanningInput["operatingCosts"],
    today: string,
  ): PurchasePlanningInput {
    const allocation = (state as LoadedState).currentAllocation;
    const aggregate = allocation?.aggregate;
    const period =
      aggregate?.period ??
      (state as LoadedState).activityReview?.review.period ??
      state.plan?.payPeriodPreview.period;
    if (period && period.endsOn < today)
      throw new TypeError("A current household pay period is unavailable.");
    const currency = baseCurrency(state.setup.draft);
    const confirmed = aggregate?.actualIncome ?? null;
    const schedule = singleIncomeSchedule(state.setup.draft);
    const expected = expectedIncome(state.setup.draft, period?.endsOn ?? today, currency, today);
    const obligations = aggregate?.reserved ?? allocation?.activity?.remainingReserved ?? null;
    const planned = aggregate?.categorySpendable ?? null;
    const goalContributions = sumStrategyTargets(
      allocation?.strategyProjection?.preview,
      "reserve",
      currency,
    );
    const available =
      aggregate?.availableSpending ?? allocation?.activity?.availableSpending ?? null;
    const reserveBalances =
      state.goalPolicy?.reserves.map((reserve) => reserve.balanceEvidence?.amount ?? null) ?? [];
    const reserveBalance = state.goalPolicy ? sumMoneyDtos(reserveBalances, currency) : null;
    const reserveFloor = state.goalPolicy
      ? sumMoneyDtos(
          state.goalPolicy.reserves.map((reserve) => reserve.minimum),
          currency,
        )
      : null;
    const start = period?.startsOn ?? today;
    const end = period?.endsOn ?? today;
    return {
      currentOn: today,
      purchase,
      operatingCosts,
      cash: { availableSpending: available, reserveBalance, reserveFloor },
      payPeriod: {
        startsOn: start,
        endsOn: end,
        schedule,
        confirmedIncome: confirmed,
        expectedIncome: expected,
        existingObligations: obligations,
        plannedSpending: planned,
        plannedGoalContributions: goalContributions,
      },
    };
  }

  function goalInput(
    state: PatchPlanningLoadedState,
    request: Readonly<{
      goalId?: string;
      target?: MoneyDto;
      deadlineOn?: string;
      alreadyFunded?: MoneyDto;
    }>,
    today: string,
  ): GoalContributionInput {
    const storedGoal = request.goalId
      ? state.records.goals.find((candidate) => candidate.id === request.goalId)
      : undefined;
    if (request.goalId && !storedGoal)
      throw new TypeError("The savings goal is not in this household.");
    const target = storedGoal?.target ?? request.target;
    const deadlineOn = storedGoal?.targetOn ?? request.deadlineOn ?? null;
    if (!target) throw new TypeError("A target amount is required to assess this savings goal.");
    if (!deadlineOn) throw new TypeError("A target date is required to assess this savings goal.");
    const coverage = storedGoal
      ? state.goalPolicy?.coverageInputs.find((item) => item.goalId === storedGoal.id)
      : undefined;
    const funded =
      coverage?.alreadyAllocatedToGoal ??
      request.alreadyFunded ??
      (storedGoal ? null : { currency: target.currency, minor: "0" });
    if (!funded) throw new TypeError("Enter the amount already set aside for this goal.");
    const allocation = (state as LoadedState).currentAllocation;
    return {
      currentOn: today,
      goal: {
        target,
        alreadyFunded: funded,
        deadlineOn,
      },
      incomeSchedule: singleIncomeSchedule(state.setup.draft),
      confirmedIncomePerPayPeriod: allocation?.aggregate?.actualIncome ?? null,
      expectedIncomePerPayPeriod: null,
      existingPerPayPeriodCommitments: allocation?.aggregate?.reserved ?? null,
    };
  }
}

function valueEntries<T>(value: SetupValue<readonly T[]> | undefined): readonly T[] {
  return !value || value.status === "not-entered" ? [] : value.value;
}
function timezone(draft: SetupDraftDto | null): string {
  const value = draft?.householdTimeZone;
  if (!value || value.status === "not-entered" || !isSupportedHouseholdTimeZone(value.value))
    throw new TypeError("A supported household timezone is required.");
  return value.value;
}
function calendarDate(date: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (key: string) => parts.find((entry) => entry.type === key)?.value;
  const year = part("year"),
    month = part("month"),
    day = part("day");
  if (!year || !month || !day) throw new TypeError("Household calendar date is unavailable.");
  return `${year}-${month}-${day}`;
}
function baseCurrency(draft: SetupDraftDto | null): string {
  const value = draft?.baseCurrency;
  if (!value || value.status === "not-entered")
    throw new TypeError("Household base currency is required.");
  return value.value;
}
function singleIncomeSchedule(draft: SetupDraftDto | null) {
  const income = draft?.incomeSources;
  if (!income || income.status === "not-entered" || income.value.length !== 1) return null;
  return income.value[0]?.schedule ?? null;
}
function expectedIncome(
  draft: SetupDraftDto | null,
  through: string,
  currency: string,
  today: string,
): MoneyDto | null {
  const income = draft?.incomeSources;
  if (!income || income.status === "not-entered" || income.value.length !== 1) return null;
  const source = income.value[0]!;
  const amount =
    source.pay.mode === "net"
      ? source.pay.takeHome.status === "not-entered"
        ? null
        : source.pay.takeHome.value
      : source.pay.grossPay.status === "not-entered" ||
          source.pay.payrollDeductions.status === "not-entered"
        ? null
        : moneyToDto({
            currency,
            minor:
              moneyFromDto(source.pay.grossPay.value).minor -
              source.pay.payrollDeductions.value.reduce(
                (sum, item) => sum + moneyFromDto(item.amount).minor,
                0n,
              ),
          });
  if (!amount) return null;
  const next = nextScheduledDateAfter(source.schedule, today);
  if (!next || next > through) return null;
  return { currency: amount.currency, minor: amount.minor };
}
function sumMoneyDtos(values: readonly (MoneyDto | null)[], currency: string): MoneyDto | null {
  if (values.some((value) => value === null)) return null;
  return moneyToDto({
    currency,
    minor: values.reduce((sum, value) => sum + moneyFromDto(value!).minor, 0n),
  });
}
function sumStrategyTargets(
  preview: CurrentPaycheckAllocation["strategyProjection"] extends infer _T ? unknown : never,
  kind: "reserve",
  currency: string,
): MoneyDto | null {
  if (
    !preview ||
    typeof preview !== "object" ||
    !("strategyAllocations" in preview) ||
    !Array.isArray(preview.strategyAllocations)
  )
    return null;
  const values = preview.strategyAllocations
    .filter(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        "target" in entry &&
        entry.target &&
        typeof entry.target === "object" &&
        "kind" in entry.target &&
        entry.target.kind === kind,
    )
    .map((entry) => ("amount" in entry ? (entry.amount as MoneyDto | null) : null));
  return sumMoneyDtos(values.length ? values : [], currency);
}
