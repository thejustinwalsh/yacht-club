import { getApplicationRuntime } from "../../../packages/http/runtime.ts";
import { privateResponse } from "../../../packages/http/request-boundary.ts";

async function handle(request: Request) {
  try {
    return await getApplicationRuntime().mcp.fetch(request);
  } catch {
    return privateResponse(Response.json({ error: "Agent service unavailable." }, { status: 503 }));
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
