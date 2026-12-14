import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { accessTokenFromRequest } from "../../../../packages/http/access-token.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";
import { AccessTokenVerificationError } from "../../../../packages/server/access.ts";
import { SetupAuthorizationError } from "../../../../packages/server/setup-service.ts";

export async function GET(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    await runtime.service.getSetup({
      accessToken: accessTokenFromRequest(request),
      householdId: runtime.config.householdId,
    });
    return privateResponse(
      Response.json({ available: await runtime.getOfflineCapability() }, { status: 200 }),
    );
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
              ? "Sign in to check offline access."
              : status === 403
                ? "Household access is required."
                : "Offline capability is unavailable.",
        },
        { status },
      ),
    );
  }
}
