import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import {
  InvalidPaycheckReviewRequestError,
  parseCompletePaycheckReviewRequestInput,
  parseRebasePaycheckReviewStrategyRequestInput,
  parseConfigurePaycheckReviewRequestInput,
  parseSavePaycheckAttributionRequestInput,
} from "../domain/src/paycheck-review-validation.ts";
import { InvalidPayPeriodActivityError } from "../domain/src/pay-period-activity.ts";
import { CurrencyMismatchError } from "../domain/src/money.ts";
import {
  InvalidPaycheckReviewInputError,
  PaycheckReviewBlockedError,
  PaycheckReviewRevisionConflictError as DomainPaycheckReviewRevisionConflictError,
  PaycheckReviewShortfallError,
  PaycheckSavingsTreatmentRequiredError,
} from "../domain/src/paycheck-review.ts";
import {
  PaycheckReviewPlanRevisionConflictError,
  PaycheckReviewRequestConflictError,
  PaycheckReviewRevisionConflictError,
  PaycheckAttributionError,
  PaycheckAttributionRevisionConflictError,
  PaycheckAttributionRequestConflictError,
  PaycheckStrategyProposalConflictError,
} from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  PaycheckReviewAuthorizationError,
  type HouseholdPaycheckReviews,
  type PaycheckReviewServiceRequest,
} from "./paycheck-review-service.ts";

const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export type PaycheckReviewFateContext = Readonly<{ accessToken: string }>;

export type PaycheckReviewFateService = Readonly<{
  getReviews(request: PaycheckReviewServiceRequest): Promise<HouseholdPaycheckReviews>;
  configure(
    request: PaycheckReviewServiceRequest &
      ReturnType<typeof parseConfigurePaycheckReviewRequestInput>,
  ): Promise<HouseholdPaycheckReviews>;
  complete(
    request: PaycheckReviewServiceRequest &
      ReturnType<typeof parseCompletePaycheckReviewRequestInput>,
  ): Promise<HouseholdPaycheckReviews>;
  rebaseStrategy(
    request: PaycheckReviewServiceRequest &
      ReturnType<typeof parseRebasePaycheckReviewStrategyRequestInput>,
  ): Promise<HouseholdPaycheckReviews>;
  assignPayment(
    request: PaycheckReviewServiceRequest &
      ReturnType<typeof parseSavePaycheckAttributionRequestInput>,
  ): Promise<HouseholdPaycheckReviews>;
}>;

export type PaycheckReviewFateApiOptions = Readonly<{
  service: PaycheckReviewFateService;
  accessTokenFromRequest: (request: Request) => string;
}>;

export class PaycheckReviewFateInputError extends Error {
  override name = "PaycheckReviewFateInputError";
}

function parseArgs(value: unknown): Readonly<{ householdId: string }> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new PaycheckReviewFateInputError("paycheck review query args must be an object.");
  }
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).length !== 1 ||
    typeof record.householdId !== "string" ||
    !identifier.test(record.householdId)
  ) {
    throw new PaycheckReviewFateInputError(
      "paycheck review query args must contain only householdId.",
    );
  }
  return Object.freeze({ householdId: record.householdId });
}

function collectionRecord(result: HouseholdPaycheckReviews) {
  return Object.freeze({
    __typename: "HouseholdPaycheckReviews" as const,
    id: `paycheck-reviews:${result.householdId}`,
    householdId: result.householdId,
    role: result.role,
    currentPlan:
      result.currentPlan === null
        ? null
        : Object.freeze({
            setupRevision: result.currentPlan.setupRevision,
            sourceDraft: result.currentPlan.sourceDraft,
            strategy: result.currentPlan.strategy,
          }),
    pendingInbox: result.pendingInbox.map((item) =>
      Object.freeze({ ...item, amount: Object.freeze({ ...item.amount }) }),
    ),
    reviews: result.reviews.map((item) => Object.freeze({ ...item, review: item.review })),
    proposals: result.proposals.map((item) => Object.freeze({ ...item, proposal: item.proposal })),
    attributions: result.attributions.map((item) =>
      Object.freeze({
        ...item,
        splits: item.splits.map((split) =>
          Object.freeze({
            ...split,
            amount: Object.freeze({ ...split.amount }),
          }),
        ),
      }),
    ),
    activities: result.activities.map((item) =>
      Object.freeze({ ...item, activity: item.activity }),
    ),
    strategyPreviews: result.strategyPreviews.map((item) =>
      Object.freeze({ ...item, allocation: item.allocation ?? null }),
    ),
    activitySources: result.activitySources.map((source) => Object.freeze({ ...source })),
  });
}

