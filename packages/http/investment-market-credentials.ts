import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import {
  AlpacaCredentialAuthorizationError,
  type createAlpacaCredentialService,
} from "../server/alpaca-credential-service.ts";

export function createAlpacaCredentialHandler(options: {
  applicationOrigin: string;
  householdId: string;
  service: ReturnType<typeof createAlpacaCredentialService>;
}) {
  return async (request: Request): Promise<Response> => {
    try {
      const accessToken = accessTokenFromRequest(request);
      if (request.method === "GET")
        return privateResponse(
          Response.json(
            await options.service.read({ accessToken, householdId: options.householdId }),
          ),
        );
      if (request.method !== "POST") return privateResponse(new Response(null, { status: 405 }));
      const rejected = validateBrowserRequest(request, options.applicationOrigin);
      if (rejected) return privateResponse(rejected);
      const bounded = await boundJsonRequest(request, 2048);
      if (bounded instanceof Response) return privateResponse(bounded);
      let body: unknown;
      try {
        body = await bounded.json();
      } catch {
        throw new TypeError("Invalid JSON.");
      }
      if (
        typeof body !== "object" ||
        body === null ||
        Array.isArray(body) ||
        Object.keys(body).length !== 1 ||
        !("credentials" in body)
      )
        throw new TypeError("Invalid credentials.");
      return privateResponse(
        Response.json(
          await options.service.save({
            accessToken,
            householdId: options.householdId,
            credentials: body.credentials,
          }),
        ),
      );
    } catch (error) {
      const status =
        error instanceof AccessTokenVerificationError
          ? 401
          : error instanceof AlpacaCredentialAuthorizationError
            ? 403
            : error instanceof TypeError
              ? 400
              : 503;
      return privateResponse(
        Response.json(
          {
            error:
              status === 401
                ? "Sign in to manage market source credentials."
                : status === 403
                  ? "Only the household owner can manage market source credentials."
                  : status === 400
                    ? "Enter a valid Alpaca key and secret."
                    : "Market source credentials are temporarily unavailable.",
          },
          { status },
        ),
      );
    }
  };
}
