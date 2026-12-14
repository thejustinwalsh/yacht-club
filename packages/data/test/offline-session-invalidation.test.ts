import assert from "node:assert/strict";
import test from "node:test";
import { broadcastOfflineSessionInvalidation } from "../src/offline-session-invalidation.ts";

class StorageReader {
  readonly value: string | null;
  constructor(value: string | null) {
    this.value = value;
  }
  getItem(key: string): string | null {
    assert.equal(key, "yacht-club:offline-device");
    return this.value;
  }
}

class Channel extends EventTarget {
  messages: unknown[] = [];
  closed = false;
  postMessage(value: unknown) {
    if (this.closed) throw new Error("closed");
    this.messages.push(value);
  }
  close() {
    this.closed = true;
  }
}

test("broadcasts one scoped lock from a valid opaque pointer", () => {
  const channel = new Channel();
  const result = broadcastOfflineSessionInvalidation({
    storage: new StorageReader(
      JSON.stringify({ householdBinding: "household-a", deviceId: "device-a" }),
    ),
    createChannel: () => channel,
  });
  assert.equal(result, true);
  assert.deepEqual(channel.messages, [
    { type: "offline-lock", version: 1, householdBinding: "household-a" },
  ]);
  assert.equal(channel.closed, true);
});

test("ignores absent, malformed, oversized, and extra pointer fields", () => {
  const values = [
    null,
    "not-json",
    JSON.stringify({ householdBinding: "household-a" }),
    JSON.stringify({ householdBinding: "household-a", deviceId: "device-a", extra: true }),
    JSON.stringify({ householdBinding: "", deviceId: "device-a" }),
    JSON.stringify({ householdBinding: "household-a", deviceId: "x".repeat(257) }),
    JSON.stringify({ householdBinding: "household\n-a", deviceId: "device-a" }),
  ];
  for (const value of values)
    assert.equal(broadcastOfflineSessionInvalidation({ storage: new StorageReader(value) }), false);
});

test("unavailable browser storage or channel cannot prevent session clearing", () => {
  assert.equal(
    broadcastOfflineSessionInvalidation({
      storage: {
        getItem() {
          throw new Error("denied");
        },
      },
    }),
    false,
  );
  assert.equal(
    broadcastOfflineSessionInvalidation({
      storage: new StorageReader(
        JSON.stringify({ householdBinding: "household-a", deviceId: "device-a" }),
      ),
      createChannel() {
        throw new Error("unavailable");
      },
    }),
    false,
  );
});
