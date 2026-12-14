import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import { AccessTokenVerificationError } from "./access.ts";
import {
  InvestmentCoverageAuthorizationError,
  type createSavedInvestmentCoverageService,
} from "./saved-investment-coverage-service.ts";

type Service = ReturnType<typeof createSavedInvestmentCoverageService>;
type Context = Readonly<{ accessToken: string }>;

function householdArgs(value: unknown): { householdId: string } {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Only householdId is accepted.");
  const keys = Object.keys(value);
  if (keys.length !== 1 || !Object.hasOwn(value, "householdId"))
    throw new TypeError("Only householdId is accepted.");
  const householdId = Reflect.get(value, "householdId");
  if (typeof householdId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(householdId))
    throw new TypeError("Invalid household identifier.");
  return { householdId };
}

async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AccessTokenVerificationError)
      throw new FateRequestError("UNAUTHORIZED", "A valid Access assertion is required.", {
        status: 401,
      });
    if (error instanceof InvestmentCoverageAuthorizationError)
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity cannot access these household investment coverage records.",
        { status: 403 },
      );
    if (error instanceof TypeError || error instanceof RangeError)
      throw new FateRequestError("VALIDATION_ERROR", "Investment coverage request is invalid.");
    throw error;
  }
}

function record(book: Awaited<ReturnType<Service["getBook"]>>) {
  return {
    __typename: "HouseholdInvestmentCoverage" as const,
    id: `investment-coverage:${book.householdId}`,
    ...book,
  };
}

export function createSavedInvestmentCoverageFateApi(options: {
  service: Service;
  accessTokenFromRequest(request: Request): string;
}) {
  const sources: {
    registry: SourceRegistry<Context>;
    getSource: <_Item extends Record<string, unknown>>() => never;
  } = {
    registry: new Map(),
    getSource() {
      throw new Error("Investment coverage is not a public root.");
    },
  };
  const fate = createFateServer<Context>({
    context: ({ request }) => ({ accessToken: options.accessTokenFromRequest(request) }),
    queries: {
      investmentCoverage: {
        type: "HouseholdInvestmentCoverage",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          guarded(async () =>
            record(
              await options.service.getBook({
                accessToken: ctx.accessToken,
                ...householdArgs(input.args),
              }),
            ),
          ),
      },
    },
    roots: {},
    sources,
  });
  return { fate, handler: createFateFetchHandler(fate) };
}
