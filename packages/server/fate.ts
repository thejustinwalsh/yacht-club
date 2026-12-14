import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import { parseSetupDraft } from "../domain/src/setup-validation.ts";
import { reportRequestFailure } from "./request-diagnostics.ts";
import { InvalidSetupInputError, type SetupDraftDto } from "../domain/src/setup.ts";
import { CurrencyMismatchError, InvalidMoneyDtoError } from "../domain/src/money.ts";
import {
  SetupCompletionIncompleteError,
  SetupDraftRevisionConflictError,
} from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  SetupAuthorizationError,
  SetupAccountsRequiredError,
  SetupObservedBalanceConflictError,
  SetupObservedBalanceUnavailableError,
  type AdoptObservedBalanceRequest,
  type AuthorizedHouseholdPlan,
  type AuthorizedSetup,
  type SetupServiceRequest,
  type DiscardPreparedBudgetRequest,
} from "./setup-service.ts";
import {
  parsePreparedBudgetImportDraft,
  type PreparedBudgetStageUpdate,
} from "../domain/src/household-draft-preparation.ts";
import { PreparedBudgetReviewConflictError } from "../storage/prepared-budget-reviews.ts";

const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export type SetupFateContext = Readonly<{ accessToken: string }>;

export type SetupFateService = Readonly<{
  getSetup(request: SetupServiceRequest): Promise<AuthorizedSetup>;
  saveSetup(
    request: SetupServiceRequest &
      Readonly<{
        expectedRevision: number;
        draft: SetupDraftDto;
        requestId?: string;
        preparedBudgetUpdate?: PreparedBudgetStageUpdate;
      }>,
  ): Promise<AuthorizedSetup & Readonly<{ replayed: boolean }>>;
  discardPreparedBudgetReview(request: DiscardPreparedBudgetRequest): Promise<AuthorizedSetup>;
  completeSetup(
    request: SetupServiceRequest & Readonly<{ expectedRevision: number }>,
  ): Promise<AuthorizedSetup & Readonly<{ replayed: boolean }>>;
  adoptObservedBalance(
    request: AdoptObservedBalanceRequest,
  ): Promise<AuthorizedSetup & Readonly<{ replayed: boolean }>>;
  getPlan(request: SetupServiceRequest): Promise<AuthorizedHouseholdPlan>;
}>;

export type SetupFateApiOptions = Readonly<{
  service: SetupFateService;
  /** Extracts a transport assertion only; `service` verifies it on every call. */
  accessTokenFromRequest: (request: Request) => string;
}>;

export class SetupFateInputError extends Error {
  override name = "SetupFateInputError";
}

type JsonRecord = Record<string, unknown>;

function record(value: unknown, label: string): JsonRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new SetupFateInputError(`${label} must be an object.`);
  }
  return value as JsonRecord;
}

function exactKeys(value: JsonRecord, keys: readonly string[], label: string): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key))
      throw new SetupFateInputError(`${label} contains unsupported field ${key}.`);
  }
}

function boundedIdentifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !identifier.test(value)) {
    throw new SetupFateInputError(`${label} must be a 1–128 character identifier.`);
  }
  return value;
}

function expectedRevision(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new SetupFateInputError("expectedRevision must be a non-negative safe integer.");
  }
  return value;
}

function parseSetupArgs(value: unknown): Readonly<{ householdId: string }> {
  const input = record(value, "setup query args");
  exactKeys(input, ["householdId"], "setup query args");
  return Object.freeze({ householdId: boundedIdentifier(input.householdId, "householdId") });
}

export function parseSaveSetupInput(value: unknown): Readonly<{
  householdId: string;
  expectedRevision: number;
  draft: SetupDraftDto;
  requestId?: string;
  preparedBudgetUpdate?: PreparedBudgetStageUpdate;
}> {
  const input = record(value, "save setup input");
  exactKeys(
    input,
    ["householdId", "expectedRevision", "draft", "requestId", "preparedBudgetUpdate"],
    "save setup input",
  );
  if (input.requestId !== undefined) boundedIdentifier(input.requestId, "requestId");
  let preparedBudgetUpdate: PreparedBudgetStageUpdate | undefined;
  if (input.preparedBudgetUpdate !== undefined) {
    const update = record(input.preparedBudgetUpdate, "preparedBudgetUpdate");
    exactKeys(update, ["expectedStageId", "budget"], "preparedBudgetUpdate");
    const expectedStageId =
      update.expectedStageId === null
        ? null
        : boundedIdentifier(update.expectedStageId, "expectedStageId");
    const budget = update.budget === null ? null : parsePreparedBudgetImportDraft(update.budget);
    preparedBudgetUpdate = Object.freeze({ expectedStageId, budget });
  }
  return Object.freeze({
    householdId: boundedIdentifier(input.householdId, "householdId"),
    expectedRevision: expectedRevision(input.expectedRevision),
    draft: parseSetupDraft(input.draft),
    ...(input.requestId === undefined ? {} : { requestId: input.requestId as string }),
    ...(preparedBudgetUpdate === undefined ? {} : { preparedBudgetUpdate }),
  });
}

