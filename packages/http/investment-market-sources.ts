import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import {
  InvestmentMarketAuthorizationError,
  type createInvestmentMarketService,
} from "../server/investment-market-service.ts";

export function createInvestmentMarketHandler(options: {
  applicationOrigin: string;
  householdId: string;
  service: ReturnType<typeof createInvestmentMarketService>;
}) {
  return async (request: Request): Promise<Response> => {
    try {
      const accessToken = accessTokenFromRequest(request);
      if (request.method === "GET") {
        const assetIds = new URL(request.url).searchParams.getAll("assetId");
        if (
          assetIds.length > 1 ||
          (assetIds.length === 1 && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(assetIds[0] ?? ""))
        )
          throw new TypeError("Invalid asset id.");
        return privateResponse(
          Response.json(
            await options.service.read({
              accessToken,
              householdId: options.householdId,
              ...(assetIds.length === 1 ? { assetId: assetIds[0] } : {}),
            }),
          ),
        );
      }
      if (request.method !== "POST") return privateResponse(new Response(null, { status: 405 }));
      const rejected = validateBrowserRequest(request, options.applicationOrigin);
      if (rejected) return privateResponse(rejected);
      const bounded = await boundJsonRequest(request, 4096);
      if (bounded instanceof Response) return privateResponse(bounded);
      let input: unknown;
      try {
        input = await bounded.json();
      } catch {
        throw new TypeError("Invalid JSON");
      }
      return privateResponse(
        Response.json(
          await options.service.save({ accessToken, householdId: options.householdId, input }),
        ),
      );
    } catch (error) {
      const status =
        error instanceof AccessTokenVerificationError
          ? 401
          : error instanceof InvestmentMarketAuthorizationError
            ? 403
            : error instanceof TypeError || error instanceof RangeError
              ? 400
              : error instanceof Error && error.name.includes("Conflict")
                ? 409
                : 503;
      return privateResponse(
        Response.json(
          {
            error:
              status === 401
                ? "Sign in to view market sources."
                : status === 403
                  ? "Household owner access is required to change market sources."
                  : status === 409
                    ? "The market source changed. Reload before saving."
                    : status === 400
                      ? "Check the holding, market source, and currency."
                      : "Market sources are temporarily unavailable.",
          },
          { status },
        ),
      );
    }
  };
}
