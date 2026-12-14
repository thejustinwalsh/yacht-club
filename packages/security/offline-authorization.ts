import {
  validateOfflinePlan,
  projectOfflinePlan,
  type OfflinePlanProjection,
} from "../domain/src/offline-plan.ts";
import { validateOfflineEnvelopeContext, type OfflineEnvelopeContext } from "./offline-envelope.ts";

export type OfflineAuthorizedPlan = Readonly<{
  context: OfflineEnvelopeContext;
  plan: OfflinePlanProjection;
  authorization: Readonly<{ keyId: string; signature: string }>;
}>;

export function authorizationPayload(
  context: OfflineEnvelopeContext,
  plan: OfflinePlanProjection,
  keyId: string,
): Uint8Array {
  validateOfflineEnvelopeContext(context);
  if (typeof keyId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(keyId))
    throw new TypeError("Invalid offline signing key ID.");
  // Validate before projection so unexpected fields cannot disappear during signing.
  validateOfflinePlan(plan);
  return new TextEncoder().encode(
    JSON.stringify([
      "yacht-club-offline-authorization-v1",
      keyId,
      context.format,
      context.snapshotId,
      context.householdBinding,
      context.deviceId,
      context.asOf,
      context.expiresAt,
      context.sourceRevision,
      projectOfflinePlan(plan),
    ]),
  );
}

function validateKey(key: CryptoKey, usage: "sign" | "verify") {
  if (
    !(key instanceof CryptoKey) ||
    key.algorithm.name !== "ECDSA" ||
    !("namedCurve" in key.algorithm) ||
    key.algorithm.namedCurve !== "P-256" ||
    key.type !== (usage === "sign" ? "private" : "public") ||
    !key.usages.includes(usage)
  )
    throw new TypeError("Invalid offline authorization key.");
}

export async function signOfflineAuthorization(
  context: OfflineEnvelopeContext,
  plan: OfflinePlanProjection,
  keyId: string,
  privateKey: CryptoKey,
): Promise<string> {
  validateKey(privateKey, "sign");
  const payload = authorizationPayload(context, plan, keyId);
  try {
    const signature = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        privateKey,
        payload as Uint8Array<ArrayBuffer>,
      ),
    );
    return btoa(String.fromCharCode(...signature))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  } finally {
    payload.fill(0);
  }
}

/** The public key must come from trusted enrollment, never from the stored bundle. */
export async function verifyOfflineAuthorization(
  bundle: OfflineAuthorizedPlan,
  publicKey: CryptoKey,
  expectedContext: OfflineEnvelopeContext,
  now = new Date(),
): Promise<OfflinePlanProjection> {
  validateKey(publicKey, "verify");
  if (
    !bundle ||
    Object.keys(bundle).sort().join(",") !== "authorization,context,plan" ||
    !bundle.authorization ||
    Object.keys(bundle.authorization).sort().join(",") !== "keyId,signature" ||
    typeof bundle.authorization.signature !== "string" ||
    !/^[A-Za-z0-9_-]{86}$/.test(bundle.authorization.signature)
  )
    throw new TypeError("Invalid offline authorization.");
  const context = { ...bundle.context };
  validateOfflineEnvelopeContext(context);
  validateOfflineEnvelopeContext(expectedContext);
  for (const field of Object.keys(context) as (keyof OfflineEnvelopeContext)[])
    if (context[field] !== expectedContext[field])
      throw new Error("Offline authorization binding mismatch.");
  const time = now.getTime();
  if (
    !Number.isFinite(time) ||
    time < Date.parse(context.asOf) ||
    time >= Date.parse(context.expiresAt) ||
    Date.parse(context.expiresAt) - Date.parse(context.asOf) > 86_400_000
  )
    throw new Error("Offline authorization expired or invalid.");
  const payload = authorizationPayload(context, bundle.plan, bundle.authorization.keyId);
  const plan = projectOfflinePlan(bundle.plan);
  const signature = Uint8Array.from(
    atob(bundle.authorization.signature.replaceAll("-", "+").replaceAll("_", "/") + "=="),
    (char) => char.charCodeAt(0),
  );
  try {
    if (
      !(await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        publicKey,
        signature,
        payload as Uint8Array<ArrayBuffer>,
      ))
    )
      throw new Error("Offline authorization signature is invalid.");
    return plan;
  } finally {
    payload.fill(0);
  }
}
