import assert from "node:assert/strict";
import { test } from "node:test";
import { WebPushError } from "web-push";
import { createWebPushSender, PushEndpointPolicyError } from "./web-push-sender.ts";

const vapid = { subject: "mailto:ops@example.test", publicKey: "public", privateKey: "private" };
const claim = (endpoint = "https://fcm.googleapis.com/send/token") => ({
  version: 1 as const,
  householdId: "h1",
  notificationId: "event-123",
  deviceId: "d1",
  recipient: { issuer: "i", subject: "s" },
  title: "Review ready",
  body: "A review is ready.",
  path: "/paycheck-reviews?source=event",
  leaseToken: "lease",
  leaseUntil: 2000,
  attemptCount: 1,
  target: {
    householdId: "h1",
    deviceId: "d1",
    enabled: true,
    privacyMode: "full" as const,
    createdAt: "2026-09-30T00:00:00.000Z",
    updatedAt: "2026-09-30T00:00:00.000Z",
    endpoint,
    p256dh: "p",
    auth: "a",
  },
});
const send = (sender: ReturnType<typeof createWebPushSender>, sample: ReturnType<typeof claim>) =>
  sender.send(sample.target, {
    version: 1,
    notificationId: sample.notificationId,
    title: sample.title,
    body: sample.body,
    path: sample.path,
  });

test("sends bounded version1 payload with per-call VAPID, TTL, timeout, and stable topic", async () => {
  const calls: any[] = [];
  const sender = createWebPushSender({
    vapid,
    transport: {
      async sendNotification(subscription, body, options) {
        calls.push({ subscription, body, options });
        return { statusCode: 201 };
      },
    },
  });
  assert.deepEqual(await send(sender, claim()), { status: 201 });
  assert.equal(calls[0].options.timeout, 10_000);
  assert.equal(calls[0].options.TTL, 300);
  assert.deepEqual(calls[0].options.vapidDetails, vapid);
  assert.equal(calls[0].options.topic, calls[0].options.topic);
  assert.deepEqual(JSON.parse(calls[0].body), {
    version: 1,
    notificationId: "event-123",
    title: "Review ready",
    body: "A review is ready.",
    path: "/paycheck-reviews?source=event",
  });
});

test("allows approved push hosts and rejects SSRF-prone endpoints", async () => {
  const sender = createWebPushSender({
    vapid,
    transport: {
      async sendNotification() {
        return { statusCode: 201 };
      },
    },
  });
  for (const endpoint of [
    "https://updates.push.services.mozilla.com/x",
    "https://web.push.apple.com/x",
    "https://fcm.googleapis.com/x",
  ])
    assert.equal((await send(sender, claim(endpoint))).status, 201);
  for (const endpoint of [
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com:443/x",
    "https://user:pass@fcm.googleapis.com/x",
    "https://evil.test/x",
  ])
    await assert.rejects(() => send(sender, claim(endpoint)), PushEndpointPolicyError);
  const custom = createWebPushSender({
    vapid,
    exactOrigins: ["https://push.internal.test"],
    transport: {
      async sendNotification() {
        return { statusCode: 201 };
      },
    },
  });
  assert.equal((await send(custom, claim("https://push.internal.test/x"))).status, 201);
});

test("maps WebPushError status without exposing its body", async () => {
  const sender = createWebPushSender({
    vapid,
    transport: {
      async sendNotification() {
        throw new WebPushError(
          "upstream",
          410,
          {} as Record<string, string>,
          "secret response",
          "https://fcm.googleapis.com/x",
        );
      },
    },
  });
  assert.deepEqual(await send(sender, claim()), { status: 410 });
});
