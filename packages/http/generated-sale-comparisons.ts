import { accessTokenFromRequest } from "./access-token.ts";
import { GeneratedSaleComparisonBlockedError } from "../server/generated-sale-comparison-application.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";
import { InvestmentAuthorizationError } from "../server/investment-service.ts";
import { TaxAssumptionsAuthorizationError } from "../server/tax-assumptions-service.ts";
import { GoalPolicyAuthorizationError } from "../server/goal-policy-service.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import {
  GeneratedSaleComparisonAuthorizationError,
  type createGeneratedSaleComparisonService,
} from "../server/generated-sale-comparison-service.ts";
import {
  GeneratedComparisonEvidenceConflictError,
  GeneratedComparisonRequestConflictError,
} from "../storage/generated-sale-comparisons.ts";
import { validateGeneratedSaleComparisonInput } from "../domain/src/generated-sale-comparison.ts";

export function createGeneratedComparisonHandler(options: {
  applicationOrigin: string;
  householdId: string;
  service: Pick<ReturnType<typeof createGeneratedSaleComparisonService>, "list" | "evaluate">;
}) {
  return async (request: Request): Promise<Response> => {
    try {
      const accessToken = accessTokenFromRequest(request);
      if (request.method === "GET") {
        return privateResponse(
          Response.json({
            comparisons: await options.service.list({
              accessToken,
              householdId: options.householdId,
            }),
          }),
        );
      }
      const rejected = validateBrowserRequest(request, options.applicationOrigin);
      if (rejected) return privateResponse(rejected);
      const bounded = await boundJsonRequest(request, 4096);
      if (bounded instanceof Response) return privateResponse(bounded);
      let body: unknown;
      try {
        body = await bounded.json();
      } catch {
        throw new TypeError("Invalid JSON");
      }
      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.hasOwn(body, "householdId")
      )
        throw new TypeError("Invalid comparison");
      const comparison: unknown = {
        ...body,
        householdId: options.householdId,
      };
      validateGeneratedSaleComparisonInput(comparison);
      return privateResponse(
        Response.json(await options.service.evaluate({ accessToken, comparison })),
      );
    } catch (error) {
      if (error instanceof GeneratedSaleComparisonBlockedError)
        return privateResponse(Response.json({ status: "blocked", reason: error.reason }));
      const status =
        error instanceof AccessTokenVerificationError
          ? 401
          : error instanceof GeneratedSaleComparisonAuthorizationError ||
              error instanceof InvestmentAuthorizationError ||
              error instanceof TaxAssumptionsAuthorizationError ||
              error instanceof GoalPolicyAuthorizationError
            ? 403
            : error instanceof GeneratedComparisonEvidenceConflictError ||
                error instanceof GeneratedComparisonRequestConflictError
              ? 409
              : error instanceof TypeError || error instanceof RangeError
                ? 400
                : 503;
      const errorText =
        status === 401
          ? "Sign in to review sale comparisons."
          : status === 403
            ? "Household access is required."
            : status === 409
              ? "The comparison evidence changed. Reload and calculate again."
              : status === 400
                ? "Check the quantity, sale date, fees, and selected quote."
                : "Sale comparisons are unavailable. Try again.";
      return privateResponse(Response.json({ error: errorText }, { status }));
    }
  };
}
