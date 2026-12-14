import { createInvestmentMarketHandler } from "../../../../packages/http/investment-market-sources.ts";
import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";
async function handle(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    return createInvestmentMarketHandler({
      applicationOrigin: runtime.config.applicationOrigin,
      householdId: runtime.config.householdId,
      service: runtime.investmentMarketService,
    })(request);
  } catch {
    return privateResponse(
      Response.json({ error: "Market sources are temporarily unavailable." }, { status: 503 }),
    );
  }
}
export const GET = handle;
export const POST = handle;
