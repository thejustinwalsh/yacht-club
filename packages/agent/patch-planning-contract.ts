import { validateGoalPolicySnapshot, type GoalPolicyDto } from "../domain/src/goal-policy.ts";
import type { BudgetCategory, StrategyAllocation } from "../domain/src/household-strategy.ts";
import type { SetupObligationDto } from "../domain/src/setup.ts";
import { parseHouseholdStrategyInput } from "../domain/src/household-strategy-validation.ts";
import { parseSetupDraft } from "../domain/src/setup-validation.ts";
import type {
  GoalContributionInput,
  GoalContributionResult,
  PurchaseAffordabilityResult,
  PurchasePlanningInput,
} from "../domain/src/patch-planning.ts";
import type { HouseholdRole } from "../security/access.ts";

export type PatchPlanningResourceKind = "goal" | "budget-category" | "obligation";
export type PatchPlanningResource = Readonly<{
  kind: PatchPlanningResourceKind;
  id: string;
  operations?: readonly ("create" | "update")[];
}>;

/** Every Patch planning call is tied to the authenticated user's conversation. */
export type PatchPlanningAuth = Readonly<{
  accessToken: string;
  conversationId: string;
}>;
export type PatchPlanningHumanAuth = Readonly<{
  accessToken: string;
  householdId: string;
}>;

export type PatchPlanningSourceRevisions = Readonly<{
  goalPolicy: number | null;
  householdStrategy: number | null;
  setup: number | null;
}>;

type TrackedActionBase = Readonly<{ operation: "create" | "update"; resourceId: string }>;
export type PatchPlanningTrackedAction =
  | (TrackedActionBase & Readonly<{ kind: "goal"; record: GoalPolicyDto }>)
  | (TrackedActionBase &
      Readonly<{
        kind: "budget-category";
        record: Readonly<{ category: BudgetCategory; allocation: StrategyAllocation }>;
      }>)
  | (TrackedActionBase & Readonly<{ kind: "obligation"; record: SetupObligationDto }>);

export type PatchPlanningProposalStatus = "pending" | "applied" | "rejected";
export type PatchPlanningProposal = Readonly<{
  id: string;
  householdId: string;
  proposer: Readonly<{ issuer: string; subject: string }>;
  sessionId: string;
  action: PatchPlanningTrackedAction;
  sourceRevisions: PatchPlanningSourceRevisions;
  status: PatchPlanningProposalStatus;
  createdAt: string;
  expiresAt: string | null;
  decidedAt?: string;
  decidedBy?: Readonly<{ issuer: string; subject: string }>;
}>;

export type PatchPlanningContext = Readonly<{
  householdId: string;
  role: HouseholdRole;
  /** Calendar date derived from the saved household timezone and injected clock. */
  today: string | null;
  missingInputs: readonly string[];
  sourceRevisions: PatchPlanningSourceRevisions;
  canPropose: true;
  writableResources: readonly PatchPlanningResource[];
  grants: readonly PatchPlanningGrant[];
  pendingProposals: readonly PatchPlanningProposal[];
  canReview: Readonly<Record<PatchPlanningResourceKind, boolean>>;
  canCreate: Readonly<Record<PatchPlanningResourceKind, boolean>>;
  /** Current authorized records from their canonical stores, with exact revision provenance. */
  records: Readonly<{
    goals: readonly GoalPolicyDto[];
    budgetCategories: readonly Readonly<{
      category: BudgetCategory;
      allocation: StrategyAllocation | null;
    }>[];
    obligations: readonly SetupObligationDto[];
  }>;
}>;

export type PatchPlanningPurchaseAssessment = Readonly<{
  input: PurchasePlanningInput;
  result: PurchaseAffordabilityResult;
  today: string | null;
}>;

export type PatchPlanningGoalAssessment = Readonly<{
  input: GoalContributionInput;
  result: GoalContributionResult;
  today: string | null;
}>;

export type PatchPlanningProposalResult = Readonly<{
  proposal: PatchPlanningProposal;
  replayed: boolean;
  reviewRequired: true;
  reviewerResources: readonly PatchPlanningResource[];
}>;

export type PatchPlanningDecisionResult = Readonly<{
  proposal: PatchPlanningProposal;
  result: unknown;
  replayed: boolean;
}>;

