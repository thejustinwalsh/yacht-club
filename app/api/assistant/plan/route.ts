import { InvestmentAuthorizationError } from "../../../../packages/server/investment-service.ts";
import { InvestmentCoverageAuthorizationError } from "../../../../packages/server/saved-investment-coverage-service.ts";
import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { accessTokenFromRequest } from "../../../../packages/http/access-token.ts";
import {
  boundJsonRequest,
  privateResponse,
  validateBrowserRequest,
} from "../../../../packages/http/request-boundary.ts";
import { SetupAuthorizationError } from "../../../../packages/server/setup-service.ts";
import { AccessTokenVerificationError } from "../../../../packages/server/access.ts";
import { parseHouseholdFactIntent } from "../../../../packages/agent/household-facts.ts";
import { HouseholdStrategyAuthorizationError } from "../../../../packages/server/household-strategy-service.ts";
import { CreditCardAuthorizationError } from "../../../../packages/server/credit-card-service.ts";

/** Bounded read tool. Household and role come exclusively from verified access. */
export async function POST(request: Request) {
  let runtime: ReturnType<typeof getApplicationRuntime>;
  try {
    runtime = getApplicationRuntime();
  } catch {
    return privateResponse(
      Response.json({ error: "Yacht Club is not configured yet." }, { status: 503 }),
    );
  }
  const rejected = validateBrowserRequest(request, runtime.config.applicationOrigin);
  if (rejected) return privateResponse(rejected);
  const bounded = await boundJsonRequest(request, 1024);
  if (bounded instanceof Response) return privateResponse(bounded);
  let body: unknown;
  try {
    body = await bounded.json();
  } catch {
    return privateResponse(Response.json({ error: "Choose a plan topic." }, { status: 400 }));
  }
  const intent =
    body && typeof body === "object" && !Array.isArray(body) && "intent" in body
      ? parseHouseholdFactIntent(body.intent)
      : null;
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !("intent" in body) ||
    typeof body.intent !== "string" ||
    intent === null
  ) {
    return privateResponse(Response.json({ error: "Choose a plan topic." }, { status: 400 }));
  }
  try {
    const [answer] = await runtime.householdFactsService.read(
      {
        householdId: runtime.config.householdId,
        accessToken: accessTokenFromRequest(request),
      },
      [intent],
    );
    return privateResponse(Response.json(answer));
  } catch (error) {
    const status =
      error instanceof AccessTokenVerificationError
        ? 401
        : error instanceof SetupAuthorizationError ||
            error instanceof HouseholdStrategyAuthorizationError ||
            error instanceof CreditCardAuthorizationError ||
            error instanceof InvestmentAuthorizationError ||
            error instanceof InvestmentCoverageAuthorizationError
          ? 403
          : 503;
    return privateResponse(
      Response.json(
        {
          error:
            status === 401
              ? "Sign in to read your plan."
              : status === 403
                ? "Household access is required."
                : "Your saved plan could not be read.",
        },
        { status },
      ),
    );
  }
}
