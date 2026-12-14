import { createAgentGrantsHandler } from "../../../../packages/http/agent-grants-handler.ts";
import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

export async function POST(request: Request) {
  let runtime: ReturnType<typeof getApplicationRuntime>;
  try {
    runtime = getApplicationRuntime();
  } catch {
    return privateResponse(
      Response.json({ error: "Agent settings unavailable." }, { status: 503 }),
    );
  }
  return createAgentGrantsHandler({
    applicationOrigin: runtime.config.applicationOrigin,
    householdId: runtime.config.householdId,
    service: runtime.agentGrantService,
  })(request);
}
