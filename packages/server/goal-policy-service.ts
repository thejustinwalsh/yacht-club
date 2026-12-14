import {
  validateGoalPolicySnapshot,
  type GoalPolicySnapshotDto,
} from "../domain/src/goal-policy.ts";
import type { HouseholdRole } from "../security/access.ts";
import { householdRoles } from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import { parsePreparedReserveReviewDraft } from "../domain/src/prepared-reserve-review.ts";
import type {
  GoalPolicyActor,
  GoalPolicyStore,
  SaveGoalPolicySnapshotResult,
} from "../storage/goal-policies.ts";

type RequestContext = Readonly<{ accessToken: string; householdId: string }>;
type GoalPolicyInput = Readonly<
  Omit<GoalPolicySnapshotDto, "householdId" | "revision"> & {
    expectedRevision: number;
    requestId: string;
    preparedReserveId?: string;
  }
>;
type Store = Readonly<
  Pick<
    GoalPolicyStore,
    "latestSnapshot" | "saveSnapshot" | "pendingReserveReview" | "stageReserve"
  > & {
    getMembership(
      input: Readonly<{ issuer: string; subject: string; householdId: string }>,
    ): Readonly<{ householdId: string; role: HouseholdRole }> | null;
    transaction<T>(work: () => T): T;
    insertAudit(
      householdId: string,
      action: string,
      entityType: string,
      entityId: string,
      createdAt?: string,
      actor?: Readonly<{ issuer: string; subject: string }>,
    ): void;
  }
>;

export class GoalPolicyAuthorizationError extends Error {
  override name = "GoalPolicyAuthorizationError";
}

export function createGoalPolicyService(options: {
  verifier: AccessIdentityVerifier;
  store: Store;
}) {
  async function authorize(request: RequestContext) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(request.householdId))
      throw new TypeError("Invalid household identifier.");
    const identity = await options.verifier.authenticate(request.accessToken);
    const membership = await options.store.getMembership({
      ...identity,
      householdId: request.householdId,
    });
    if (
      !membership ||
      membership.householdId !== request.householdId ||
      !householdRoles.includes(membership.role)
    )
      throw new GoalPolicyAuthorizationError("Household access is required.");
    return { identity, role: membership.role };
  }

  return Object.freeze({
    async getSnapshot(request: RequestContext) {
      const { role } = await authorize(request);
      return {
        householdId: request.householdId,
        role,
        snapshot: options.store.latestSnapshot(request.householdId),
        pendingReserveReview:
          role === "owner" ? options.store.pendingReserveReview(request.householdId) : null,
      };
    },
    async save(
      request: RequestContext & { input: unknown },
    ): Promise<SaveGoalPolicySnapshotResult> {
      const context = Object.freeze({
        accessToken: request.accessToken,
        householdId: request.householdId,
      });
      const input = parseGoalPolicyInput(request.input);
      const { identity, role } = await authorize(context);
      if (role !== "owner")
        throw new GoalPolicyAuthorizationError("An owner must save goal policies.");
      const actor: GoalPolicyActor = { ...identity, role: "owner" };
      return options.store.transaction(() => {
        const membership = options.store.getMembership({
          ...identity,
          householdId: context.householdId,
        });
        if (membership?.householdId !== context.householdId || membership.role !== "owner")
          throw new GoalPolicyAuthorizationError("An owner must save goal policies.");
        const result = options.store.saveSnapshot({
          ...input,
          householdId: context.householdId,
          actor,
        });
        if (!result.replayed) {
          options.store.insertAudit(
            context.householdId,
            "goal-policy.save",
            "goal-policy-snapshot",
            `${context.householdId}:${result.snapshot.revision}`,
            undefined,
            identity,
          );
        }
        return result;
      });
    },
    async stageReserve(request: RequestContext & { input: unknown }) {
      const input = parseStageReserveInput(request.input);
      const context = Object.freeze({
        accessToken: request.accessToken,
        householdId: request.householdId,
      });
      const { identity, role } = await authorize(context);
      if (role !== "owner")
        throw new GoalPolicyAuthorizationError("An owner must update reserve reviews.");
      return options.store.transaction(() => {
        const membership = options.store.getMembership({
          ...identity,
          householdId: context.householdId,
        });
        if (membership?.householdId !== context.householdId || membership.role !== "owner")
          throw new GoalPolicyAuthorizationError("An owner must update reserve reviews.");
        const result = options.store.stageReserve({
          ...input,
          householdId: context.householdId,
          actor: identity,
        });
        if (!result.replayed)
          options.store.insertAudit(
            context.householdId,
            input.draft === null ? "goal-policy.reserve-discard" : "goal-policy.reserve-stage",
            "prepared-reserve-review",
            result.pending?.id ?? input.expectedStageId ?? input.requestId,
            undefined,
            identity,
          );
        return result;
      });
    },
  });
}