export function parseDiscardPreparedBudgetInput(
  value: unknown,
): Omit<DiscardPreparedBudgetRequest, "accessToken"> {
  const input = record(value, "discard prepared budget input");
  exactKeys(
    input,
    ["householdId", "expectedStageId", "requestId"],
    "discard prepared budget input",
  );
  return Object.freeze({
    householdId: boundedIdentifier(input.householdId, "householdId"),
    expectedStageId: boundedIdentifier(input.expectedStageId, "expectedStageId"),
    requestId: boundedIdentifier(input.requestId, "requestId"),
  });
}

export function parseCompleteSetupInput(
  value: unknown,
): Readonly<{ householdId: string; expectedRevision: number }> {
  const input = record(value, "complete setup input");
  exactKeys(input, ["householdId", "expectedRevision"], "complete setup input");
  const parsedRevision = expectedRevision(input.expectedRevision);
  if (parsedRevision < 1)
    throw new SetupFateInputError("expectedRevision must name an existing setup draft.");
  return Object.freeze({
    householdId: boundedIdentifier(input.householdId, "householdId"),
    expectedRevision: parsedRevision,
  });
}

export function parseAdoptObservedBalanceInput(
  value: unknown,
): Omit<AdoptObservedBalanceRequest, "accessToken"> {
  const input = record(value, "adopt observed balance input");
  exactKeys(
    input,
    [
      "householdId",
      "expectedRevision",
      "requestId",
      "accountId",
      "balanceKind",
      "expectedSnapshotId",
    ],
    "adopt observed balance input",
  );
  if (input.balanceKind !== "available-balance" && input.balanceKind !== "balance")
    throw new SetupFateInputError("balanceKind must be available-balance or balance.");
  return Object.freeze({
    householdId: boundedIdentifier(input.householdId, "householdId"),
    expectedRevision: expectedRevision(input.expectedRevision),
    requestId: boundedIdentifier(input.requestId, "requestId"),
    accountId: boundedIdentifier(input.accountId, "accountId"),
    balanceKind: input.balanceKind,
    expectedSnapshotId: boundedIdentifier(input.expectedSnapshotId, "expectedSnapshotId"),
  });
}

/**
 * This output is the complete Fate allowlist. It is built from a scoped service
 * result, never passed through from storage or shaped by client selections.
 */
function setupRecord(result: AuthorizedSetup & Readonly<{ replayed?: boolean }>) {
  return Object.freeze({
    __typename: "SetupDraft" as const,
    id: `setup:${result.householdId}`,
    householdId: result.householdId,
    role: result.role,
    revision: result.revision,
    draft: result.draft,
    completion: result.completion,
    observedBalanceCandidates: result.observedBalanceCandidates ?? [],
    preparedBudgetReview: result.preparedBudgetReview ?? null,
    // A selected field must always be present: otherwise Fate attempts an
    // unsupported by-id fetch to fill the normalized record.
    replayed: result.replayed ?? false,
  });
}

function householdPlanRecord(result: AuthorizedHouseholdPlan) {
  return Object.freeze({
    __typename: "HouseholdPlan" as const,
    id: `plan:${result.householdId}`,
    householdId: result.householdId,
    role: result.role,
    plan: result.plan,
    currentAllocation: result.currentAllocation ?? null,
    providerDataHealth: result.providerDataHealth ?? null,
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
    if (error instanceof SetupAuthorizationError) {
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity is not permitted to access this household.",
        { status: 403 },
      );
    }
    if (error instanceof PreparedBudgetReviewConflictError) {
      throw new FateRequestError("BAD_REQUEST", error.message, {
        status: 409,
        issues: { kind: "prepared-budget-review-changed" },
      });
    }
    if (error instanceof SetupObservedBalanceConflictError) {
      throw new FateRequestError("BAD_REQUEST", error.message, {
        status: 409,
        issues: { kind: "observed-balance-changed" },
      });
    }
    if (error instanceof SetupObservedBalanceUnavailableError) {
      throw new FateRequestError("VALIDATION_ERROR", error.message, {
        issues: { kind: "observed-balance-unavailable" },
      });
    }
    if (error instanceof SetupDraftRevisionConflictError) {
      throw new FateRequestError(
        "BAD_REQUEST",
        "Setup changed elsewhere. Refresh before saving again.",
        {
          status: 409,
          issues: {
            actualRevision: error.actualRevision,
            expectedRevision: error.expectedRevision,
            kind: "stale-revision",
          },
        },
      );
    }
    if (error instanceof SetupCompletionIncompleteError) {
      throw new FateRequestError("VALIDATION_ERROR", "Setup cannot be completed yet.", {
        issues: { kind: "incomplete-setup", missing: error.missing },
      });
    }
    if (error instanceof SetupAccountsRequiredError) {
      throw new FateRequestError("VALIDATION_ERROR", "Add an account before completing setup.", {
        issues: { kind: "accounts-required" },
      });
    }
    if (
      error instanceof InvalidSetupInputError ||
      error instanceof CurrencyMismatchError ||
      error instanceof InvalidMoneyDtoError
    ) {
      throw new FateRequestError("VALIDATION_ERROR", "Setup draft is not valid.");
    }
    reportRequestFailure("setup", error);
    throw error;
  }
}

