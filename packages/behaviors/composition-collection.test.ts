import assert from "node:assert/strict";
import test from "node:test";
import { createComposition } from "./composition.ts";
import { bindCollection } from "./composition-collection.ts";
import { Inspectable, Selectable, HighlightTarget, TargetPresentation } from "./selection.ts";

const traits = [Inspectable, Selectable, HighlightTarget, TargetPresentation];
const make = () => createComposition({ traits, commands: [], behaviors: [] });

test("geometry input and independently bound DOM representation share one logical item", () => {
  const owner = make();
  const plot = bindCollection(owner, traits, ["candle:1", "candle:2"]);
  const readout = bindCollection(owner, traits, ["candle:1", "candle:2"]);
  const row = owner.entity("candle:1", traits);
  const binding = owner.bind(row, traits);
  plot.read().select("candle:1");
  assert.equal(owner.read(row, TargetPresentation)?.pinned, true);
  assert.equal(readout.read().selectedId, "candle:1");
  const pinned = readout.read();
  plot.read().inspect("candle:2");
  assert.equal(readout.read(), pinned, "hover preserves pin and immutable snapshot");
  binding.selectable?.events.keyDown("Escape");
  assert.equal(plot.read().pinnedId, null);
  binding.selectable?.events.activate();
  assert.equal(plot.read().selectedId, "candle:1");
  binding.dispose();
  plot.dispose();
  readout.dispose();
  owner.dispose();
});

test("membership updates notify even when a peer still owns the selected entity", () => {
  const owner = make();
  const first = bindCollection(owner, traits, ["a", "b"]);
  const peer = bindCollection(owner, traits, ["a", "b"]);
  first.read().select("a");
  let changes = 0;
  const stop = first.subscribe(() => changes++);
  const entity = owner.scope.target("a");
  first.reconcile(["b"]);
  assert.equal(first.read().selectedId, null);
  assert.equal(peer.read().selectedId, "a");
  assert.equal(entity.isAlive(), true);
  assert.equal(changes, 1);
  peer.reconcile(["b"]);
  assert.equal(entity.isAlive(), false);
  assert.equal(peer.read().selectedId, null);
  stop();
  first.dispose();
  peer.dispose();
  owner.dispose();
});

test("reorder preserves identity; adding and removing a window reconciles its owned keys", () => {
  const owner = make();
  const items = bindCollection<string>(owner, traits, ["a", "b"]);
  items.read().select("b");
  const selected = items.read();
  const b = owner.scope.target("b");
  items.reconcile(["b", "a", "c"]);
  assert.equal(items.read(), selected);
  assert.equal(owner.scope.target("b"), b);
  items.reconcile(["a", "c"]);
  assert.equal(items.read().selectedId, null);
  assert.equal(b.isAlive(), false);
  items.dispose();
  owner.dispose();
});

test("invalid keys fail before membership changes and stale input is rejected", () => {
  const owner = make();
  const items = bindCollection<string>(owner, traits, ["a"]);
  items.read().select("a");
  assert.throws(() => items.reconcile(["a", "a"]), /unique/);
  assert.throws(() => items.reconcile([""]), /non-empty/);
  assert.equal(items.read().selectedId, "a");
  assert.throws(() => items.read().select("missing"), /declared keys/);
  assert.equal(items.read().selectedId, "a");
  items.dispose();
  owner.dispose();
});

test("view remount retains state and late teardown is safe after owner disposal", () => {
  const owner = make();
  const first = bindCollection(owner, traits, ["a"]);
  first.read().select("a");
  first.dispose();
  first.dispose();
  const second = bindCollection(owner, traits, ["a"]);
  assert.equal(second.read().pinnedId, "a");
  owner.dispose();
  assert.doesNotThrow(() => second.dispose());
  assert.doesNotThrow(() => second.read().select("a"));
});
