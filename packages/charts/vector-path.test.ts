import { strict as assert } from "node:assert";
import test from "node:test";
import { lowerPath, screenSpaceLine, type QuadraticCurve } from "./vector-path.ts";

test("screen-space strokes retain physical thickness and perpendicular edges at every slope", () => {
  for (const viewport of [
    { width: 1200, height: 300 },
    { width: 300, height: 240 },
    { width: 240, height: 800 },
  ]) {
    for (const end of [
      [1, 0],
      [0, 1],
      [1, 1],
      [-0.2, 0.9],
    ] as const) {
      const commands = screenSpaceLine([0, 0], end, 1.5, viewport);
      const a = commands[0];
      const b = commands[3];
      assert(a?.type === "M" && b?.type === "L");
      const nx = ((b.to[0] - a.to[0]) * viewport.width) / 2;
      const ny = ((b.to[1] - a.to[1]) * viewport.height) / 2;
      assert(Math.abs(Math.hypot(nx, ny) - 3) < 1e-9);
      const dx = (end[0] * viewport.width) / 2;
      const dy = (end[1] * viewport.height) / 2;
      assert(Math.abs(nx * dx + ny * dy) < 1e-9);
    }
  }
  assert.deepEqual(screenSpaceLine([0, 0], [0, 0], 1, { width: 300, height: 300 }), []);
});

test("lowers lines and quadratics into contiguous closed Slug-compatible contours", () => {
  const path = lowerPath([
    { type: "M", to: [0, 0] },
    { type: "L", to: [4, 0] },
    { type: "Q", control: [4, 4], to: [0, 4] },
    { type: "Z" },
  ]);

  assert.equal(path.curves.length, 3);
  assert.deepEqual(path.contours, [{ curveStart: 0, curveCount: 3, closed: true }]);
  assert.deepEqual(path.curves[0], { p0: [0, 0], p1: [2, 0], p2: [4, 0] });
  assert.deepEqual(path.curves[2], { p0: [0, 4], p1: [0, 2], p2: [0, 0] });
  assert.deepEqual(path.bounds, { min: [0, 0], max: [4, 4] });
});

test("recursively lowers cubics within a conservative degree-reduction error bound", () => {
  const tolerance = 0.002;
  const path = lowerPath(
    [
      { type: "M", to: [0, 0] },
      { type: "C", control1: [0, 1], control2: [1, 1], to: [1, 0] },
    ],
    { cubicTolerance: tolerance },
  );

  assert.ok(path.curves.length > 1);
  assert.ok(path.maxCubicErrorBound <= tolerance);
  assert.deepEqual(path.curves[0]?.p0, [0, 0]);
  assert.deepEqual(path.curves.at(-1)?.p2, [1, 0]);
  for (let index = 1; index < path.curves.length; index += 1) {
    assert.deepEqual(path.curves[index - 1]?.p2, path.curves[index]?.p0);
  }
  assert.ok(maxSampledDeviation(path.curves) <= tolerance + 1e-12);
});

test("uses true quadratic extrema for curve bounds instead of the control hull", () => {
  const path = lowerPath([
    { type: "M", to: [0, 0] },
    { type: "Q", control: [4, 8], to: [8, 0] },
  ]);

  assert.deepEqual(path.bounds, { min: [0, 0], max: [8, 4] });
});

function maxSampledDeviation(curves: readonly QuadraticCurve[]): number {
  let maximum = 0;
  const samplesPerCurve = 64;
  for (let index = 0; index < curves.length; index += 1) {
    const start = index / curves.length;
    const end = (index + 1) / curves.length;
    const curve = curves[index]!;
    for (let sample = 0; sample <= samplesPerCurve; sample += 1) {
      const localT = sample / samplesPerCurve;
      const source = cubicPoint(start + (end - start) * localT);
      const lowered = quadraticPoint(curve, localT);
      maximum = Math.max(maximum, Math.hypot(source[0] - lowered[0], source[1] - lowered[1]));
    }
  }
  return maximum;
}

function cubicPoint(t: number): readonly [number, number] {
  const inverse = 1 - t;
  return [3 * inverse * t * t + t * t * t, 3 * inverse * inverse * t + 3 * inverse * t * t];
}

function quadraticPoint(curve: QuadraticCurve, t: number): readonly [number, number] {
  const inverse = 1 - t;
  return [
    inverse * inverse * curve.p0[0] + 2 * inverse * t * curve.p1[0] + t * t * curve.p2[0],
    inverse * inverse * curve.p0[1] + 2 * inverse * t * curve.p1[1] + t * t * curve.p2[1],
  ];
}
