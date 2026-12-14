import { createPatchModelSettingsHandler } from "../../../../packages/http/patch-model-settings.ts";
import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

async function handle(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    return await createPatchModelSettingsHandler({
      applicationOrigin: runtime.config.applicationOrigin,
      householdId: runtime.config.householdId,
      service: runtime.patchModelSettingsService,
    })(request);
  } catch {
    return privateResponse(
      Response.json(
        { error: "Patch model settings are temporarily unavailable." },
        { status: 503 },
      ),
    );
  }
}

export const GET = handle;
export const POST = handle;
