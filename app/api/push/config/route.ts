import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { accessTokenFromRequest } from "../../../../packages/http/access-token.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";
import { SetupAuthorizationError } from "../../../../packages/server/setup-service.ts";
import { AccessTokenVerificationError } from "../../../../packages/server/access.ts";

export async function GET(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    await runtime.service.getSetup({
      householdId: runtime.config.householdId,
      accessToken: accessTokenFromRequest(request),
    });
    if (!runtime.pushService || !runtime.pushPublicKey)
      return privateResponse(Response.json({ publicKey: null }));
    return privateResponse(Response.json({ publicKey: runtime.pushPublicKey }));
  } catch (error) {
    const status =
      error instanceof AccessTokenVerificationError
        ? 401
        : error instanceof SetupAuthorizationError
          ? 403
          : 503;
    return privateResponse(
      Response.json(
        {
          error:
            status === 401
              ? "Sign in to continue."
              : status === 403
                ? "Household access is required."
                : "Notifications are unavailable.",
        },
        { status },
      ),
    );
  }
}
