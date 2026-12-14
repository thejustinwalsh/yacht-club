import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import { InvalidMonthEndReviewError } from "../domain/src/month-end-review.ts";
import {
  MonthEndReviewRequestConflictError,
  MonthEndReviewRevisionConflictError,
} from "../storage/month-end-reviews.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  MonthEndReviewAuthorizationError,
  MonthEndReviewContextError,
  MonthEndReviewStalePolicyError,
  type createMonthEndReviewService,
} from "./month-end-review-service.ts";
type Service = ReturnType<typeof createMonthEndReviewService>;
type Context = { accessToken: string };
function args(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !("householdId" in value) ||
    !("month" in value) ||
    typeof value.householdId !== "string" ||
    typeof value.month !== "string"
  )
    throw new TypeError("Household and month are required.");
  return { householdId: value.householdId, month: value.month };
}
function mutationInput(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !("householdId" in value) ||
    !("review" in value) ||
    typeof value.householdId !== "string"
  )
    throw new TypeError("Household and review are required.");
  return { householdId: value.householdId, review: value.review };
}
async function guarded<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AccessTokenVerificationError)
      throw new FateRequestError("UNAUTHORIZED", "Sign in to review the month.", { status: 401 });
    if (error instanceof MonthEndReviewAuthorizationError)
      throw new FateRequestError(
        "FORBIDDEN",
        "Household owner access is required to save a review.",
        { status: 403 },
      );
    if (
      error instanceof MonthEndReviewStalePolicyError ||
      error instanceof MonthEndReviewRequestConflictError ||
      error instanceof MonthEndReviewRevisionConflictError
    )
      throw new FateRequestError(
        "BAD_REQUEST",
        "The review or policy changed. Reload before saving.",
        { status: 409 },
      );
    if (
      error instanceof MonthEndReviewContextError ||
      error instanceof InvalidMonthEndReviewError ||
      error instanceof TypeError ||
      error instanceof RangeError
    )
      throw new FateRequestError("VALIDATION_ERROR", error.message);
    throw error;
  }
}
function record(householdId: string, month: string, result: Awaited<ReturnType<Service["get"]>>) {
  return {
    ...result,
    __typename: "HouseholdMonthEndReview",
    id: `month-end:${householdId}:${month}`,
    householdId,
    month,
  };
}
export function createMonthEndReviewFateApi(options: {
  service: Service;
  accessTokenFromRequest(request: Request): string;
}) {
  const sources: {
    registry: SourceRegistry<Context>;
    getSource: <_Item extends Record<string, unknown>>() => never;
  } = {
    registry: new Map(),
    getSource() {
      throw new Error("Monthly reviews are not public roots.");
    },
  };
  const fate = createFateServer<Context>({
    context: ({ request }) => ({ accessToken: options.accessTokenFromRequest(request) }),
    queries: {
      latestMonthEndReview: {
        type: "LatestMonthEndReview",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          guarded(async () => {
            const value = input.args;
            if (
              !value ||
              typeof value !== "object" ||
              Array.isArray(value) ||
              Object.keys(value).length !== 1 ||
              !("householdId" in value) ||
              typeof value.householdId !== "string"
            )
              throw new TypeError("Household is required.");
            const book = await options.service.getLatest({
              householdId: value.householdId,
              accessToken: ctx.accessToken,
            });
            return {
              ...book,
              __typename: "LatestMonthEndReview",
              id: `latest-month-end:${book.householdId}`,
            };
          }),
      },
      monthEndReview: {
        type: "HouseholdMonthEndReview",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          guarded(async () => {
            const scope = args(input.args);
            return record(
              scope.householdId,
              scope.month,
              await options.service.get(
                { householdId: scope.householdId, accessToken: ctx.accessToken },
                scope.month,
              ),
            );
          }),
      },
    },
    mutations: {
      "monthEndReview.save": {
        type: "HouseholdMonthEndReview",
        input: { parse: mutationInput },
        resolve: ({ ctx, input }: { ctx: Context; input: ReturnType<typeof mutationInput> }) =>
          guarded(async () => {
            const scope = { householdId: input.householdId, accessToken: ctx.accessToken };
            const result = await options.service.save({ ...scope, input: input.review });
            return record(scope.householdId, result.record.month, {
              ...(await options.service.get(scope, result.record.month)),
              record: result.record,
              result: result.record.result,
            });
          }),
      },
    },
    roots: {},
    sources,
  });
  return { fate, handler: createFateFetchHandler(fate) };
}
