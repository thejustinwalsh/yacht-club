import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import { InvalidHouseholdStrategyError } from "../domain/src/household-strategy.ts";
import { reportRequestFailure } from "./request-diagnostics.ts";
import {
  HouseholdStrategyRequestConflictError,
  HouseholdStrategyRevisionConflictError,
} from "../storage/household-strategy.ts";
import { PreparedBudgetReviewConflictError } from "../storage/prepared-budget-reviews.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  HouseholdStrategyAuthorizationError,
  type createHouseholdStrategyService,
} from "./household-strategy-service.ts";

type Service = ReturnType<typeof createHouseholdStrategyService>;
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
function mutationInput(value: unknown): {
  householdId: string;
  strategy: unknown;
  preparedBudgetId?: string;
} {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (Object.keys(value).length !== 2 && Object.keys(value).length !== 3) ||
    !Object.hasOwn(value, "householdId") ||
    !Object.hasOwn(value, "strategy") ||
    (Object.keys(value).length === 3 && !Object.hasOwn(value, "preparedBudgetId"))
  )
    throw new TypeError("Invalid household strategy request.");
  const request = value as { householdId: unknown; strategy: unknown; preparedBudgetId?: unknown };
  if (
    request.preparedBudgetId !== undefined &&
    (typeof request.preparedBudgetId !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(request.preparedBudgetId))
  )
    throw new TypeError("Invalid prepared budget review identifier.");
  return {
    ...householdArgs({ householdId: request.householdId }),
    strategy: request.strategy,
    ...(request.preparedBudgetId === undefined
      ? {}
      : { preparedBudgetId: request.preparedBudgetId }),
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
    if (error instanceof HouseholdStrategyAuthorizationError)
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity cannot perform this household strategy action.",
        { status: 403 },
      );
    if (
      error instanceof HouseholdStrategyRequestConflictError ||
      error instanceof HouseholdStrategyRevisionConflictError ||
      error instanceof PreparedBudgetReviewConflictError
    )
      throw new FateRequestError(
        "BAD_REQUEST",
        "The strategy changed. Reload the saved revision before trying again.",
        { status: 409 },
      );
    if (
      error instanceof InvalidHouseholdStrategyError ||
      error instanceof TypeError ||
      error instanceof RangeError
    )
      throw new FateRequestError(
        "VALIDATION_ERROR",
        "Check the strategy allocations and their references.",
      );
    reportRequestFailure("budget", error);
    throw error;
  }
}
function record(result: Awaited<ReturnType<Service["getSnapshot"]>>) {
  return {
    __typename: "HouseholdStrategy" as const,
    id: `household-strategy:${result.householdId}`,
    ...result,
  };
}
export function createHouseholdStrategyFateApi(options: {
  service: Service;
  accessTokenFromRequest(request: Request): string;
}) {
  const sources: {
    registry: SourceRegistry<Context>;
    getSource: <_Item extends Record<string, unknown>>() => never;
  } = {
    registry: new Map(),
    getSource() {
      const error = new Error("Household strategies are not public roots.");
      reportRequestFailure("budget", error);
      throw error;
    },
  };
  const fate = createFateServer<Context>({
    context: ({ request }) => ({ accessToken: options.accessTokenFromRequest(request) }),
    queries: {
      householdStrategy: {
        type: "HouseholdStrategy",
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
      "householdStrategy.save": {
        type: "HouseholdStrategy",
        input: { parse: mutationInput },
        resolve: ({ ctx, input }: { ctx: Context; input: ReturnType<typeof mutationInput> }) =>
          guarded(async () => {
            const request = { accessToken: ctx.accessToken, householdId: input.householdId };
            await options.service.save({
              ...request,
              input: input.strategy,
              ...(input.preparedBudgetId === undefined
                ? {}
                : { preparedBudgetId: input.preparedBudgetId }),
            });
            return record(await options.service.getSnapshot(request));
          }),
      },
    },
    roots: {},
    sources,
  });
  return { fate, handler: createFateFetchHandler(fate) };
}
