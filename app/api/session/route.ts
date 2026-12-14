import { getApplicationRuntime } from "../../../packages/http/runtime.ts";
import { accessTokenFromRequest } from "../../../packages/http/access-token.ts";
import { privateResponse } from "../../../packages/http/request-boundary.ts";
import { SetupAuthorizationError } from "../../../packages/server/setup-service.ts";
import { AccessTokenVerificationError } from "../../../packages/server/access.ts";
import { reportRequestFailure } from "../../../packages/server/request-diagnostics.ts";

export async function GET(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    const setup = await runtime.service.getSetup({
      householdId: runtime.config.householdId,
      accessToken: accessTokenFromRequest(request),
    });
    return privateResponse(Response.json({ householdId: setup.householdId, role: setup.role }));
  } catch (error) {
    const status =
      error instanceof AccessTokenVerificationError
        ? 401
        : error instanceof SetupAuthorizationError
          ? 403
          : 503;
    if (status === 503) reportRequestFailure("session", error);
    return privateResponse(
      Response.json(
        {
          error:
            status === 401
              ? "Sign in to continue."
              : status === 403
                ? "Household access is required."
                : "Yacht Club is not configured yet.",
        },
        { status },
      ),
    );
  }
}