export type PatchPlanningGrant = Readonly<{
  id: string;
  householdId: string;
  user: Readonly<{ issuer: string; subject: string }>;
  sessionId: string;
  resources: readonly PatchPlanningResource[];
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}>;

export type PatchPlanningElevationResult = Readonly<{
  grant: PatchPlanningGrant;
  /** Server-filtered to resources the authenticated user can currently mutate. */
  grantedResources: readonly PatchPlanningResource[];
}>;

export type PatchPlanningProposeInput = Readonly<{
  requestId: string;
  action: PatchPlanningTrackedAction;
  expectedSourceRevisions: PatchPlanningSourceRevisions;
}>;

export type PatchPlanningDecisionInput = Readonly<{
  requestId: string;
  proposalId: string;
  expectedSourceRevisions: PatchPlanningSourceRevisions;
}>;

export type PatchPlanningElevationInput = Readonly<{
  requestId: string;
  resources: readonly PatchPlanningResource[];
}>;

/** Strict parsers reject unknown keys so model output cannot smuggle authority. */
export function parsePatchPlanningProposeInput(value: unknown): PatchPlanningProposeInput {
  const input = exactObject(value, ["requestId", "action", "expectedSourceRevisions"], "proposal");
  const action = exactObject(
    input.action,
    ["kind", "operation", "resourceId", "record"],
    "proposal action",
  );
  if (!isKind(action.kind) || (action.operation !== "create" && action.operation !== "update"))
    throw new TypeError("Proposal action is invalid.");
  const resourceId = identifier(action.resourceId, "Resource id");
  const revisions = parseRevisions(input.expectedSourceRevisions);
  const record = parseActionRecord(action.kind, action.record);
  const recordId =
    action.kind === "budget-category"
      ? (record as { category: BudgetCategory }).category.id
      : (record as { id: string }).id;
  if (recordId !== resourceId) throw new TypeError("Proposal record must match its resource id.");
  return {
    requestId: identifier(input.requestId, "Request id"),
    action: {
      kind: action.kind,
      operation: action.operation,
      resourceId,
      record,
    } as PatchPlanningTrackedAction,
    expectedSourceRevisions: revisions,
  };
}

export function parsePatchPlanningDecisionInput(value: unknown): PatchPlanningDecisionInput {
  const input = exactObject(
    value,
    ["requestId", "proposalId", "expectedSourceRevisions"],
    "decision",
  );
  return {
    requestId: identifier(input.requestId, "Request id"),
    proposalId: identifier(input.proposalId, "Proposal id"),
    expectedSourceRevisions: parseRevisions(input.expectedSourceRevisions),
  };
}

export function parsePatchPlanningElevationInput(value: unknown): PatchPlanningElevationInput {
  const input = exactObject(value, ["requestId", "resources"], "elevation");
  if (!Array.isArray(input.resources) || input.resources.length < 1 || input.resources.length > 32)
    throw new TypeError("Elevation resources must contain between 1 and 32 entries.");
  const resources = input.resources.map((value) => {
    const resource = exactObject(value, ["kind", "id", "operations"], "resource");
    if (!isKind(resource.kind)) throw new TypeError("Resource kind is invalid.");
    if (
      !Array.isArray(resource.operations) ||
      resource.operations.length < 1 ||
      resource.operations.length > 2 ||
      resource.operations.some((operation) => operation !== "create" && operation !== "update") ||
      new Set(resource.operations).size !== resource.operations.length
    )
      throw new TypeError("Resource operations are invalid.");
    return {
      kind: resource.kind,
      id: identifier(resource.id, "Resource id"),
      operations: resource.operations as ("create" | "update")[],
    };
  });
  const keys = resources.map((resource) => `${resource.kind}:${resource.id}`);
  if (new Set(keys).size !== keys.length)
    throw new TypeError("Elevation resources must be unique.");
  return { requestId: identifier(input.requestId, "Request id"), resources };
}

