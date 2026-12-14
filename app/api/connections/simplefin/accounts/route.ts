import { getApplicationRuntime } from "../../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../../packages/http/request-boundary.ts";
import { createProviderMappingsApi } from "../../../../../packages/http/provider-mappings.ts";

async function handle(request: Request, operation: "list" | "save") {
  try {
    const runtime = getApplicationRuntime();
    return await createProviderMappingsApi({
      service: runtime.providerMappingService,
      householdId: runtime.config.householdId,
      applicationOrigin: runtime.config.applicationOrigin,
    })[operation](request);
  } catch {
    return privateResponse(
      Response.json({ error: "Yacht Club is not configured yet." }, { status: 503 }),
    );
  }
}

export const GET = (request: Request) => handle(request, "list");
export const POST = (request: Request) => handle(request, "save");
