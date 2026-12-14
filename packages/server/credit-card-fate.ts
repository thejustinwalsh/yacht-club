import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import {
  parseSaveCreditCardStatementRequest,
  InvalidCreditCardStatementRequestError,
} from "../domain/src/credit-card-statement.ts";
import {
  CreditCardStatementRequestConflictError,
  CreditCardStatementRevisionConflictError,
} from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  CreditCardAccountConflictError,
  CreditCardAuthorizationError,
  type createCreditCardService,
} from "./credit-card-service.ts";

type Service = ReturnType<typeof createCreditCardService>;
type Context = Readonly<{ accessToken: string }>;
function householdArgs(value: unknown): { householdId: string } {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 1 ||
    !Object.hasOwn(value, "householdId")
  )
    throw new TypeError("Only householdId is accepted.");
  const householdId = (value as { householdId: unknown }).householdId;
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
    if (error instanceof CreditCardAuthorizationError)
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity cannot access these household card records.",
        { status: 403 },
      );
    if (error instanceof CreditCardAccountConflictError)
      throw new FateRequestError("BAD_REQUEST", "Choose an eligible household credit account.", {
        status: 409,
      });
    if (
      error instanceof CreditCardStatementRevisionConflictError ||
      error instanceof CreditCardStatementRequestConflictError
    )
      throw new FateRequestError(
        "BAD_REQUEST",
        "The statement changed or this request id was already used. Reload before trying again.",
        { status: 409 },
      );
    if (
      error instanceof InvalidCreditCardStatementRequestError ||
      error instanceof TypeError ||
      error instanceof RangeError
    )
      throw new FateRequestError(
        "VALIDATION_ERROR",
        "Credit card statement is invalid or does not match the household account.",
      );
    throw error;
  }
}
function record(book: Awaited<ReturnType<Service["getBook"]>>) {
  return {
    __typename: "HouseholdCreditCards" as const,
    id: `credit-cards:${book.householdId}`,
    ...book,
  };
}
export function createCreditCardFateApi(options: {
  service: Service;
  accessTokenFromRequest(request: Request): string;
}) {
  const sources: {
    registry: SourceRegistry<Context>;
    getSource: <_Item extends Record<string, unknown>>() => never;
  } = {
    registry: new Map(),
    getSource() {
      throw new Error("Credit cards are not public roots.");
    },
  };
  const fate = createFateServer<Context>({
    context: ({ request }) => ({ accessToken: options.accessTokenFromRequest(request) }),
    queries: {
      creditCards: {
        type: "HouseholdCreditCards",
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
    mutations: {
      "creditCard.save": {
        type: "HouseholdCreditCards",
        input: { parse: parseSaveCreditCardStatementRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseSaveCreditCardStatementRequest>;
        }) =>
          guarded(async () =>
            record(
              await options.service.saveStatement({
                accessToken: ctx.accessToken,
                householdId: input.householdId,
                input,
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
