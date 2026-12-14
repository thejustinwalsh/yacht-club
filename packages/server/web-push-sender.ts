import { createHash } from "node:crypto";
import webPush, { WebPushError, type RequestOptions } from "web-push";
import type { PushDeliveryTarget } from "../storage/push-subscriptions.ts";
import type { PushVapidDetails } from "./push-vapid.ts";

export type WebPushTransport = Readonly<{
  sendNotification(
    subscription: Readonly<{ endpoint: string; keys: Readonly<{ p256dh: string; auth: string }> }>,
    payload: string,
    options: RequestOptions,
  ): Promise<Readonly<{ statusCode: number }>>;
}>;
export class PushEndpointPolicyError extends Error {
  override name = "PushEndpointPolicyError";
}
export class PushSenderError extends Error {
  override name = "PushSenderError";
}
const DEFAULT_HOSTS = ["push.apple.com", "fcm.googleapis.com", "push.services.mozilla.com"];
function endpoint(value: string, exactOrigins: readonly string[]): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PushEndpointPolicyError("Push endpoint is invalid.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    /^https:\/\/[^/]*:\d+(?:\/|$)/i.test(value)
  )
    throw new PushEndpointPolicyError("Push endpoint policy rejected the URL.");
  const origin = url.origin;
  const exact = exactOrigins.some((allowed) => allowed === origin);
  const host = url.hostname.toLowerCase();
  const allowed = DEFAULT_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  if (!exact && !allowed) throw new PushEndpointPolicyError("Push endpoint host is not allowed.");
  return url.href;
}
function topic(householdId: string, notificationId: string): string {
  return createHash("sha256")
    .update(householdId)
    .update("\0")
    .update(notificationId)
    .digest("base64url")
    .slice(0, 32);
}
type SenderPayload = Readonly<{
  version: 1;
  notificationId: string;
  title: string;
  body: string;
  path: string;
}>;
function payload(value: SenderPayload): string {
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, "utf8") > 4096)
    throw new TypeError("Push payload is too large.");
  return serialized;
}

export function createWebPushSender(
  options: Readonly<{
    vapid: PushVapidDetails;
    transport?: WebPushTransport;
    exactOrigins?: readonly string[];
    timeoutMs?: number;
    ttlSeconds?: number;
  }>,
) {
  const transport = options.transport ?? webPush;
  const exactOrigins = options.exactOrigins ?? [];
  const timeoutMs = options.timeoutMs ?? 10_000;
  const ttlSeconds = options.ttlSeconds ?? 300;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 30_000)
    throw new TypeError("Push timeout is invalid.");
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 0 || ttlSeconds > 86_400)
    throw new TypeError("Push TTL is invalid.");
  return Object.freeze({
    async send(
      target: PushDeliveryTarget,
      value: SenderPayload,
    ): Promise<Readonly<{ status: number }>> {
      const targetEndpoint = endpoint(target.endpoint, exactOrigins);
      const body = payload(value);
      const requestOptions: RequestOptions = {
        vapidDetails: {
          subject: options.vapid.subject,
          publicKey: options.vapid.publicKey,
          privateKey: options.vapid.privateKey,
        },
        timeout: timeoutMs,
        TTL: ttlSeconds,
        topic: topic(target.householdId, value.notificationId),
      };
      try {
        const result = await transport.sendNotification(
          {
            endpoint: targetEndpoint,
            keys: { p256dh: target.p256dh, auth: target.auth },
          },
          body,
          requestOptions,
        );
        return { status: result.statusCode };
      } catch (error) {
        if (error instanceof WebPushError) return { status: error.statusCode };
        throw new PushSenderError("Push delivery failed.");
      }
    },
  });
}
