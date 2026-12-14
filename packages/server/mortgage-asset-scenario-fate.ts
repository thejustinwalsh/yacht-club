import { MortgageAuthorizationError } from "./mortgage-service.ts";
import { TaxAssumptionsAuthorizationError } from "./tax-assumptions-service.ts";
import { InvestmentAuthorizationError } from "./investment-service.ts";
import type { createMortgageAssetScenarioApplication } from "./mortgage-asset-scenario-application.ts";
import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import {
  InvalidMortgageAssetScenarioInputError,
  parseSaveMortgageAssetScenarioRequest,
} from "../domain/src/mortgage-asset-scenario-input.ts";
import {
  MortgageAssetScenarioRequestConflictError,
  MortgageAssetScenarioRevisionConflictError,
} from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  MortgageAssetScenarioAuthorizationError,
  type createMortgageAssetScenarioService,
} from "./mortgage-asset-scenario-service.ts";

type Context = { accessToken: string };
type Service = ReturnType<typeof createMortgageAssetScenarioService>;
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
async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AccessTokenVerificationError)
      throw new FateRequestError("UNAUTHORIZED", "A valid Access assertion is required.", {
        status: 401,
      });
    if (
      error instanceof MortgageAssetScenarioAuthorizationError ||
      error instanceof MortgageAuthorizationError ||
      error instanceof TaxAssumptionsAuthorizationError ||
      error instanceof InvestmentAuthorizationError
    )
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity cannot perform this scenario action.",
        { status: 403 },
      );
    if (
      error instanceof MortgageAssetScenarioRequestConflictError ||
      error instanceof MortgageAssetScenarioRevisionConflictError
    )
      throw new FateRequestError(
        "BAD_REQUEST",
        "The scenario conflicts with saved evidence. Reload before trying again.",
        { status: 409 },
      );
    if (
      error instanceof InvalidMortgageAssetScenarioInputError ||
      error instanceof TypeError ||
      error instanceof RangeError
    )
      throw new FateRequestError(
        "VALIDATION_ERROR",
        "Scenario inputs or their evidence references are invalid.",
      );
    throw error;
  }
}
function record(book: Awaited<ReturnType<Service["getBook"]>>) {
  return {
    __typename: "HouseholdMortgageAssetScenario" as const,
    id: `mortgage-asset-scenario:${book.householdId}`,
    ...book,
  };
}
export function createMortgageAssetScenarioFateApi(options: {
  service: Service;
  application?: ReturnType<typeof createMortgageAssetScenarioApplication>;
  accessTokenFromRequest(request: Request): string;
}) {
  const sources: {
    registry: SourceRegistry<Context>;
    getSource: <_Item extends Record<string, unknown>>() => never;
  } = {
    registry: new Map(),
    getSource() {
      throw new Error("Mortgage asset scenarios are not public roots.");
    },
  };
  const fate = createFateServer<Context>({
    context: ({ request }) => ({
      accessToken: options.accessTokenFromRequest(request),
    }),
    queries: {
      ...(options.application
        ? {
            mortgageAssetScenarioProjection: {
              type: "MortgageAssetScenarioEvaluation",
              resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
                guarded(async () => {
                  const args = input.args as Record<string, unknown> | null;
                  if (
                    !args ||
                    typeof args !== "object" ||
                    Array.isArray(args) ||
                    Object.keys(args).length !== 3 ||
                    !Number.isSafeInteger(args.revision) ||
                    (args.revision as number) < 1 ||
                    typeof args.scenarioId !== "string" ||
                    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(args.scenarioId)
                  )
                    throw new TypeError("Invalid scenario projection arguments.");
                  const { householdId } = householdArgs({ householdId: args.householdId });
                  const revision = args.revision as number;
                  const scenarioId = args.scenarioId;
                  const evaluation = await options.application!.evaluate({
                    accessToken: ctx.accessToken,
                    householdId,
                    scenarioId,
                    revision,
                  });
                  return {
                    __typename: "MortgageAssetScenarioEvaluation",
                    id: `scenario-evaluation:${householdId}:${scenarioId}:${revision}`,
                    evaluation,
                  };
                }),
            },
          }
        : {}),
      mortgageAssetScenarios: {
        type: "HouseholdMortgageAssetScenario",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          guarded(async () => {
            const args = householdArgs(input.args);
            return record(
              await options.service.getBook({
                accessToken: ctx.accessToken,
                ...args,
              }),
            );
          }),
      },
    },
    mutations: {
      "mortgageAssetScenarios.save": {
        type: "HouseholdMortgageAssetScenario",
        input: { parse: parseSaveMortgageAssetScenarioRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseSaveMortgageAssetScenarioRequest>;
        }) =>
          guarded(async () => {
            const request = {
              accessToken: ctx.accessToken,
              householdId: input.householdId,
            };
            await options.service.save({ ...request, input });
            return record(await options.service.getBook(request));
          }),
      },
    },
    roots: {},
    sources,
  });
  return { fate, handler: createFateFetchHandler(fate) };
}
