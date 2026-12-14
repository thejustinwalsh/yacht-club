import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { createAgentProviderTransactionsHandler } from "../../../../packages/http/agent-provider-transactions-handler.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

export async function POST(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    return await createAgentProviderTransactionsHandler({
      applicationOrigin: runtime.config.applicationOrigin,
      service: runtime.agentProviderTransactionService,
    })(request);
  } catch {
    return privateResponse(
      Response.json({ error: "Import service unavailable." }, { status: 503 }),
    );
  }
}
