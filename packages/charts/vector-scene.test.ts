import assert from "node:assert/strict";
import test from "node:test";
import { createVectorScene, vectorScenePresentation, type VectorScenePath } from "./vector-scene.ts";

const orange: VectorScenePath = {
  id: "obligations",
  geometry: { resourceId: "allocation/obligations", curveRevision: 1, bandRevision: 1 },
  paint: { kind: "solid", color: [0.93, 0.3, 0.09, 1] },
  transform: [1, 0, 0, 1, 0, 0],
};

test("vector scene preserves stable ordered paths and keeps an unchanged snapshot", () => {
  const scene = createVectorScene([orange]);
  const initial = scene.getSnapshot();
  assert.deepEqual(initial.dirty.geometryIds, ["obligations"]);
  assert.equal(scene.replace([orange]), initial);
  assert.deepEqual(vectorScenePresentation(initial), { revision: 0, dirty: initial.dirty });
  assert.throws(() => createVectorScene([orange, { ...orange }]), /Duplicate vector path id/);
});

test("paint and transforms do not rebuild Slug bands", () => {
  const scene = createVectorScene([orange]);
  const changed = scene.replace([{
    ...orange,
    paint: {
      kind: "linear-gradient",
      start: [0, 0],
      end: [1, 0],
      stops: [{ offset: 0, color: [0.93, 0.3, 0.09, 1] }, { offset: 1, color: [0.5, 0.2, 0.9, 1] }],
    },
    transform: [1, 0, 0, 1, 24, 0],
  }]);
  assert.deepEqual(changed.dirty.paintIds, ["obligations"]);
  assert.deepEqual(changed.dirty.transformIds, ["obligations"]);
  assert.deepEqual(changed.dirty.geometryIds, []);
  assert.deepEqual(changed.dirty.bandRebuildIds, []);
});

test("geometry changes upload curves and deformation changes rebuild bands", () => {
  const scene = createVectorScene([orange]);
  const curveChange = scene.replace([{ ...orange, geometry: { ...orange.geometry, curveRevision: 2 } }]);
  assert.deepEqual(curveChange.dirty.geometryIds, ["obligations"]);
  assert.deepEqual(curveChange.dirty.bandRebuildIds, []);
  const deformation = scene.replace([{ ...orange, geometry: { ...orange.geometry, curveRevision: 3, bandRevision: 2 } }]);
  assert.deepEqual(deformation.dirty.geometryIds, ["obligations"]);
  assert.deepEqual(deformation.dirty.bandRebuildIds, ["obligations"]);
});
