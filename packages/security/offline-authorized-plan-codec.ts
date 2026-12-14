import { validateOfflinePlan, type OfflinePlanProjection } from "../domain/src/offline-plan.ts";
import { validateOfflineEnvelopeContext, type OfflineEnvelopeContext } from "./offline-envelope.ts";
import type { OfflineAuthorizedPlan } from "./offline-authorization.ts";

export const OFFLINE_AUTHORIZED_PLAN_MAX_BYTES = 256 * 1024;

function validateBundle(value: unknown): asserts value is OfflineAuthorizedPlan {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Offline authorized plan is invalid.");
  const bundle = value as Record<string, unknown>;
  if (Object.keys(bundle).sort().join(",") !== "authorization,context,plan")
    throw new TypeError("Offline authorized plan contains unexpected fields.");
  validateOfflineEnvelopeContext(bundle.context as OfflineEnvelopeContext);
  validateOfflinePlan(bundle.plan as OfflinePlanProjection);
  if (
    bundle.authorization === null ||
    typeof bundle.authorization !== "object" ||
    Array.isArray(bundle.authorization)
  )
    throw new TypeError("Offline authorization is invalid.");
  const authorization = bundle.authorization as Record<string, unknown>;
  if (Object.keys(authorization).sort().join(",") !== "keyId,signature")
    throw new TypeError("Offline authorization contains unexpected fields.");
  if (typeof authorization.keyId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(authorization.keyId))
    throw new TypeError("Offline authorization key ID is invalid.");
  if (
    typeof authorization.signature !== "string" ||
    !/^[A-Za-z0-9_-]{86}$/.test(authorization.signature)
  )
    throw new TypeError("Offline authorization signature is invalid.");
}

export function encodeOfflineAuthorizedPlan(value: OfflineAuthorizedPlan): Uint8Array {
  validateBundle(value);
  const encoded = new TextEncoder().encode(JSON.stringify(value));
  if (encoded.byteLength > OFFLINE_AUTHORIZED_PLAN_MAX_BYTES)
    throw new RangeError("Offline authorized plan is too large.");
  return encoded;
}

export function decodeOfflineAuthorizedPlan(bytes: Uint8Array): OfflineAuthorizedPlan {
  if (!(bytes instanceof Uint8Array))
    throw new TypeError("Offline authorized plan bytes are invalid.");
  if (bytes.byteLength > OFFLINE_AUTHORIZED_PLAN_MAX_BYTES)
    throw new RangeError("Offline authorized plan is too large.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new TypeError("Offline authorized plan is not valid JSON.");
  }
  validateBundle(parsed);
  return parsed;
}
