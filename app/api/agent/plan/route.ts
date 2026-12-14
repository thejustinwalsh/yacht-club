import { createAgentPlanHandler } from "../../../../packages/http/agent-plan-handler.ts";
import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

export async function POST(request: Request) {
  let runtime: ReturnType<typeof getApplicationRuntime>;
  try {
    runtime = getApplicationRuntime();
  } catch {
    return privateResponse(Response.json({ error: "Plan unavailable." }, { status: 503 }));
  }
  return createAgentPlanHandler({
    householdId: runtime.config.householdId,
    service: runtime.agentPlanService,
  })(request);
}
