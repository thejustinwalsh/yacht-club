import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import {
  InvalidTaxAssumptionsRequestError,
  parseSaveTaxAssumptionsRequest,
} from "../domain/src/tax-assumptions.ts";
import {
  TaxAssumptionsRequestConflictError,
  TaxAssumptionsRevisionConflictError,
  TaxAssumptionsOverlapError,
} from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  TaxAssumptionsAuthorizationError,
  type createTaxAssumptionsService,
} from "./tax-assumptions-service.ts";

type Context = { accessToken: string };
type Service = ReturnType<typeof createTaxAssumptionsService>;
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
      throw new FateRequestError(
        "UNAUTHORIZED",
        "A valid Access assertion is required.",
        { status: 401 },
      );
    if (error instanceof TaxAssumptionsAuthorizationError)
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity cannot perform this tax-assumption action.",
        { status: 403 },
      );
    if (
      error instanceof TaxAssumptionsRequestConflictError ||
      error instanceof TaxAssumptionsRevisionConflictError ||
      error instanceof TaxAssumptionsOverlapError
    )
      throw new FateRequestError(
        "BAD_REQUEST",
        "The assumptions conflict with saved evidence. Reload before trying again.",
        { status: 409 },
      );
    if (
      error instanceof InvalidTaxAssumptionsRequestError ||
      error instanceof TypeError ||
      error instanceof RangeError
    )
      throw new FateRequestError(
        "VALIDATION_ERROR",
        "Tax assumptions or their account/source references are invalid.",
      );
    throw error;
  }
}
function record(book: Awaited<ReturnType<Service["getBook"]>>) {
  return {
    __typename: "HouseholdTaxAssumptions" as const,
    id: `tax-assumptions:${book.householdId}`,
    ...book,
  };
}
export function createTaxAssumptionsFateApi(options: {
  service: Service;
  accessTokenFromRequest(request: Request): string;
}) {
  const sources: {
    registry: SourceRegistry<Context>;
    getSource: <Item extends Record<string, unknown>>() => never;
  } = {
    registry: new Map(),
    getSource() {
      throw new Error("Tax assumptions are not public roots.");
    },
  };
  const fate = createFateServer<Context>({
    context: ({ request }) => ({
      accessToken: options.accessTokenFromRequest(request),
    }),
    queries: {
      taxAssumptions: {
        type: "HouseholdTaxAssumptions",
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: { args?: unknown };
        }) =>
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
      "taxAssumptions.save": {
        type: "HouseholdTaxAssumptions",
        input: { parse: parseSaveTaxAssumptionsRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseSaveTaxAssumptionsRequest>;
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
