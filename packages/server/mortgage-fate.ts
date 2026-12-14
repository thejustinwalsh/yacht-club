import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import {
  InvalidMortgageStatementRequestError,
  parseSaveMortgageStatementRequest,
} from "../domain/src/mortgage-statement.ts";
import {
  InvalidMortgageTermsRequestError,
  parseSaveMortgageTermsRequest,
} from "../domain/src/mortgage-terms.ts";
import {
  MortgageStatementRequestConflictError,
  MortgageStatementPlanRevisionConflictError,
  MortgageStatementRevisionConflictError,
  MortgageTermsRequestConflictError,
  MortgageTermsRevisionConflictError,
  MortgageTermsStatementConflictError,
} from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  parseMortgagePayoffRequest,
  isSavedStrategyMortgagePayoffRequest,
  InvalidMortgagePayoffRequestError,
} from "../domain/src/mortgage-payoff-request.ts";
import {
  MortgageAuthorizationError,
  MortgageEvidenceReadError,
  MortgageScenarioRevisionConflictError,
  type createMortgageService,
  type HouseholdMortgageBook,
} from "./mortgage-service.ts";
import type { LedgerFateService } from "./ledger-fate.ts";
import type { SetupFateService } from "./fate.ts";
import { LedgerAuthorizationError } from "./ledger-service.ts";
import { SetupAuthorizationError } from "./setup-service.ts";

type Context = Readonly<{ accessToken: string }>;
type Service = ReturnType<typeof createMortgageService>;

function householdArgs(input: unknown): { householdId: string } {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== 1 ||
    !Object.hasOwn(input, "householdId")
  ) {
    throw new InvalidMortgageStatementRequestError("Only householdId is accepted.");
  }
  const householdId = (input as { householdId: unknown }).householdId;
  if (typeof householdId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(householdId)) {
    throw new InvalidMortgageStatementRequestError("Invalid household identifier.");
  }
  return { householdId };
}

function record(book: HouseholdMortgageBook) {
  return {
    __typename: "HouseholdMortgages" as const,
    id: `mortgages:${book.householdId}`,
    ...book,
  };
}

async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AccessTokenVerificationError) {
      throw new FateRequestError(
        "UNAUTHORIZED",
        "A valid Cloudflare Access assertion is required.",
        { status: 401 },
      );
    }
    if (error instanceof MortgageAuthorizationError) {
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity cannot access these mortgage statements.",
        { status: 403 },
      );
    }
    if (error instanceof MortgageEvidenceReadError) {
      throw new FateRequestError(
        "INTERNAL_ERROR",
        "Saved mortgage evidence could not be read. Reload the Plan and try again.",
        { status: 500 },
      );
    }
    if (error instanceof LedgerAuthorizationError || error instanceof SetupAuthorizationError) {
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity cannot access these household records.",
        { status: 403 },
      );
    }
    if (
      error instanceof MortgageStatementRevisionConflictError ||
      error instanceof MortgageStatementPlanRevisionConflictError ||
      error instanceof MortgageStatementRequestConflictError ||
      error instanceof MortgageTermsRevisionConflictError ||
      error instanceof MortgageTermsRequestConflictError ||
      error instanceof MortgageTermsStatementConflictError ||
      error instanceof MortgageScenarioRevisionConflictError
    ) {
      throw new FateRequestError(
        "BAD_REQUEST",
        "The mortgage evidence conflicts with the current plan, statement, or an earlier save. Reload before trying again.",
        { status: 409 },
      );
    }
    if (
      error instanceof InvalidMortgageStatementRequestError ||
      error instanceof InvalidMortgageTermsRequestError ||
      error instanceof InvalidMortgagePayoffRequestError
    ) {
      throw new FateRequestError(
        "VALIDATION_ERROR",
        "Mortgage evidence is invalid or does not match the household plan.",
      );
    }
    throw error;
  }
}

function result(operation: () => Promise<HouseholdMortgageBook>) {
  return guarded(async () => record(await operation()));
}

export function createMortgageFateApi(options: {
  service: Service;
  ledgerService?: LedgerFateService;
  setupService?: SetupFateService;
  accessTokenFromRequest(request: Request): string;
}) {
  const sources: {
    registry: SourceRegistry<Context>;
    getSource: <Item extends Record<string, unknown>>() => never;
  } = {
    registry: new Map(),
    getSource() {
      throw new Error("Mortgage sources are not public roots.");
    },
  };
  const fate = createFateServer<Context>({
    context: ({ request }) => ({
      accessToken: options.accessTokenFromRequest(request),
    }),
    queries: {
      mortgagePayoff: {
        type: "MortgagePayoffScenario",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          guarded(async () => {
            const args = parseMortgagePayoffRequest(input.args);
            const scenario = await options.service.comparePayoff({
              accessToken: ctx.accessToken,
              householdId: args.householdId,
              input: args,
            });
            return {
              __typename: "MortgagePayoffScenario" as const,
              id: JSON.stringify([
                args.householdId,
                args.mortgageId,
                args.statementRevision,
                args.termsRevision,
                isSavedStrategyMortgagePayoffRequest(args)
                  ? args.strategyRevision
                  : args.extraMonthlyPrincipal,
                scenario.asOfOn,
              ]),
              ...scenario,
            };
          }),
      },
      mortgages: {
        type: "HouseholdMortgages",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          result(() =>
            options.service.getBook({
              ...householdArgs(input.args),
              accessToken: ctx.accessToken,
            }),
          ),
      },
      ledger: {
        type: "HouseholdLedger",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          guarded(async () => {
            if (!options.ledgerService) throw new Error("Household ledger root is unavailable.");
            const args = householdArgs(input.args);
            return {
              __typename: "HouseholdLedger" as const,
              id: `ledger:${args.householdId}`,
              ...(await options.ledgerService.getLedger({
                accessToken: ctx.accessToken,
                householdId: args.householdId,
              })),
            };
          }),
      },
      householdPlan: {
        type: "HouseholdPlan",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          guarded(async () => {
            if (!options.setupService) throw new Error("Household plan root is unavailable.");
            const args = householdArgs(input.args);
            return {
              __typename: "HouseholdPlan" as const,
              id: `plan:${args.householdId}`,
              ...(await options.setupService.getPlan({
                accessToken: ctx.accessToken,
                householdId: args.householdId,
              })),
            };
          }),
      },
    },
    mutations: {
      "mortgage.saveStatement": {
        type: "HouseholdMortgages",
        input: { parse: parseSaveMortgageStatementRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseSaveMortgageStatementRequest>;
        }) =>
          result(() =>
            options.service.saveStatement({
              accessToken: ctx.accessToken,
              householdId: input.householdId,
              input,
            }),
          ),
      },
      "mortgage.saveTerms": {
        type: "HouseholdMortgages",
        input: { parse: parseSaveMortgageTermsRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseSaveMortgageTermsRequest>;
        }) =>
          result(() =>
            options.service.saveTerms({
              accessToken: ctx.accessToken,
              householdId: input.householdId,
              input,
            }),
          ),
      },
    },
    roots: {},
    sources,
  });
  return { fate, handler: createFateFetchHandler(fate) };
}