export function parseGoalPolicyInput(value: unknown): GoalPolicyInput {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Goal policy input must be an object.");
  const keys = Object.keys(value).sort();
  const allowed = [
    "asOfOn",
    "coverageInputs",
    "expectedRevision",
    "goals",
    "requestId",
    "reserves",
    ...(Object.hasOwn(value, "preparedReserveId") ? ["preparedReserveId"] : []),
  ].sort();
  if (keys.length !== allowed.length || keys.some((key, index) => key !== allowed[index]))
    throw new TypeError("Goal policy input contains unsupported fields.");
  const input = value as Record<string, unknown>;
  if (!Number.isSafeInteger(input.expectedRevision) || Number(input.expectedRevision) < 0)
    throw new TypeError("Expected revision is invalid.");
  if (
    typeof input.requestId !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(input.requestId)
  )
    throw new TypeError("Request id is invalid.");
  const normalized = {
    asOfOn: input.asOfOn,
    expectedRevision: Number(input.expectedRevision),
    requestId: input.requestId,
    goals: array(input.goals, "Goals", 32).map(parseGoal),
    reserves: array(input.reserves, "Reserves", 16).map(parseReserve),
    coverageInputs: array(input.coverageInputs, "Coverage inputs", 32).map(parseCoverage),
    ...(input.preparedReserveId === undefined
      ? {}
      : { preparedReserveId: token(input.preparedReserveId, "Prepared reserve id") }),
  } as GoalPolicyInput;
  validateGoalPolicySnapshot({
    householdId: "input",
    revision: 1,
    asOfOn: normalized.asOfOn,
    goals: normalized.goals,
    reserves: normalized.reserves,
    coverageInputs: normalized.coverageInputs,
  });
  return normalized;
}

function parseStageReserveInput(value: unknown) {
  const input = object(value, "Prepared reserve request");
  exact(input, ["expectedStageId", "draft", "requestId"], "Prepared reserve request");
  if (input.expectedStageId !== null && typeof input.expectedStageId !== "string")
    throw new TypeError("Expected stage id is invalid.");
  return {
    expectedStageId:
      input.expectedStageId === null ? null : token(input.expectedStageId, "Expected stage id"),
    draft: input.draft === null ? null : parsePreparedReserveReviewDraft(input.draft),
    requestId: token(input.requestId, "Request id"),
  };
}
function token(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${label} must be an object.`);
  return value as Record<string, unknown>;
}
function exact(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const keys = Object.keys(value).sort();
  const expected = [...allowed].sort();
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index]))
    throw new TypeError(`${label} contains unsupported fields.`);
}
function array(value: unknown, label: string, max: number): readonly unknown[] {
  if (!Array.isArray(value) || value.length > max)
    throw new TypeError(`${label} must contain at most ${max} entries.`);
  return value;
}
function parseMoney(value: unknown, label: string): { currency: string; minor: string } {
  const money = object(value, label);
  exact(money, ["currency", "minor"], label);
  if (typeof money.currency !== "string" || typeof money.minor !== "string")
    throw new TypeError(`${label} is invalid.`);
  return { currency: money.currency, minor: money.minor };
}
function nullableMoney(value: unknown, label: string): { currency: string; minor: string } | null {
  return value === null ? null : parseMoney(value, label);
}
function parseGoal(value: unknown) {
  const goal = object(value, "Goal");
  exact(goal, ["id", "label", "target", "targetOn", "priority", "source"], "Goal");
  return {
    id: goal.id,
    label: goal.label,
    target: parseMoney(goal.target, "Goal target"),
    targetOn: goal.targetOn,
    priority: goal.priority,
    source: goal.source,
  };
}
function parseReserve(value: unknown) {
  const reserve = object(value, "Reserve");
  exact(
    reserve,
    [
      "id",
      "label",
      "minimum",
      "target",
      "source",
      ...(Object.hasOwn(reserve, "targetBasis") ? ["targetBasis"] : []),
      ...(Object.hasOwn(reserve, "balanceEvidence") ? ["balanceEvidence"] : []),
    ],
    "Reserve",
  );
  let targetBasis: unknown;
  if (Object.hasOwn(reserve, "targetBasis")) {
    const basis = object(reserve.targetBasis, "Reserve target basis");
    exact(basis, ["kind", "months", "monthlySpending", "source"], "Reserve target basis");
    targetBasis = {
      kind: basis.kind,
      months: basis.months,
      monthlySpending: nullableMoney(basis.monthlySpending, "Essential monthly spending"),
      source: basis.source,
    };
  }
  let balanceEvidence: unknown;
  if (Object.hasOwn(reserve, "balanceEvidence")) {
    const evidence = object(reserve.balanceEvidence, "Reserve balance evidence");
    exact(evidence, ["amount", "asOfOn", "source"], "Reserve balance evidence");
    balanceEvidence = {
      amount: parseMoney(evidence.amount, "Reported reserve balance"),
      asOfOn: evidence.asOfOn,
      source: evidence.source,
    };
  }
  return {
    id: reserve.id,
    label: reserve.label,
    minimum: parseMoney(reserve.minimum, "Reserve minimum"),
    target: nullableMoney(reserve.target, "Reserve target"),
    source: reserve.source,
    ...(targetBasis === undefined ? {} : { targetBasis }),
    ...(balanceEvidence === undefined ? {} : { balanceEvidence }),
  };
}
function parseCoverage(value: unknown) {
  const coverage = object(value, "Coverage input");
  exact(
    coverage,
    [
      "goalId",
      "alreadyAllocatedToGoal",
      "protectedReserveShortfall",
      "allocationSource",
      "reserveSource",
    ],
    "Coverage input",
  );
  return {
    goalId: coverage.goalId,
    alreadyAllocatedToGoal: nullableMoney(coverage.alreadyAllocatedToGoal, "Goal allocation"),
    protectedReserveShortfall: nullableMoney(
      coverage.protectedReserveShortfall,
      "Reserve shortfall",
    ),
    allocationSource: coverage.allocationSource,
    reserveSource: coverage.reserveSource,
  };
}
