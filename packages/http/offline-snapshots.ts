import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import {
  OfflineSnapshotAuthorizationError,
  OfflineSnapshotUnavailableError,
  type createOfflineSnapshotService,
} from "../server/offline-snapshot-service.ts";

const MAX_REQUEST_BYTES = 1024;

function invalidBody(body: unknown): body is Readonly<{ deviceId: string }> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const record = body as Record<string, unknown>;
  const keys = Object.keys(record);
  return keys.length === 1 && keys[0] === "deviceId" && typeof record.deviceId === "string";
}

/** Creates the authenticated, same-origin boundary for issuing an offline plan snapshot. */
export function createOfflineSnapshotHandler(options: {
  applicationOrigin: string;
  householdId: string;
  service: Pick<ReturnType<typeof createOfflineSnapshotService>, "issue">;
}) {
  return async (request: Request): Promise<Response> => {
    try {
      const rejected = validateBrowserRequest(request, options.applicationOrigin);
      if (rejected) return privateResponse(rejected);
      const bounded = await boundJsonRequest(request, MAX_REQUEST_BYTES);
      if (bounded instanceof Response) return privateResponse(bounded);

      let body: unknown;
      try {
        body = await bounded.json();
      } catch {
        throw new TypeError("Invalid JSON.");
      }
      if (!invalidBody(body)) throw new TypeError("Invalid offline snapshot request.");

      const snapshot = await options.service.issue({
        accessToken: accessTokenFromRequest(request),
        householdId: options.householdId,
        deviceId: body.deviceId,
      });
      return privateResponse(Response.json(snapshot));
    } catch (error) {
      const status =
        error instanceof AccessTokenVerificationError
          ? 401
          : error instanceof OfflineSnapshotAuthorizationError
            ? 403
            : error instanceof OfflineSnapshotUnavailableError
              ? 409
              : error instanceof TypeError || error instanceof RangeError
                ? 400
                : 503;
      const message =
        status === 401
          ? "Sign in to save an offline snapshot."
          : status === 403
            ? "Household access is required."
            : status === 409
              ? "Offline snapshots are unavailable until the household plan is ready."
              : status === 400
                ? "Check the offline snapshot request."
                : "Offline snapshots are temporarily unavailable. Try again.";
      return privateResponse(Response.json({ error: message }, { status }));
    }
  };
}
