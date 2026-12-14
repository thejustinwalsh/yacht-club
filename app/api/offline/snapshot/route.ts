import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { createOfflineSnapshotHandler } from "../../../../packages/http/offline-snapshots.ts";
import { privateResponse } from "../../../../packages/http/request-boundary.ts";

export async function POST(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    const offline = await runtime.getOfflineSnapshots();
    return createOfflineSnapshotHandler({
      applicationOrigin: runtime.config.applicationOrigin,
      householdId: runtime.config.householdId,
      service: offline.service,
    })(request);
  } catch {
    return privateResponse(
      Response.json({ error: "Offline snapshots are unavailable." }, { status: 503 }),
    );
  }
}
