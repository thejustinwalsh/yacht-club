import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { createAgentGoalPolicyHandler } from "../../../../packages/http/agent-goal-policy-handler.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

export async function POST(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    return await createAgentGoalPolicyHandler({
      applicationOrigin: runtime.config.applicationOrigin,
      service: runtime.agentGoalPolicyService,
    })(request);
  } catch {
    return privateResponse(Response.json({ error: "Agent service unavailable." }, { status: 503 }));
  }
}
