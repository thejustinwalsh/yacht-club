import { AccessTokenVerificationError } from "../server/access.ts";
import { PushAccessDeniedError, type PushService } from "../server/push-service.ts";
import {
  PushSubscriptionEndpointConflictError,
  PushSubscriptionNotFoundError,
  PushSubscriptionOwnershipConflictError,
  PushSubscriptionRequestConflictError,
} from "../storage/push-subscriptions.ts";
import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";

type Deps = Readonly<{ service: PushService; householdId: string; applicationOrigin: string }>;
const reject = (status: number, error: string) => Response.json({ error }, { status });
function validateNonPostMutation(
  request: Request,
  origin: string,
  method: string,
): Response | null {
  const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };
  const fail = (status: number, error: string) =>
    new Response(JSON.stringify({ error }), { status, headers });
  if (request.method !== method) return fail(405, "Method not allowed.");
  if (request.headers.get("origin") !== origin) return fail(403, "Request origin not permitted.");
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none")
    return fail(403, "Request origin not permitted.");
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    return fail(415, "JSON required.");
  return null;
}

function id(value: unknown, label: string, max = 256): string | null {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    return null;
  return value;
}
function exactObject(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}
function safe(value: Awaited<ReturnType<PushService["list"]>>[number]) {
  return {
    householdId: value.householdId,
    deviceId: value.deviceId,
    enabled: value.enabled,
    privacyMode: value.privacyMode,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}
function failure(error: unknown): Response {
  if (error instanceof AccessTokenVerificationError) return reject(401, "Sign in to continue.");
  if (error instanceof PushAccessDeniedError) return reject(403, "Household access is required.");
  if (error instanceof PushSubscriptionNotFoundError) return reject(404, "Push device not found.");
  if (
    error instanceof PushSubscriptionOwnershipConflictError ||
    error instanceof PushSubscriptionEndpointConflictError ||
    error instanceof PushSubscriptionRequestConflictError
  )
    return reject(409, "This push subscription conflicts with an existing device or request.");
  if (error instanceof TypeError || error instanceof RangeError)
    return reject(422, "The push subscription request is invalid.");
  return reject(500, "The push subscription request failed.");
}

export function createPushSubscriptionsApi(deps: Deps) {
  async function list(request: Request): Promise<Response> {
    try {
      if (request.method !== "GET") return reject(405, "Method not allowed.");
      const url = new URL(request.url);
      if (url.searchParams.size !== 0)
        return reject(422, "Push subscription queries are not supported.");
      const accessToken = accessTokenFromRequest(request);
      if (!accessToken) return reject(401, "Sign in to continue.");
      const subscriptions = await deps.service.list({ accessToken, householdId: deps.householdId });
      return Response.json({ subscriptions: subscriptions.map(safe) });
    } catch (error) {
      return failure(error);
    }
  }
  async function register(request: Request): Promise<Response> {
    try {
      const rejected = validateBrowserRequest(request, deps.applicationOrigin);
      if (rejected) return rejected;
      if (request.method !== "POST") return reject(405, "Method not allowed.");
      const accessToken = accessTokenFromRequest(request);
      if (!accessToken) return reject(401, "Sign in to continue.");
      const bounded = await boundJsonRequest(request, 16384);
      if (bounded instanceof Response) return bounded;
      let value: unknown;
      try {
        value = await bounded.json();
      } catch {
        return reject(422, "Malformed JSON.");
      }
      const keys = [
        "deviceId",
        "endpoint",
        "p256dh",
        "auth",
        "enabled",
        "privacyMode",
        "requestId",
      ] as const;
      if (!exactObject(value, keys))
        return reject(422, "Only push subscription fields are required.");
      const input = value as Record<string, unknown>;
      const deviceId = id(input.deviceId, "deviceId", 128),
        endpoint = id(input.endpoint, "endpoint", 2048),
        p256dh = id(input.p256dh, "p256dh", 256),
        auth = id(input.auth, "auth", 256),
        requestId = id(input.requestId, "requestId", 128);
      if (
        !deviceId ||
        !endpoint ||
        !p256dh ||
        !auth ||
        !requestId ||
        typeof input.enabled !== "boolean" ||
        (input.privacyMode !== "full" && input.privacyMode !== "minimal")
      )
        return reject(422, "Push subscription fields are invalid.");
      const result = await deps.service.register({
        accessToken,
        householdId: deps.householdId,
        deviceId,
        endpoint,
        p256dh,
        auth,
        enabled: input.enabled,
        privacyMode: input.privacyMode,
        requestId,
      });
      return Response.json(
        { subscription: safe(result.subscription), replayed: result.replayed },
        { status: result.replayed ? 200 : 201 },
      );
    } catch (error) {
      return failure(error);
    }
  }
  async function update(request: Request): Promise<Response> {
    try {
      const rejected = validateNonPostMutation(request, deps.applicationOrigin, "PATCH");
      if (rejected) return rejected;
      const accessToken = accessTokenFromRequest(request);
      if (!accessToken) return reject(401, "Sign in to continue.");
      const bounded = await boundJsonRequest(request, 8192);
      if (bounded instanceof Response) return bounded;
      let value: unknown;
      try {
        value = await bounded.json();
      } catch {
        return reject(422, "Malformed JSON.");
      }
      const keys = ["deviceId", "enabled", "privacyMode", "requestId"] as const;
      if (!exactObject(value, keys))
        return reject(422, "Only push preference fields are required.");
      const input = value as Record<string, unknown>;
      const deviceId = id(input.deviceId, "deviceId", 128);
      const requestId = id(input.requestId, "requestId", 128);
      if (
        !deviceId ||
        !requestId ||
        typeof input.enabled !== "boolean" ||
        (input.privacyMode !== "full" && input.privacyMode !== "minimal")
      )
        return reject(422, "Push preference fields are invalid.");
      const result = await deps.service.updatePreferences({
        accessToken,
        householdId: deps.householdId,
        deviceId,
        enabled: input.enabled,
        privacyMode: input.privacyMode,
        requestId,
      });
      return Response.json({ subscription: safe(result.subscription), replayed: result.replayed });
    } catch (error) {
      return failure(error);
    }
  }
  async function remove(request: Request): Promise<Response> {
    try {
      const rejected = validateNonPostMutation(request, deps.applicationOrigin, "DELETE");
      if (rejected) return rejected;
      const accessToken = accessTokenFromRequest(request);
      if (!accessToken) return reject(401, "Sign in to continue.");
      const bounded = await boundJsonRequest(request, 4096);
      if (bounded instanceof Response) return bounded;
      let value: unknown;
      try {
        value = await bounded.json();
      } catch {
        return reject(422, "Malformed JSON.");
      }
      const keys = ["deviceId", "requestId"] as const;
      if (!exactObject(value, keys)) return reject(422, "Only push device fields are required.");
      const input = value as Record<string, unknown>;
      const deviceId = id(input.deviceId, "deviceId", 128);
      const requestId = id(input.requestId, "requestId", 128);
      if (!deviceId || !requestId) return reject(422, "Push device fields are invalid.");
      await deps.service.remove({
        accessToken,
        householdId: deps.householdId,
        deviceId,
        requestId,
      });
      return new Response(null, { status: 204 });
    } catch (error) {
      return failure(error);
    }
  }
  return {
    list: async (request: Request) => privateResponse(await list(request)),
    register: async (request: Request) => privateResponse(await register(request)),
    update: async (request: Request) => privateResponse(await update(request)),
    remove: async (request: Request) => privateResponse(await remove(request)),
  };
}
