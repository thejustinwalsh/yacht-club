import { accessTokenFromRequest } from "../../../packages/http/access-token.ts";
import { privateResponse } from "../../../packages/http/request-boundary.ts";
import { getApplicationRuntime } from "../../../packages/http/runtime.ts";
import { AccessTokenVerificationError } from "../../../packages/server/access.ts";
import { MarketDataError, GeminiPublicMarketData } from "../../../packages/server/market-data.ts";
import { SetupAuthorizationError } from "../../../packages/server/setup-service.ts";

const marketData = new GeminiPublicMarketData();

export async function GET(request: Request) {
  let runtime: ReturnType<typeof getApplicationRuntime>;
  try {
    runtime = getApplicationRuntime();
  } catch {
    return privateResponse(Response.json({ error: "Yacht Club is not configured yet." }, { status: 503 }));
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== runtime.config.applicationOrigin) return privateResponse(Response.json({ error: "Request origin not permitted." }, { status: 403 }));
  try {
    await runtime.service.getSetup({ householdId: runtime.config.householdId, accessToken: accessTokenFromRequest(request) });
    const query = new URL(request.url).searchParams;
    const data = await marketData.getSnapshot({ symbol: query.get("symbol") ?? undefined, granularity: 300 });
    return privateResponse(Response.json(data));
  } catch (error) {
    const status = error instanceof AccessTokenVerificationError ? 401 : error instanceof SetupAuthorizationError ? 403 : error instanceof MarketDataError ? 502 : 503;
    const message = status === 401 ? "Sign in to continue." : status === 403 ? "Household access is required." : status === 502 ? "Market data is temporarily unavailable." : "Yacht Club is not configured yet.";
    return privateResponse(Response.json({ error: message }, { status }));
  }
}
