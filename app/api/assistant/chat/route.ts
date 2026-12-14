import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

export async function POST(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    return await runtime.getPatchDurable().handle(request);
  } catch {
    return privateResponse(
      Response.json({ error: "Patch is temporarily unavailable." }, { status: 503 }),
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    return await runtime.getPatchDurable().handle(request);
  } catch {
    return privateResponse(
      Response.json({ error: "Patch is temporarily unavailable." }, { status: 503 }),
    );
  }
}
