import { createPushSubscriptionsApi } from "../../../packages/http/push-subscriptions.ts";
import { privateResponse } from "../../../packages/http/request-boundary.ts";
import { getApplicationRuntime } from "../../../packages/http/runtime.ts";

async function handle(request: Request, operation: "list" | "register" | "update" | "remove") {
  try {
    const runtime = getApplicationRuntime();
    if (!runtime.pushService)
      return privateResponse(
        Response.json({ error: "Push notifications are not configured yet." }, { status: 503 }),
      );
    const api = createPushSubscriptionsApi({
      service: runtime.pushService,
      householdId: runtime.config.householdId,
      applicationOrigin: runtime.config.applicationOrigin,
    });
    return await api[operation](request);
  } catch {
    return privateResponse(
      Response.json({ error: "Yacht Club is not configured yet." }, { status: 503 }),
    );
  }
}
export const GET = (request: Request) => handle(request, "list");
export const POST = (request: Request) => handle(request, "register");
export const PATCH = (request: Request) => handle(request, "update");
export const DELETE = (request: Request) => handle(request, "remove");
