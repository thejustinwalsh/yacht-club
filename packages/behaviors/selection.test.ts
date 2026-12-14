import { strict as assert } from "node:assert";
import test from "node:test";
import { createWorld } from "koota";
import {
  HighlightTarget,
  Inspectable,
  Selectable,
  Selected,
  createAllocationSelectionScope,
} from "./selection.ts";

test("linked chart and table targets share hover, pin precedence, and clear", () => {
  const scope = createAllocationSelectionScope("allocation-2026-10");
  const chart = scope.attach("rent", [Inspectable, Selectable, HighlightTarget]);
  const table = scope.attach("rent", [Inspectable, HighlightTarget]);
  const groceries = scope.attach("groceries", [Inspectable, Selectable, HighlightTarget]);

  chart.inspectable!.events.pointerEnter();
  assert.deepEqual(scope.getSnapshot().selectedId, "rent");
  assert.equal(scope.getSnapshot().source, "hover");
  assert.equal(chart.highlightTarget!.isHighlighted(), true);
  assert.equal(table.highlightTarget!.isHighlighted(), true);

  chart.selectable!.events.activate();
  groceries.inspectable!.events.pointerEnter();
  assert.equal(scope.getSnapshot().selectedId, "rent");
  assert.equal(scope.getSnapshot().source, "pinned");
  assert.equal(groceries.highlightTarget!.isHighlighted(), false);

  chart.selectable!.events.keyDown("Escape");
  assert.equal(scope.getSnapshot().selectedId, null);
  assert.equal(chart.highlightTarget!.isHighlighted(), false);

  scope.dispose();
});

test("keyboard focus is inspectable and an unmounted linked target does not clear its peer", () => {
  const scope = createAllocationSelectionScope("allocation-2026-11");
  const chart = scope.attach("savings", [Inspectable, Selectable, HighlightTarget]);
  const table = scope.attach("savings", [Inspectable, HighlightTarget]);

  chart.inspectable!.events.focus();
  assert.equal(scope.getSnapshot().selectedId, "savings");
  assert.equal(scope.getSnapshot().source, "focus");

  chart.selectable!.events.activate();
  chart.dispose();
  assert.equal(scope.getSnapshot().selectedId, "savings");
  assert.equal(table.highlightTarget!.isHighlighted(), true);

  table.dispose();
  assert.equal(scope.getSnapshot().selectedId, null);
  scope.dispose();
});

test("separate scopes never share a selected target ID and disposed capabilities are inert", () => {
  const first = createAllocationSelectionScope("first");
  const second = createAllocationSelectionScope("second");
  const firstTarget = first.attach("utilities", [Inspectable, HighlightTarget]);
  const secondTarget = second.attach("utilities", [Inspectable, HighlightTarget]);

  firstTarget.inspectable!.events.pointerEnter();
  assert.equal(firstTarget.highlightTarget!.isHighlighted(), true);
  assert.equal(secondTarget.highlightTarget!.isHighlighted(), false);

  firstTarget.dispose();
  firstTarget.inspectable!.events.pointerEnter();
  assert.equal(first.getSnapshot().selectedId, null);

  first.dispose();
  assert.throws(() => first.attach("after-logout", [Inspectable]), /disposed selection scope/);
  second.dispose();
});

test("attachment lifecycle publishes stable snapshots only when the scope changed", () => {
  const scope = createAllocationSelectionScope("reactive");
  const before = scope.getSnapshot();
  let publications = 0;
  const unsubscribe = scope.subscribe(() => publications++);

  const target = scope.attach("reserve", [Inspectable, HighlightTarget]);
  const afterAttach = scope.getSnapshot();
  assert.notEqual(afterAttach, before);
  assert.equal(afterAttach.revision, before.revision + 1);
  assert.equal(scope.getSnapshot(), afterAttach);

  target.dispose();
  assert.equal(publications, 2);
  assert.equal(scope.getSnapshot().revision, afterAttach.revision + 1);
  unsubscribe();
  scope.dispose();
});

test("child binding cleanup after parent scope cleanup is harmless", () => {
  const scope = createAllocationSelectionScope("parent-first-cleanup");
  const target = scope.attach("tax", [Inspectable, Selectable, HighlightTarget]);

  scope.dispose();
  assert.doesNotThrow(() => target.dispose());
  assert.doesNotThrow(() => target.dispose());
});

test("a late external-store snapshot stays safe after world disposal", () => {
  const scope = createAllocationSelectionScope("late-snapshot");
  const target = scope.attach("price", [Inspectable, Selectable]);
  target.selectable!.events.activate();
  const selected = scope.getSnapshot();
  scope.dispose();
  assert.doesNotThrow(() => scope.getSnapshot());
  assert.equal(scope.getSnapshot().selectedId, selected.selectedId);
});

test("selected trait source follows hover, focus, and pin on the same target", () => {
  const scope = createAllocationSelectionScope("same-target-source");
  const binding = scope.attach("reserve", [Inspectable, Selectable, HighlightTarget]);
  for (const [trigger, source] of [
    [() => binding.inspectable!.events.pointerEnter(), "hover"],
    [() => binding.inspectable!.events.focus(), "focus"],
    [() => binding.selectable!.events.activate(), "pinned"],
  ] as const) {
    trigger();
    const selected = [...scope.world.query(Selected)];
    assert.equal(selected.length, 1);
    assert.equal(selected[0].get(Selected)!.source, source);
  }
  scope.clear();
  assert.equal([...scope.world.query(Selected)].length, 0);
  scope.dispose();
});

