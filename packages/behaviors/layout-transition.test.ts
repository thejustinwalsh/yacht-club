import assert from "node:assert/strict";
import test from "node:test";
import { createWorld } from "koota";
import {
  beginLayoutTransition,
  createLayoutTransitionScope,
  LayoutTransition,
  reduceLayoutTransition,
  type LayoutTransitionSnapshot,
} from "./layout-transition.ts";

const initial: LayoutTransitionSnapshot = {
  scopeId: "overview",
  phase: "settled",
  reason: "initial",
  revision: 0,
};

test("layout transitions are finite, event driven, and revisioned", () => {
  const entering = reduceLayoutTransition(initial, { type: "begin", reason: "data" });
  assert.deepEqual(entering, {
    scopeId: "overview",
    phase: "entering",
    reason: "data",
    revision: 1,
  });
  assert.deepEqual(reduceLayoutTransition(entering, { type: "settle" }), {
    ...entering,
    phase: "settled",
    revision: 2,
  });
  assert.strictEqual(reduceLayoutTransition(initial, { type: "cancel" }), initial);
});

test("layout scope publishes transitions and tears down safely", () => {
  const world = createWorld({ traits: [] });
  const scope = createLayoutTransitionScope("overview", world);
  let notifications = 0;
  scope.subscribe(() => notifications++);
  assert.equal(scope.dispatch({ type: "begin", reason: "resize" }), true);
  assert.equal(scope.getSnapshot().phase, "entering");
  assert.equal(notifications, 1);
  scope.dispose();
  assert.equal(scope.dispatch({ type: "settle" }), false);
  assert.equal(notifications, 1);
  assert.equal(world.query(LayoutTransition).length, 0);
  world.destroy();
});

test("hidden and reduced motion surfaces avoid queued layout work", () => {
  const world = createWorld({ traits: [] });
  const scope = createLayoutTransitionScope("overview", world);
  assert.equal(beginLayoutTransition(scope, { hidden: true, reason: "data" }), false);
  assert.equal(scope.getSnapshot().phase, "settled");
  assert.equal(beginLayoutTransition(scope, { reducedMotion: true, reason: "data" }), true);
  assert.equal(scope.getSnapshot().phase, "settled");
  assert.equal(scope.getSnapshot().revision, 2);
  scope.dispose();
  world.destroy();
});

test("route entities share a host without overwriting each other and tolerate provider replacement", () => {
  const world = createWorld({ traits: [] });
  const first = createLayoutTransitionScope("plan", world);
  const second = createLayoutTransitionScope("mortgage", world);
  first.dispatch({ type: "begin", reason: "data" });
  assert.equal(second.getSnapshot().phase, "settled");
  assert.equal(world.query(LayoutTransition).length, 2);
  first.dispose();
  assert.equal(world.query(LayoutTransition).length, 1);
  world.destroy();
  assert.equal(second.dispatch({ type: "begin" }), false);
  second.dispose();
});
