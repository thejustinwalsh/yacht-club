import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

export function GET(): Response {
  try {
    const localAuth = getApplicationRuntime().localAuth;
    if (!localAuth) return privateResponse(new Response(null, { status: 404 }));
    return privateResponse(Response.json(localAuth.publicJwks()));
  } catch {
    return privateResponse(new Response(null, { status: 503 }));
  }
}
