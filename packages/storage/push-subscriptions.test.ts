import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  PUSH_SUBSCRIPTIONS_MIGRATION_SQL,
  PushSubscriptionEndpointConflictError,
  PushSubscriptionNotFoundError,
  PushSubscriptionOwnershipConflictError,
  PushSubscriptionRequestConflictError,
  PushSubscriptionStore,
} from "./push-subscriptions.ts";

const crypto = {
  seal(value: { endpoint: string; p256dh: string; auth: string }) {
    return JSON.stringify(value);
  },
  open(value: string) {
    return JSON.parse(value) as { endpoint: string; p256dh: string; auth: string };
  },
};

const actor = { issuer: "https://issuer.test", subject: "owner" };
const other = { issuer: "https://issuer.test", subject: "other" };
const input = (overrides: Record<string, unknown> = {}) => ({
  householdId: "household-1",
  actor,
  deviceId: "device-1",
  endpoint: "https://push.example.test/send/token-1",
  p256dh: Buffer.alloc(65, 7).toString("base64url"),
  auth: Buffer.alloc(16, 9).toString("base64url"),
  enabled: true,
  privacyMode: "minimal" as const,
  requestId: "request-1",
  now: "2026-09-30T12:00:00.000Z",
  ...overrides,
});
function fixture() {
  const database = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  database.exec(
    "CREATE TABLE households(id TEXT PRIMARY KEY); INSERT INTO households VALUES ('household-1'),('household-2');",
  );
  database.exec(PUSH_SUBSCRIPTIONS_MIGRATION_SQL);
  return { database, store: new PushSubscriptionStore(database, crypto) };
}

test("stores credentials privately, scopes reads to the verified actor, and replays a registration", () => {
  const { database, store } = fixture();
  const first = store.register(input());
  assert.equal(first.replayed, false);
  assert.deepEqual(first.subscription, {
    householdId: "household-1",
    deviceId: "device-1",
    enabled: true,
    privacyMode: "minimal",
    createdAt: "2026-09-30T12:00:00.000Z",
    updatedAt: "2026-09-30T12:00:00.000Z",
  });
  assert.deepEqual(store.listOwn("household-1", other), []);
  const replay = store.register(input({ now: "2026-09-30T13:00:00.000Z" }));
  assert.equal(replay.replayed, true);
  assert.equal(replay.subscription.updatedAt, first.subscription.updatedAt);
  const privateRow = database
    .prepare("SELECT endpoint_hash,credential_envelope FROM push_subscriptions")
    .get() as Record<string, string>;
  assert.equal(privateRow.endpoint_hash.length, 64);
  assert.match(privateRow.credential_envelope, /push\.example/);
});

test("rejects ownership and endpoint collisions, and preserves preference updates", () => {
  const { store } = fixture();
  store.register(input());
  assert.throws(
    () => store.register(input({ actor: other, requestId: "request-2" })),
    PushSubscriptionOwnershipConflictError,
  );
  assert.throws(
    () => store.register(input({ deviceId: "device-2", requestId: "request-3" })),
    PushSubscriptionEndpointConflictError,
  );
  const updated = store.updatePreferences({
    householdId: "household-1",
    actor,
    deviceId: "device-1",
    enabled: false,
    privacyMode: "full",
    requestId: "request-4",
    now: "2026-09-30T14:00:00.000Z",
  });
  assert.equal(updated.subscription.enabled, false);
  assert.equal(updated.subscription.privacyMode, "full");
  assert.equal(store.listOwn("household-1", actor).length, 1);
});

test("rejects request reuse with changed payload and cross-household access", () => {
  const { store } = fixture();
  store.register(input());
  assert.throws(
    () => store.register(input({ endpoint: "https://push.example.test/send/other" })),
    PushSubscriptionRequestConflictError,
  );
  assert.deepEqual(store.listOwn("household-2", actor), []);
  assert.throws(
    () =>
      store.updatePreferences({
        householdId: "household-2",
        actor,
        deviceId: "device-1",
        enabled: false,
        privacyMode: "full",
        requestId: "other-request",
        now: "2026-09-30T14:00:00.000Z",
      }),
    PushSubscriptionNotFoundError,
  );
});

test("requires HTTPS endpoint and rejects credential-bearing URLs", () => {
  const { store } = fixture();
  assert.throws(
    () => store.register(input({ endpoint: "http://push.example.test/token" })),
    /HTTPS/,
  );
  assert.throws(
    () =>
      store.register(
        input({ endpoint: "https://user:pass@push.example.test/token", requestId: "request-2" }),
      ),
    /HTTPS/,
  );
});

test("soft revocation preserves request receipts and keeps delivery credentials internal", () => {
  const { database, store } = fixture();
  store.register(input());
  const revoked = store.remove({
    householdId: "household-1",
    actor,
    deviceId: "device-1",
    requestId: "revoke-1",
    now: "2026-09-30T15:00:00.000Z",
  });
  assert.equal(revoked, undefined);
  assert.equal(store.getOwn("household-1", actor, "device-1")?.enabled, false);
  assert.equal(
    store.getDeliveryTarget("household-1", actor, "device-1")?.endpoint,
    "https://push.example.test/send/token-1",
  );
  store.remove({
    householdId: "household-1",
    actor,
    deviceId: "device-1",
    requestId: "revoke-1",
    now: "2026-09-30T16:00:00.000Z",
  });
  assert.equal(
    (
      database.prepare("SELECT COUNT(*) AS count FROM push_subscription_requests").get() as {
        count: number;
      }
    ).count,
    2,
  );
});
