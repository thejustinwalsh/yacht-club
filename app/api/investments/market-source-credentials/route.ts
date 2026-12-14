import { createAlpacaCredentialHandler } from "../../../../packages/http/investment-market-credentials.ts";
import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

async function handle(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    return createAlpacaCredentialHandler({
      applicationOrigin: runtime.config.applicationOrigin,
      householdId: runtime.config.householdId,
      service: runtime.alpacaCredentialService,
    })(request);
  } catch {
    return privateResponse(Response.json(
      { error: "Market source credentials are temporarily unavailable." },
      { status: 503 },
    ));
  }
}

export const GET = handle;
export const POST = handle;