test("many retained comparisons share one world without sharing selection or disposal", () => {
  const world = createWorld({ traits: [] });
  const scopes = Array.from({ length: 24 }, (_, index) =>
    createAllocationSelectionScope(`comparison-${index}`, world),
  );
  const bindings = scopes.map((scope) =>
    scope.attach("goal", [Inspectable, Selectable, HighlightTarget]),
  );
  scopes[7].pin("goal");
  assert.equal(bindings[7].highlightTarget!.isHighlighted(), true);
  assert.equal(bindings[8].highlightTarget!.isHighlighted(), false);
  assert.equal(scopes[8].getSnapshot().selectedId, null);
  scopes[0].dispose();
  assert.equal(world.isInitialized, true);
  scopes[8].hover("goal");
  assert.equal(scopes[8].getSnapshot().selectedId, "goal");
  assert.equal(scopes[7].getSnapshot().source, "pinned");
  const retained = scopes[7].getSnapshot();
  world.destroy();
  bindings[7].inspectable!.events.pointerEnter();
  assert.equal(scopes[7].getSnapshot(), retained);
  for (const binding of bindings) binding.dispose();
  for (const scope of scopes) scope.dispose();
});

test("duplicate display scope IDs remain isolated inside a shared world", () => {
  const world = createWorld({ traits: [] });
  const first = createAllocationSelectionScope("duplicate", world);
  const second = createAllocationSelectionScope("duplicate", world);
  const firstTarget = first.attach("goal", [Inspectable, Selectable, HighlightTarget]);
  const secondTarget = second.attach("goal", [Inspectable, Selectable, HighlightTarget]);

  firstTarget.selectable!.events.activate();

  assert.equal(first.getSnapshot().selectedId, "goal");
  assert.equal(second.getSnapshot().selectedId, null);
  assert.equal(firstTarget.highlightTarget!.isHighlighted(), true);
  assert.equal(secondTarget.highlightTarget!.isHighlighted(), false);
  assert.equal([...world.query(Selected)].length, 1);

  first.dispose();
  assert.equal(secondTarget.highlightTarget!.isHighlighted(), false);
  secondTarget.inspectable!.events.pointerEnter();
  assert.equal(secondTarget.highlightTarget!.isHighlighted(), true);
  second.dispose();
  world.destroy();
});

test("target subscriptions notify only when that target's selected or pinned state changes", () => {
  const scope = createAllocationSelectionScope("target-subscriptions");
  scope.attach("alpha", [Inspectable, HighlightTarget]);
  scope.attach("beta", [Inspectable, HighlightTarget]);
  let alphaUpdates = 0;
  let betaUpdates = 0;
  const unsubscribeAlpha = scope.subscribeTarget("alpha", () => alphaUpdates++);
  const unsubscribeBeta = scope.subscribeTarget("beta", () => betaUpdates++);

  scope.hover("alpha");
  assert.equal(scope.getTargetState("alpha"), 1);
  assert.equal(scope.getTargetState("beta"), 0);
  assert.equal(alphaUpdates, 1);
  assert.equal(betaUpdates, 0);

  scope.hover("beta");
  assert.equal(scope.getTargetState("alpha"), 0);
  assert.equal(scope.getTargetState("beta"), 1);
  assert.equal(alphaUpdates, 2);
  assert.equal(betaUpdates, 1);

  unsubscribeAlpha();
  unsubscribeBeta();
  scope.dispose();
});

test("legacy teardown releases each logical target after its final representation", () => {
  const scope = createAllocationSelectionScope("legacy-binding-counts");
  const sharedChart = scope.attach("shared", [Inspectable, HighlightTarget]);
  const sharedTable = scope.attach("shared", [Inspectable, HighlightTarget]);
  const transient = Array.from({ length: 1000 }, (_, index) =>
    scope.attach(`target-${index}`, [Inspectable, HighlightTarget]),
  );
  const transientTargets = transient.map((binding) => binding.target);

  sharedChart.inspectable!.events.pointerEnter();
  sharedChart.dispose();
  assert.equal(scope.getSnapshot().selectedId, "shared");
  assert.equal(sharedChart.entity.isAlive(), false);
  assert.equal(sharedChart.target.isAlive(), true);
  assert.equal(sharedTable.highlightTarget!.isHighlighted(), true);
  sharedTable.dispose();
  assert.equal(scope.getSnapshot().selectedId, null);
  assert.equal(sharedTable.entity.isAlive(), false);
  assert.equal(sharedTable.target.isAlive(), false);
  assert.notEqual(scope.target("shared"), sharedChart.target);

  for (const binding of transient) binding.dispose();
  for (const binding of transient) binding.dispose();
  assert.equal(
    transient.every((binding) => !binding.entity.isAlive()),
    true,
  );
  assert.equal(
    transientTargets.every((target) => !target.isAlive()),
    true,
  );
  assert.equal(scope.world.query(Selected).length, 0);
  assert.equal(scope.getSnapshot().selectedId, null);
  scope.dispose();
});

test("a detach callback can attach a fresh target generation without binding to the released entity", () => {
  const scope = createAllocationSelectionScope("reentrant-legacy-release");
  const original = scope.attach("reserve", [Inspectable, HighlightTarget]);
  let replacement: ReturnType<typeof scope.attach> | undefined;
  scope.addSystem((event, current) => {
    if (event.kind === "detach" && !replacement)
      replacement = current.attach("reserve", [Inspectable, HighlightTarget]);
  });

  original.dispose();

  assert.equal(original.entity.isAlive(), false);
  assert.equal(original.target.isAlive(), false);
  assert.ok(replacement);
  assert.notEqual(replacement.target, original.target);
  assert.equal(replacement.entity.isAlive(), true);
  assert.equal(scope.target("reserve"), replacement.target);
  replacement.dispose();
  scope.dispose();
});
