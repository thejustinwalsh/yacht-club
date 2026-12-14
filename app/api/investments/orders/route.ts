import { createAdvisoryOrdersHandler } from "../../../../packages/http/advisory-orders.ts";
import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

async function handle(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    return createAdvisoryOrdersHandler({
      applicationOrigin: runtime.config.applicationOrigin,
      householdId: runtime.config.householdId,
      service: runtime.advisoryOrderService,
    })(request);
  } catch {
    return privateResponse(
      Response.json({ error: "Advisory order plans are unavailable." }, { status: 503 }),
    );
  }
}
export const GET = handle;
export const POST = handle;
