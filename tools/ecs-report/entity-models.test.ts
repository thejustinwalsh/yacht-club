import assert from "node:assert/strict";
import test from "node:test";
import { createWorld, trait } from "koota";
import {
  createEntityModel,
  derivePreview,
  Expansion,
  Preview,
  Selection,
  Shows,
  Viewport,
} from "./entity-models.ts";

test("one logical entity composes independently defined trait records", () => {
  const fixture = createEntityModel();
  fixture.update(() => fixture.note.set(Selection, { selected: true }));
  assert.equal(fixture.note.get(Preview)?.active, false);
  fixture.update(() => fixture.note.set(Expansion, { expanded: true }));
  assert.equal(fixture.note.get(Preview)?.active, true);
  assert.equal(fixture.other.get(Preview)?.active, false);
  fixture.dispose();
});

test("two representations share note state and retain separate viewport state", () => {
  const f = createEntityModel();
  const chart = f.connect(f.note, f.chart);
  const map = f.connect(f.note, f.map);
  let chartChanges = 0,
    mapChanges = 0;
  chart.viewport.subscribe(() => chartChanges++);
  map.viewport.subscribe(() => mapChanges++);
  f.update(() => f.chart.set(Viewport, { width: 1024, height: 300 }));
  assert.equal(chartChanges, 1);
  assert.equal(mapChanges, 0);
  assert.equal(map.viewport.getSnapshot()?.width, 300);
  f.update(() => {
    f.note.set(Selection, { selected: true });
    f.note.set(Expansion, { expanded: true });
  });
  assert.equal(chart.preview.getSnapshot()?.active, true);
  assert.equal(map.preview.getSnapshot()?.active, true);
  assert.equal(f.world.query(Shows(f.note)).length, 2);
  f.dispose();
});

test("discarding a representation leaves the shared logical state and other view intact", () => {
  const f = createEntityModel();
  f.update(() => {
    f.note.set(Selection, { selected: true });
    f.note.set(Expansion, { expanded: true });
  });
  f.chart.destroy();
  assert.equal(f.note.isAlive(), true);
  assert.equal(f.map.targetFor(Shows), f.note);
  assert.equal(f.connect(f.note, f.map).preview.getSnapshot()?.active, true);
  assert.equal(f.world.query(Shows(f.note)).length, 1);
  f.dispose();
});

test("matching trait shapes are not interchangeable canonical schemas", () => {
  const world = createWorld();
  const Combined = trait({ selected: true, expanded: true, active: false });
  const combined = world.spawn(Combined);
  assert.equal(world.query(Selection).length, 0);
  assert.equal(world.query(Selection, Expansion, Preview).length, 0);
  derivePreview(world);
  assert.equal(combined.get(Combined)?.active, false);
  world.destroy();
});

test("splitting related records across entities requires an explicit join", () => {
  const world = createWorld();
  world.spawn(Selection({ selected: true }), Preview);
  world.spawn(Expansion({ expanded: true }));
  assert.equal(world.query(Selection, Expansion).length, 0);
  derivePreview(world);
  assert.equal(world.queryFirst(Preview)?.get(Preview)?.active, false);
  world.destroy();
});

test("binding rejects an unrelated logical entity even when its schema matches", () => {
  const f = createEntityModel();
  assert.throws(() => f.connect(f.other, f.chart), /different note/);
  f.dispose();
});

test("multi-entity subscriptions observe a settled shared-and-local transition", () => {
  const f = createEntityModel();
  const chart = f.connect(f.note, f.chart);
  const commits: unknown[] = [];
  const inspect = () =>
    commits.push([chart.preview.getSnapshot()?.active, chart.viewport.getSnapshot()?.width]);
  chart.preview.subscribe(inspect);
  chart.viewport.subscribe(inspect);
  f.update(() => {
    f.note.set(Selection, { selected: true });
    f.note.set(Expansion, { expanded: true });
    f.chart.set(Viewport, { width: 1200, height: 300 });
  });
  assert.deepEqual(commits, [
    [true, 1200],
    [true, 1200],
  ]);
  f.dispose();
});
