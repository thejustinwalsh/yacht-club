import assert from "node:assert/strict";
import { test } from "node:test";
import { createPushDeliveryService, PushRecipientNotAuthorizedError } from "./push-delivery.ts";

const claim = {
  version: 1 as const,
  householdId: "h1",
  notificationId: "n1",
  deviceId: "d1",
  recipient: { issuer: "i", subject: "s" },
  title: "Review",
  body: "Ready",
  path: "/paycheck-reviews",
  leaseToken: "lease",
  leaseUntil: 2000,
  attemptCount: 1,
  target: {
    householdId: "h1",
    deviceId: "d1",
    enabled: true,
    privacyMode: "minimal" as const,
    createdAt: "2026-09-30T00:00:00.000Z",
    updatedAt: "2026-09-30T00:00:00.000Z",
    endpoint: "https://push.example/x",
    p256dh: "p",
    auth: "a",
  },
};
function fixture(
  member = true,
  status = 201,
  privacyMode: "minimal" | "full" = "minimal",
  refresh = true,
) {
  const finished: unknown[] = [];
  const sent: unknown[] = [];
  const selectedClaim = { ...claim, target: { ...claim.target, privacyMode } };
  const store = {
    enqueue() {},
    claim() {
      return [selectedClaim];
    },
    refreshClaim() {
      return refresh ? selectedClaim.target : null;
    },
    finish(value: unknown) {
      finished.push(value);
    },
  };
  const memberships = {
    getMembership: async () => (member ? { householdId: "h1", role: "owner" as const } : null),
  };
  const sender = {
    async send(_target: unknown, payload: unknown) {
      sent.push(payload);
      return { status };
    },
  };
  return {
    service: createPushDeliveryService({ memberships, store, sender, nowMs: () => 1000 }),
    finished,
    sent,
  };
}

test("rechecks recipient membership and handles successful sender response", async () => {
  const f = fixture(true);
  const result = await f.service.deliverPending();
  assert.deepEqual(result, { claimed: 1, succeeded: 1, retried: 0, disabled: 0 });
  assert.deepEqual(f.finished, [
    {
      householdId: "h1",
      notificationId: "n1",
      deviceId: "d1",
      leaseToken: "lease",
      outcome: "succeeded",
      status: 201,
      nowMs: 1000,
    },
  ]);
});
test("sends redacted minimal payload and full payload only with full preference", async () => {
  const minimal = fixture(true, 201, "minimal");
  await minimal.service.deliverPending();
  assert.deepEqual(minimal.sent[0], {
    version: 1,
    notificationId: "n1",
    title: "Yacht Club review",
    body: "A household review is ready.",
    path: "/paycheck-reviews",
  });
  const full = fixture(true, 201, "full");
  await full.service.deliverPending();
  assert.deepEqual(full.sent[0], {
    version: 1,
    notificationId: "n1",
    title: "Review",
    body: "Ready",
    path: "/paycheck-reviews",
  });
});
test("does not send when the lease refresh loses the active subscription", async () => {
  const f = fixture(true, 201, "minimal", false);
  const result = await f.service.deliverPending();
  assert.equal(result.disabled, 1);
  assert.equal(f.sent.length, 0);
});
test("does not send after membership revocation", async () => {
  const f = fixture(false);
  await assert.rejects(
    () =>
      f.service.enqueue({
        version: 1,
        householdId: "h1",
        notificationId: "n2",
        recipient: claim.recipient,
        deviceIds: ["d1"],
        title: "Review",
        body: "Ready",
        path: "/paycheck-reviews",
      }),
    PushRecipientNotAuthorizedError,
  );
  const result = await f.service.deliverPending();
  assert.equal(result.disabled, 1);
});
test("maps 410 sender response to disabled delivery", async () => {
  const f = fixture(true, 410);
  const result = await f.service.deliverPending();
  assert.equal(result.disabled, 1);
  assert.equal((f.finished[0] as { outcome: string }).outcome, "gone");
});
