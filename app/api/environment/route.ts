import { environmentKind } from "../../../packages/http/environment.ts";

export function GET() {
  return Response.json(
    { kind: environmentKind(process.env) },
    { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
  );
}
