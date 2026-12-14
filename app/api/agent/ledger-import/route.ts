import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { createAgentLedgerImportHandler } from "../../../../packages/http/agent-ledger-import-handler.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

export async function POST(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    return await createAgentLedgerImportHandler({
      applicationOrigin: runtime.config.applicationOrigin,
      service: runtime.agentLedgerImportService,
    })(request);
  } catch {
    return privateResponse(Response.json({ error: "Ledger import unavailable." }, { status: 503 }));
  }
}
