import assert from "node:assert/strict";
import test from "node:test";
import { createWorld, trait } from "koota";
import { createNotificationBatch, createTraitChannel } from "./trait-channel.ts";

const Value = trait({ value: 0 });
test("trait channels keep stable immutable snapshots and route changes only to their entity", () => {
  const world = createWorld();
  const a = world.spawn(Value),
    b = world.spawn(Value);
  const channel = createTraitChannel(world, Value);
  const first = channel.observe(a),
    second = channel.observe(b);
  const initial = first.getSnapshot();
  assert.equal(first.getSnapshot(), initial);
  assert.equal(Object.isFrozen(initial), true);
  let aCalls = 0,
    bCalls = 0;
  first.subscribe(() => aCalls++);
  second.subscribe(() => bCalls++);
  a.set(Value, { value: 1 });
  assert.equal(aCalls, 1);
  assert.equal(bCalls, 0);
  assert.equal(initial?.value, 0);
  assert.equal(first.getSnapshot()?.value, 1);
  assert.notEqual(first.getSnapshot(), initial);
  a.remove(Value);
  assert.equal(first.getSnapshot(), undefined);
  a.add(Value({ value: 2 }));
  assert.equal(first.getSnapshot()?.value, 2);
  const retained = first.getSnapshot();
  channel.dispose();
  a.set(Value, { value: 3 });
  assert.equal(first.getSnapshot(), retained);
  world.destroy();
});

test("AbortSignal and unsubscription during delivery stop observers without affecting peers", () => {
  const world = createWorld();
  const entity = world.spawn(Value);
  const channel = createTraitChannel(world, Value),
    store = channel.observe(entity);
  const controller = new AbortController();
  let first = 0,
    second = 0;
  store.subscribe(() => {
    first++;
    controller.abort();
  });
  store.subscribe(() => second++, { signal: controller.signal });
  entity.set(Value, { value: 1 });
  entity.set(Value, { value: 2 });
  assert.equal(first, 2);
  assert.equal(second, 0);
  store.subscribe(() => second++, { signal: controller.signal });
  entity.set(Value, { value: 3 });
  assert.equal(second, 0);
  channel.dispose();
  world.destroy();
});

test("a shared notification batch coalesces updates and reveals only the final state", () => {
  const world = createWorld(),
    batch = createNotificationBatch();
  const a = world.spawn(Value),
    b = world.spawn(Value);
  const channel = createTraitChannel(world, Value, batch);
  const store = channel.observe(a);
  let calls = 0;
  store.subscribe(() => {
    calls++;
    assert.equal(b.get(Value)?.value, 3);
  });
  batch.batch(() => {
    a.set(Value, { value: 1 });
    a.set(Value, { value: 2 });
    b.set(Value, { value: 3 });
  });
  assert.equal(calls, 1);
  assert.equal(store.getSnapshot()?.value, 2);
  channel.dispose();
  world.destroy();
});
