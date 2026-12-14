import assert from "node:assert/strict";
import test from "node:test";
import { getEventListeners } from "node:events";
import { createWorld, trait } from "koota";
import {
  createInteractionScope,
  InScope,
  Represents,
  Inspectable,
  Selectable,
  HighlightTarget,
  TargetPresentation,
} from "./selection.ts";

test("logical identity survives virtualization, explicit release clears every representation", () => {
  const scope = createInteractionScope("virtual");
  const logical = scope.target("reserve");
  const first = scope.attachTarget(logical, [Selectable, HighlightTarget]);
  first.selectable!.events.activate();
  first.dispose();
  assert.equal(scope.getSnapshot().pinnedId, "reserve");
  const next = scope.attachTarget(logical, [HighlightTarget]);
  assert.equal(next.target, logical);
  assert.equal(next.highlightTarget!.isHighlighted(), true);
  assert.equal(next.entity.has(InScope(scope.entity)), true);
  assert.equal(next.entity.targetFor(Represents), logical);
  let updates = 0;
  scope.subscribeTarget("reserve", () => updates++);
  scope.releaseTarget("reserve");
  assert.equal(scope.getSnapshot().selectedId, null);
  assert.equal(scope.getTargetState("reserve"), 0);
  assert.equal(updates, 1);
  assert.equal(next.entity.isAlive(), false);
  assert.doesNotThrow(() => next.dispose());
  assert.notEqual(scope.target("reserve"), logical);
  scope.dispose();
});

test("a stale leave or blur cannot clear a newer representation's inspection", () => {
  const scope = createInteractionScope("origin");
  const first = scope.attach("one", [Inspectable]);
  const second = scope.attach("one", [Inspectable]);
  first.inspectable!.events.pointerEnter();
  second.inspectable!.events.pointerEnter();
  first.inspectable!.events.pointerLeave();
  assert.equal(scope.getSnapshot().selectedId, "one");
  second.inspectable!.events.pointerLeave();
  assert.equal(scope.getSnapshot().selectedId, null);
  first.inspectable!.events.focus();
  second.inspectable!.events.focus();
  first.inspectable!.events.blur();
  assert.equal(scope.getSnapshot().source, "focus");
  scope.dispose();
});

test("committed listeners see both old and new target traits settled before reentrant inputs", () => {
  const scope = createInteractionScope("commit");
  const a = scope.target("a"),
    b = scope.target("b");
  scope.hover("a");
  const seen: string[] = [];
  scope.subscribeTarget(
    "a",
    () => {
      assert.equal(a.get(TargetPresentation)!.selected, false);
      assert.equal(b.get(TargetPresentation)!.selected, true);
      seen.push(scope.getSnapshot().selectedId!);
      scope.pin("b");
    },
    { signal: AbortSignal.timeout(1000) },
  );
  scope.subscribeEvent((event) => seen.push(event.kind));
  scope.hover("b");
  assert.deepEqual(seen, ["b", "hover", "pin"]);
  scope.dispose();
});

test("subscriber failures do not prevent sibling delivery or poison the next dispatch", () => {
  const scope = createInteractionScope("failure");
  scope.target("a");
  scope.target("b");
  let sibling = 0;
  const removeFailure = scope.subscribe(() => {
    throw new Error("test observer");
  });
  scope.subscribe(() => sibling++);
  assert.throws(() => scope.hover("a"), AggregateError);
  assert.equal(sibling, 1);
  assert.equal(scope.getSnapshot().selectedId, "a");
  removeFailure();
  assert.doesNotThrow(() => scope.hover("b"));
  assert.equal(sibling, 2);
  scope.dispose();
});

test("extension channels deliver after every extension system finishes and dispose with their scope", () => {
  const world = createWorld();
  const scope = createInteractionScope("extensions", world);
  const Extension = trait({ value: 0 });
  const first = scope.attach("a", [HighlightTarget]);
  const second = scope.attach("b", [HighlightTarget]);
  first.entity.add(Extension);
  second.entity.add(Extension);
  const channel = scope.createChannel(Extension);
  const store = channel.observe(first.entity);
  const seen: number[] = [];
  store.subscribe(() => seen.push(second.entity.get(Extension)!.value));
  scope.addSystem(() => {
    first.entity.set(Extension, { value: 1 });
    second.entity.set(Extension, { value: 2 });
  });
  scope.hover("a");
  assert.deepEqual(seen, [2]);
  const retained = store.getSnapshot();
  scope.dispose();
  assert.equal(world.isInitialized, true);
  assert.equal(store.getSnapshot(), retained);
  assert.throws(() => scope.createChannel(Extension), /disposed/);
  world.destroy();
});

test("released targets and detached extension views retire channels after terminal delivery", () => {
  const scope = createInteractionScope("retire");
  const Extra = trait({ value: 0 });
  const target = scope.target("churn");
  const view = scope.attachTarget(target, [Extra]);
  const targetStore = scope.observeTarget(target);
  const viewStore = scope.createChannel(Extra).observe(view.entity);
  const controller = new AbortController();
  const terminal: unknown[] = [];
  targetStore.subscribe(() => terminal.push(targetStore.getSnapshot()), {
    signal: controller.signal,
  });
  viewStore.subscribe(() => terminal.push(viewStore.getSnapshot()), { signal: controller.signal });
  assert.equal(getEventListeners(controller.signal, "abort").length, 2);
  scope.releaseTarget("churn");
  assert.deepEqual(terminal, [undefined, undefined]);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  targetStore.subscribe(() => {}, { signal: controller.signal });
  viewStore.subscribe(() => {}, { signal: controller.signal });
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  const next = scope.attachTarget(scope.target("next"), [Extra]);
  const nextStore = scope.createChannel(Extra).observe(next.entity);
  nextStore.subscribe(() => {}, { signal: controller.signal });
  next.dispose();
  assert.equal(nextStore.getSnapshot(), undefined);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  scope.dispose();
});

test("system failures isolate peers and release resources without rollback claims", () => {
  const scope = createInteractionScope("system-errors");
  const controller = new AbortController();
  const target = scope.target("a");
  let peer = 0;
  const unsubscribe = scope.addSystem(
    () => {
      throw new Error("extension");
    },
    { signal: controller.signal },
  );
  scope.addSystem(() => peer++, { signal: controller.signal });
  assert.throws(() => scope.attachTarget(target, [Inspectable]), AggregateError);
  assert.equal(scope.world.query(InScope(scope.entity), Represents(target)).length, 0);
  assert.equal(peer, 1);
  assert.throws(() => scope.releaseTarget("a"), AggregateError);
  assert.equal(target.isAlive(), false);
  assert.equal(scope.getSnapshot().selectedId, null);
  assert.equal(peer, 2);
  unsubscribe();
  scope.dispose();
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
});
