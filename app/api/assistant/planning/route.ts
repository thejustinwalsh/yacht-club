import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";
export async function POST(request: Request) {
  try {
    return await getApplicationRuntime().patchPlanningHandler(request);
  } catch {
    return privateResponse(
      Response.json({ error: "Planning is temporarily unavailable." }, { status: 503 }),
    );
  }
}
