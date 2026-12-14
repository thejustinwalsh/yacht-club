import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

// Escape the first underscore: Next/vinext treat literal underscore folders as private.

function disabled(request: Request): Response {
  const path = new URL(request.url).pathname;
  if (request.method === "GET" && path === "/__local/auth/status")
    return privateResponse(Response.json({ enabled: false }));
  return privateResponse(
    Response.json({ error: "Local authentication is disabled." }, { status: 404 }),
  );
}

async function handle(request: Request): Promise<Response> {
  try {
    const runtime = getApplicationRuntime();
    return runtime.localAuthHandler ? runtime.localAuthHandler.handle(request) : disabled(request);
  } catch {
    return privateResponse(
      Response.json({ error: "Local authentication is unavailable." }, { status: 503 }),
    );
  }
}

export const GET = handle;
export const POST = handle;
