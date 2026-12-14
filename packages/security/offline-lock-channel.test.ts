import assert from "node:assert/strict";
import test from "node:test";
import { createOfflineLockChannel } from "./offline-lock-channel.ts";

class Channel extends EventTarget {
  messages: unknown[] = [];
  closed = false;
  postMessage(value: unknown) {
    if (this.closed) throw new Error("Closed");
    this.messages.push(value);
  }
  close() {
    this.closed = true;
  }
  receive(value: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data: value }));
  }
}

test("cross-tab lock is scoped, exact, one-way, and disposed without leaking data", () => {
  const channel = new Channel();
  let locks = 0;
  const control = createOfflineLockChannel({
    householdBinding: "synthetic-binding",
    lock: () => {
      locks++;
    },
    createChannel: () => channel,
  });
  const signal = { type: "offline-lock", version: 1, householdBinding: "synthetic-binding" };
  for (const invalid of [
    null,
    { ...signal, version: 2 },
    { ...signal, householdBinding: "other" },
    { ...signal, data: "extra" },
    { ...signal, type: "unlock" },
  ])
    channel.receive(invalid);
  assert.equal(locks, 0);
  channel.receive(signal);
  assert.equal(locks, 1);
  assert.deepEqual(channel.messages, []);
  control.lock();
  assert.equal(locks, 2);
  assert.deepEqual(channel.messages, [signal]);
  channel.close();
  control.lock();
  assert.equal(locks, 3);
  control.dispose();
  assert.equal(locks, 4);
  channel.receive(signal);
  control.dispose();
  control.lock();
  assert.equal(locks, 4);
});
