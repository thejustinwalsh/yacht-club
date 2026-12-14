import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import { ChargeCategoryAuthorizationError } from "../server/charge-category-service.ts";
import type { createSpendingService } from "../server/spending-service.ts";
export function createSpendingHandler(options: {
  service: ReturnType<typeof createSpendingService>;
  householdId: string;
  applicationOrigin: string;
}) {
  return async (request: Request) => {
    try {
      const token = accessTokenFromRequest(request);
      let result;
      if (request.method === "GET")
        result = await options.service.snapshot(token, options.householdId);
      else {
        const rejected = validateBrowserRequest(request, options.applicationOrigin);
        if (rejected) return privateResponse(rejected);
        const bounded = await boundJsonRequest(request, 8192);
        if (bounded instanceof Response) return privateResponse(bounded);
        const body = await bounded.json();
        if (!body || typeof body !== "object") throw new TypeError();
        if (
          body.action === "assign" &&
          typeof body.sourceId === "string" &&
          body.sourceRevision === 1 &&
          (body.expectedRevision === null || Number.isSafeInteger(body.expectedRevision)) &&
          (body.categoryId === null || typeof body.categoryId === "string") &&
          typeof body.learnMerchantRule === "boolean" &&
          typeof body.requestId === "string"
        )
          result = await options.service.assign(token, options.householdId, body);
        else if (body.action === "automation" && typeof body.enabled === "boolean")
          result = await options.service.automation(token, options.householdId, body.enabled);
        else throw new TypeError();
      }
      return privateResponse(Response.json(result));
    } catch (error) {
      const status =
        error instanceof AccessTokenVerificationError
          ? 401
          : error instanceof ChargeCategoryAuthorizationError
            ? 403
            : error instanceof TypeError
              ? 400
              : 409;
      return privateResponse(
        Response.json(
          {
            error:
              status === 401
                ? "Sign in to continue."
                : status === 403
                  ? "Your access does not allow this change."
                  : status === 400
                    ? "Check the category details."
                    : "These records changed. Refresh and try again.",
          },
          { status },
        ),
      );
    }
  };
}
