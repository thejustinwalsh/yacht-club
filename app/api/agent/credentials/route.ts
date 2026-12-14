import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { handleAgentCredentials } from "../../../../packages/http/agent-credentials-handler.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";
import type { createAgentCredentialService } from "../../../../packages/server/agent-credential-service.ts";

type RuntimeWithAgentCredentials = ReturnType<typeof getApplicationRuntime> & {
  agentCredentialService: ReturnType<typeof createAgentCredentialService>;
};

export async function POST(request: Request) {
  try {
    const runtime = getApplicationRuntime() as RuntimeWithAgentCredentials;
    return await handleAgentCredentials(request, {
      service: runtime.agentCredentialService,
      householdId: runtime.config.householdId,
      applicationOrigin: runtime.config.applicationOrigin,
    });
  } catch {
    return privateResponse(
      Response.json({ error: "Yacht Club is not configured yet." }, { status: 503 }),
    );
  }
}