function parseActionRecord(
  kind: PatchPlanningResourceKind,
  value: unknown,
): PatchPlanningTrackedAction["record"] {
  if (kind === "goal") {
    const record = exactObject(
      value,
      ["id", "label", "target", "targetOn", "priority", "source"],
      "goal record",
    );
    if (typeof record.label !== "string" || typeof record.source !== "string")
      throw new TypeError("Goal record is invalid.");
    if (record.targetOn !== null && typeof record.targetOn !== "string")
      throw new TypeError("Goal date is invalid.");
    if (!Number.isSafeInteger(record.priority) || Number(record.priority) < 1)
      throw new TypeError("Goal priority is invalid.");
    const goal: GoalPolicyDto = {
      id: identifier(record.id, "Goal id"),
      label: record.label,
      target: money(record.target),
      targetOn: record.targetOn as string | null,
      priority: Number(record.priority),
      source: record.source,
    };
    validateGoalPolicySnapshot({
      householdId: "patch-input",
      revision: 1,
      asOfOn: "2000-01-01",
      goals: [goal],
      reserves: [],
      coverageInputs: [],
    });
    return goal;
  }
  if (kind === "budget-category") {
    const record = exactObject(value, ["category", "allocation"], "budget category record");
    const category = exactObject(record.category, ["id", "label"], "budget category");
    const allocation = object(record.allocation, "budget allocation");
    if (typeof category.label !== "string")
      throw new TypeError("Budget category label is invalid.");
    const parsedCategory = { id: identifier(category.id, "Category id"), label: category.label };
    const parsedAllocation = allocation as unknown as StrategyAllocation;
    const currency =
      parsedAllocation.amount?.kind === "fixed" ? parsedAllocation.amount.amount.currency : "USD";
    parseHouseholdStrategyInput({
      currency,
      allocations: [parsedAllocation],
      categories: [parsedCategory],
      expectedRevision: 0,
      requestId: "patch-validation",
    });
    if (
      parsedAllocation.target.kind !== "budget-category" ||
      parsedAllocation.target.id !== parsedCategory.id
    )
      throw new TypeError("Budget allocation must target its category.");
    return { category: parsedCategory, allocation: parsedAllocation };
  }
  const record = object(value, "obligation record") as unknown as SetupObligationDto;
  const minor =
    record.amount && record.amount.status !== "not-entered"
      ? record.amount.value
      : { currency: "USD", minor: "0" };
  const parsed = parseSetupDraft({
    baseCurrency: { status: "known", value: minor.currency },
    householdTimeZone: { status: "known", value: "UTC" },
    asOfOn: { status: "known", value: record.nextDueOn },
    availableFunds: { status: "known", value: { currency: minor.currency, minor: "0" } },
    incomeSources: { status: "not-entered" },
    obligations: { status: "known", value: [record] },
    emptyObligationsAcknowledged: false,
  });
  return parsed.obligations.status === "not-entered" ? record : parsed.obligations.value[0]!;
}

function parseRevisions(value: unknown): PatchPlanningSourceRevisions {
  const record = exactObject(
    value,
    ["goalPolicy", "householdStrategy", "setup"],
    "source revisions",
  );
  for (const key of ["goalPolicy", "householdStrategy", "setup"] as const) {
    if (record[key] !== null && (!Number.isSafeInteger(record[key]) || Number(record[key]) < 1))
      throw new TypeError("Source revision is invalid.");
  }
  return {
    goalPolicy: record.goalPolicy as number | null,
    householdStrategy: record.householdStrategy as number | null,
    setup: record.setup as number | null,
  };
}

function money(value: unknown) {
  const item = exactObject(value, ["currency", "minor"], "money");
  if (
    typeof item.currency !== "string" ||
    !/^[A-Z]{3}$/.test(item.currency) ||
    typeof item.minor !== "string" ||
    !/^(?:0|[1-9]\d*|-[1-9]\d*)$/.test(item.minor)
  )
    throw new TypeError("Money value is invalid.");
  return { currency: item.currency, minor: item.minor };
}

function isKind(value: unknown): value is PatchPlanningResourceKind {
  return value === "goal" || value === "budget-category" || value === "obligation";
}
function identifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${label} must be an object.`);
  return value as Record<string, unknown>;
}
function exactObject(
  value: unknown,
  allowed: readonly string[],
  label: string,
): Record<string, unknown> {
  const result = object(value, label);
  const keys = Object.keys(result).sort();
  const expected = [...allowed].sort();
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index]))
    throw new TypeError(`${label} contains unsupported fields.`);
  return result;
}
