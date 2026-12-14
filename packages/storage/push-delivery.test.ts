import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  PUSH_DELIVERY_MIGRATION_SQL,
  PushDeliveryLeaseError,
  PushDeliveryRequestConflictError,
  PushDeliveryStore,
} from "./push-delivery.ts";
import { PUSH_SUBSCRIPTIONS_MIGRATION_SQL, PushSubscriptionStore } from "./push-subscriptions.ts";

const actor = { issuer: "issuer", subject: "subject" };
const crypto = {
  seal: (value: object) => JSON.stringify(value),
  open: (value: string) => JSON.parse(value) as { endpoint: string; p256dh: string; auth: string },
};
function fixture() {
  const database = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  database.exec(
    "CREATE TABLE households(id TEXT PRIMARY KEY); INSERT INTO households VALUES ('h1');",
  );
  database.exec(PUSH_SUBSCRIPTIONS_MIGRATION_SQL);
  database.exec(PUSH_DELIVERY_MIGRATION_SQL);
  const subscriptions = new PushSubscriptionStore(database, crypto);
  subscriptions.register({
    householdId: "h1",
    actor,
    deviceId: "d1",
    endpoint: "https://push.example.test/x",
    p256dh: Buffer.alloc(65, 1).toString("base64url"),
    auth: Buffer.alloc(16, 2).toString("base64url"),
    enabled: true,
    privacyMode: "minimal",
    requestId: "r1",
    now: "2026-09-30T12:00:00.000Z",
  });
  return { database, store: new PushDeliveryStore(database, crypto) };
}

test("deduplicates logical intents, claims with a fence, and handles gone endpoints", () => {
  const { database, store } = fixture();
  const input = {
    version: 1 as const,
    householdId: "h1",
    notificationId: "event-1",
    recipient: actor,
    deviceIds: ["d1"],
    title: "Review",
    body: "A review is ready.",
    path: "/paycheck-reviews",
    nowMs: 1_000,
  };
  store.enqueue(input);
  store.enqueue(input);
  assert.throws(
    () => store.enqueue({ ...input, deviceIds: ["d1", "d2"] }),
    PushDeliveryRequestConflictError,
  );
  const claims = store.claim(1_000);
  assert.equal(claims.length, 1);
  const claim = claims[0]!;
  assert.equal(claim.recipient.subject, "subject");
  assert.equal(claim.target.endpoint, "https://push.example.test/x");
  store.finish({
    householdId: "h1",
    notificationId: "event-1",
    deviceId: "d1",
    leaseToken: claim.leaseToken,
    outcome: "gone",
    status: 410,
    nowMs: 1_001,
  });
  assert.equal(
    (database.prepare("SELECT state FROM push_notification_deliveries").get() as { state: string })
      .state,
    "disabled",
  );
  assert.equal(
    (database.prepare("SELECT enabled FROM push_subscriptions").get() as { enabled: number })
      .enabled,
    0,
  );
});

test("rejects traversal and external notification paths", () => {
  const { store } = fixture();
  assert.throws(
    () =>
      store.enqueue({
        version: 1,
        householdId: "h1",
        notificationId: "unsafe",
        recipient: actor,
        deviceIds: ["d1"],
        title: "Review",
        body: "Ready",
        path: "/paycheck-reviews/../api/ledger",
        nowMs: 1_000,
      }),
    /Path/,
  );
  assert.throws(
    () =>
      store.enqueue({
        version: 1,
        householdId: "h1",
        notificationId: "external",
        recipient: actor,
        deviceIds: ["d1"],
        title: "Review",
        body: "Ready",
        path: "https://evil.test",
        nowMs: 1_000,
      }),
    /Path/,
  );
});

test("rejects stale lease completion", () => {
  const { store } = fixture();
  store.enqueue({
    version: 1,
    householdId: "h1",
    notificationId: "event-2",
    recipient: actor,
    deviceIds: ["d1"],
    title: "Review",
    body: "A review is ready.",
    path: "/paycheck-reviews",
    nowMs: 1_000,
  });
  const claim = store.claim(1_000, 1, 1_000)[0]!;
  assert.throws(
    () =>
      store.finish({
        householdId: "h1",
        notificationId: "event-2",
        deviceId: "d1",
        leaseToken: claim.leaseToken,
        outcome: "succeeded",
        nowMs: 2_001,
      }),
    PushDeliveryLeaseError,
  );
});
