import { createGeneratedComparisonHandler } from "../../../../packages/http/generated-sale-comparisons.ts";
import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

async function handle(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    return createGeneratedComparisonHandler({
      applicationOrigin: runtime.config.applicationOrigin,
      householdId: runtime.config.householdId,
      service: runtime.generatedSaleComparisonService,
    })(request);
  } catch {
    return privateResponse(
      Response.json({ error: "Sale comparisons are unavailable." }, { status: 503 }),
    );
  }
}
export const GET = handle;
export const POST = handle;