async function asFateResult<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof FateRequestError) throw error;
    if (error instanceof AccessTokenVerificationError) {
      throw new FateRequestError(
        "UNAUTHORIZED",
        "A valid Cloudflare Access assertion is required.",
        { status: 401 },
      );
    }
    if (error instanceof PaycheckReviewAuthorizationError) {
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity is not permitted to access this household paycheck review.",
        { status: 403 },
      );
    }
    if (
      error instanceof PaycheckReviewRevisionConflictError ||
      error instanceof PaycheckReviewPlanRevisionConflictError ||
      error instanceof PaycheckReviewRequestConflictError ||
      error instanceof PaycheckAttributionRevisionConflictError ||
      error instanceof PaycheckAttributionRequestConflictError ||
      error instanceof PaycheckStrategyProposalConflictError ||
      error instanceof DomainPaycheckReviewRevisionConflictError
    ) {
      throw new FateRequestError("BAD_REQUEST", error.message, { status: 409 });
    }
    if (
      error instanceof PaycheckReviewFateInputError ||
      error instanceof InvalidPaycheckReviewRequestError ||
      error instanceof InvalidPaycheckReviewInputError ||
      error instanceof PaycheckReviewBlockedError ||
      error instanceof PaycheckReviewShortfallError ||
      error instanceof PaycheckSavingsTreatmentRequiredError ||
      error instanceof PaycheckAttributionError ||
      error instanceof CurrencyMismatchError ||
      error instanceof InvalidPayPeriodActivityError
    ) {
      throw new FateRequestError("VALIDATION_ERROR", "Paycheck review input is not valid.");
    }
    throw error;
  }
}

type NoEntitySources = Readonly<{
  registry: SourceRegistry<PaycheckReviewFateContext>;
  getSource: <Item extends Record<string, unknown>>() => never;
}>;

const noPaycheckReviewSources: NoEntitySources = Object.freeze({
  registry: new Map(),
  getSource() {
    throw new Error("Yacht Club paycheck review Fate does not expose source roots.");
  },
});

export function createPaycheckReviewFateApi(options: PaycheckReviewFateApiOptions) {
  const fate = createFateServer<PaycheckReviewFateContext>({
    context: ({ request }) =>
      Object.freeze({ accessToken: options.accessTokenFromRequest(request) }),
    queries: {
      paycheckReviews: {
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: PaycheckReviewFateContext;
          input: Readonly<{ args?: unknown }>;
        }>) => {
          const args = parseArgs(input.args);
          return asFateResult(async () =>
            collectionRecord(
              await options.service.getReviews({
                accessToken: ctx.accessToken,
                householdId: args.householdId,
              }),
            ),
          );
        },
        type: "HouseholdPaycheckReviews",
      },
    },
    mutations: {
      "paycheckReview.configure": {
        input: { parse: parseConfigurePaycheckReviewRequestInput },
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: PaycheckReviewFateContext;
          input: ReturnType<typeof parseConfigurePaycheckReviewRequestInput>;
        }>) =>
          asFateResult(async () =>
            collectionRecord(
              await options.service.configure({
                accessToken: ctx.accessToken,
                ...input,
              }),
            ),
          ),
        type: "HouseholdPaycheckReviews",
      },
      "paycheckReview.complete": {
        input: { parse: parseCompletePaycheckReviewRequestInput },
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: PaycheckReviewFateContext;
          input: ReturnType<typeof parseCompletePaycheckReviewRequestInput>;
        }>) =>
          asFateResult(async () =>
            collectionRecord(
              await options.service.complete({
                accessToken: ctx.accessToken,
                ...input,
              }),
            ),
          ),
        type: "HouseholdPaycheckReviews",
      },
      "paycheckReview.proposeStrategy": {
        input: { parse: parseRebasePaycheckReviewStrategyRequestInput },
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: PaycheckReviewFateContext;
          input: ReturnType<typeof parseRebasePaycheckReviewStrategyRequestInput>;
        }>) =>
          asFateResult(async () =>
            collectionRecord(
              await options.service.rebaseStrategy({
                accessToken: ctx.accessToken,
                ...input,
              }),
            ),
          ),
        type: "HouseholdPaycheckReviews",
      },
      "paycheckReview.assignPayment": {
        input: { parse: parseSavePaycheckAttributionRequestInput },
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: PaycheckReviewFateContext;
          input: ReturnType<typeof parseSavePaycheckAttributionRequestInput>;
        }>) =>
          asFateResult(async () =>
            collectionRecord(
              await options.service.assignPayment({
                accessToken: ctx.accessToken,
                ...input,
              }),
            ),
          ),
        type: "HouseholdPaycheckReviews",
      },
    },
    roots: {},
    sources: noPaycheckReviewSources,
  });
  return Object.freeze({ fate, handler: createFateFetchHandler(fate) });
}