// There are intentionally no data-view roots in this first setup slice. Fate
// still requires a source resolver, which cannot resolve arbitrary sources.
type NoEntitySources = Readonly<{
  registry: SourceRegistry<SetupFateContext>;
  /** No source can exist because this API has only custom, scoped procedures. */
  getSource: <_Item extends Record<string, unknown>>() => never;
}>;

const noSetupSources: NoEntitySources = Object.freeze({
  registry: new Map(),
  getSource() {
    const error = new Error("Yacht Club setup Fate does not expose source roots.");
    reportRequestFailure("setup", error);
    throw error;
  },
});

/**
 * Creates request-bound native Fate handlers without opening storage or reading
 * runtime configuration during module evaluation.
 */
export function createSetupFateApi(options: SetupFateApiOptions) {
  const fate = createFateServer<SetupFateContext>({
    context: ({ request }) =>
      Object.freeze({ accessToken: options.accessTokenFromRequest(request) }),
    queries: {
      setup: {
        resolve: async ({
          ctx,
          input,
        }: Readonly<{ ctx: SetupFateContext; input: Readonly<{ args?: unknown }> }>) => {
          const args = parseSetupArgs(input.args);
          return asFateResult(async () =>
            setupRecord(
              await options.service.getSetup({
                accessToken: ctx.accessToken,
                householdId: args.householdId,
              }),
            ),
          );
        },
        type: "SetupDraft",
      },
      householdPlan: {
        resolve: async ({
          ctx,
          input,
        }: Readonly<{ ctx: SetupFateContext; input: Readonly<{ args?: unknown }> }>) => {
          const args = parseSetupArgs(input.args);
          return asFateResult(async () =>
            householdPlanRecord(
              await options.service.getPlan({
                accessToken: ctx.accessToken,
                householdId: args.householdId,
              }),
            ),
          );
        },
        type: "HouseholdPlan",
      },
    },
    mutations: {
      "setup.save": {
        input: { parse: parseSaveSetupInput },
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: SetupFateContext;
          input: ReturnType<typeof parseSaveSetupInput>;
        }>) =>
          asFateResult(async () =>
            setupRecord(
              await options.service.saveSetup({
                accessToken: ctx.accessToken,
                householdId: input.householdId,
                expectedRevision: input.expectedRevision,
                draft: input.draft,
                requestId: input.requestId,
                preparedBudgetUpdate: input.preparedBudgetUpdate,
              }),
            ),
          ),
        type: "SetupDraft",
      },
      "setup.complete": {
        input: { parse: parseCompleteSetupInput },
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: SetupFateContext;
          input: ReturnType<typeof parseCompleteSetupInput>;
        }>) =>
          asFateResult(async () =>
            setupRecord(
              await options.service.completeSetup({
                accessToken: ctx.accessToken,
                householdId: input.householdId,
                expectedRevision: input.expectedRevision,
              }),
            ),
          ),
        type: "SetupDraft",
      },
      "setup.discard-prepared-budget": {
        input: { parse: parseDiscardPreparedBudgetInput },
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: SetupFateContext;
          input: ReturnType<typeof parseDiscardPreparedBudgetInput>;
        }>) =>
          asFateResult(async () =>
            setupRecord(
              await options.service.discardPreparedBudgetReview({
                accessToken: ctx.accessToken,
                ...input,
              }),
            ),
          ),
        type: "SetupDraft",
      },
      "setup.adopt-observed-balance": {
        input: { parse: parseAdoptObservedBalanceInput },
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: SetupFateContext;
          input: ReturnType<typeof parseAdoptObservedBalanceInput>;
        }>) =>
          asFateResult(async () =>
            setupRecord(
              await options.service.adoptObservedBalance({
                accessToken: ctx.accessToken,
                ...input,
              }),
            ),
          ),
        type: "SetupDraft",
      },
    },
    roots: {},
    sources: noSetupSources,
  });
  return Object.freeze({ fate, handler: createFateFetchHandler(fate) });
}

/** A static empty root map for clients that inspect the module without runtime services. */
export const Root = Object.freeze({});
