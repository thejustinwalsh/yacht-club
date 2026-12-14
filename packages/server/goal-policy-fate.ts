import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import { InvalidGoalPolicyError } from "../domain/src/goal-policy.ts";
import {
  GoalPolicyRequestConflictError,
  GoalPolicyPreparedReserveError,
  GoalPolicyRevisionConflictError,
} from "../storage/goal-policies.ts";
import { PreparedReserveReviewConflictError } from "../storage/prepared-reserve-reviews.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  GoalPolicyAuthorizationError,
  type createGoalPolicyService,
} from "./goal-policy-service.ts";

type Service = ReturnType<typeof createGoalPolicyService>;
type Context = { accessToken: string };
function householdArgs(value: unknown): { householdId: string } {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 1 ||
    !Object.hasOwn(value, "householdId")
  )
    throw new TypeError("Only householdId is accepted.");
  const id = (value as { householdId: unknown }).householdId;
  if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id))
    throw new TypeError("Invalid household identifier.");
  return { householdId: id };
}
function mutationInput(value: unknown): { householdId: string; policy: unknown } {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !Object.hasOwn(value, "householdId") ||
    !Object.hasOwn(value, "policy")
  )
    throw new TypeError("Invalid goal policy request.");
  const request = value as { householdId: unknown; policy: unknown };
  return { ...householdArgs({ householdId: request.householdId }), policy: request.policy };
}
function stageMutationInput(value: unknown): { householdId: string; input: unknown } {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 4 ||
    !["householdId", "expectedStageId", "draft", "requestId"].every((key) =>
      Object.hasOwn(value, key),
    )
  )
    throw new TypeError("Invalid prepared reserve request.");
  const request = value as Record<string, unknown>;
  return {
    ...householdArgs({ householdId: request.householdId }),
    input: {
      expectedStageId: request.expectedStageId,
      draft: request.draft,
      requestId: request.requestId,
    },
  };
}
async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AccessTokenVerificationError)
      throw new FateRequestError("UNAUTHORIZED", "A valid Access assertion is required.", {
        status: 401,
      });
    if (error instanceof GoalPolicyAuthorizationError)
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity cannot perform this goal policy action.",
        { status: 403 },
      );
    if (
      error instanceof GoalPolicyRequestConflictError ||
      error instanceof GoalPolicyRevisionConflictError ||
      error instanceof GoalPolicyPreparedReserveError ||
      error instanceof PreparedReserveReviewConflictError
    )
      throw new FateRequestError(
        "BAD_REQUEST",
        "The goals changed. Reload the saved revision before trying again.",
        { status: 409 },
      );
    if (
      error instanceof InvalidGoalPolicyError ||
      error instanceof TypeError ||
      error instanceof RangeError
    )
      throw new FateRequestError(
        "VALIDATION_ERROR",
        "Check the goals, reserves, and their evidence.",
      );
    throw error;
  }
}
function record(result: Awaited<ReturnType<Service["getSnapshot"]>>) {
  return {
    __typename: "HouseholdGoalPolicy" as const,
    id: `goal-policy:${result.householdId}`,
    ...result,
  };
}
export function createGoalPolicyFateApi(options: {
  service: Service;
  accessTokenFromRequest(request: Request): string;
}) {
  const sources: {
    registry: SourceRegistry<Context>;
    getSource: <_Item extends Record<string, unknown>>() => never;
  } = {
    registry: new Map(),
    getSource() {
      throw new Error("Goal policies are not public roots.");
    },
  };
  const fate = createFateServer<Context>({
    context: ({ request }) => ({ accessToken: options.accessTokenFromRequest(request) }),
    queries: {
      goalPolicy: {
        type: "HouseholdGoalPolicy",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          guarded(async () =>
            record(
              await options.service.getSnapshot({
                accessToken: ctx.accessToken,
                ...householdArgs(input.args),
              }),
            ),
          ),
      },
    },
    mutations: {
      "goalPolicy.save": {
        type: "HouseholdGoalPolicy",
        input: { parse: mutationInput },
        resolve: ({ ctx, input }: { ctx: Context; input: ReturnType<typeof mutationInput> }) =>
          guarded(async () => {
            const request = { accessToken: ctx.accessToken, householdId: input.householdId };
            await options.service.save({ ...request, input: input.policy });
            return record(await options.service.getSnapshot(request));
          }),
      },
      "goalPolicy.stageReserve": {
        type: "HouseholdGoalPolicy",
        input: { parse: stageMutationInput },
        resolve: ({ ctx, input }: { ctx: Context; input: ReturnType<typeof stageMutationInput> }) =>
          guarded(async () => {
            const request = { accessToken: ctx.accessToken, householdId: input.householdId };
            await options.service.stageReserve({ ...request, input: input.input });
            return record(await options.service.getSnapshot(request));
          }),
      },
    },
    roots: {},
    sources,
  });
  return { fate, handler: createFateFetchHandler(fate) };
}
