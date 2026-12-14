import assert from "node:assert/strict";
import test from "node:test";
import { createWorld } from "koota";
import {
  ChartInspection,
  ChartInspectionGeometry,
  createChartInspectionScope,
  intersectChartLines,
  projectChartLines,
  placeLinePopover,
} from "./chart-inspection.ts";
const lines = [
  {
    id: "scheduled",
    points: [
      { x: 0.05, y: 0.07 },
      { x: 0.5, y: 0.4 },
      { x: 0.95, y: 0.93 },
    ],
  },
  {
    id: "extra",
    points: [
      { x: 0.05, y: 0.07 },
      { x: 0.5, y: 0.93 },
    ],
  },
];
test("pointer ray intersects both lines and chooses nearest by height, respecting insets", () => {
  const { hits, nearest } = intersectChartLines(lines, 0.275, 0.48);
  assert.equal(hits.length, 2);
  assert.ok(Math.abs(hits[1]!.y - 0.5) < 0.00001);
  assert.equal(nearest?.seriesId, "extra");
  assert.equal(intersectChartLines(lines, 0.8, 0.8).hits.length, 1);
  assert.equal(intersectChartLines(lines, 0.01, 0.2).hits.length, 0);
});
test("ECS owns geometry and intersection; sub-sample movement does not rerender semantic subscribers", () => {
  const world = createWorld();
  const scope = createChartInspectionScope("chart", world);
  scope.setGeometry(lines);
  let semantic = 0,
    positions = 0;
  scope.subscribe(() => semantic++);
  scope.subscribePosition(() => positions++);
  scope.inspect(0.29, 0.5, "pointer");
  assert.equal(scope.getSnapshot().seriesId, "extra");
  assert.equal(scope.getSnapshot().index, 1);
  scope.inspect(0.3, 0.51, "pointer");
  assert.equal(semantic, 1);
  assert.equal(positions, 2);
  assert.equal(scope.getPosition()?.normalizedX, 0.3);
  assert.equal(world.query(ChartInspection).length, 1);
  scope.clear();
  assert.equal(scope.getSnapshot().active, false);
  scope.dispose();
  assert.equal(world.query(ChartInspection).length, 0);
  assert.doesNotThrow(() => scope.clear());
  world.destroy();
});

test("touch inspection remains active in ECS state until an explicit clear", () => {
  const world = createWorld();
  const scope = createChartInspectionScope("touch-pinned", world);
  scope.setViewport(1000, 500);
  scope.setGeometry(lines);
  scope.inspect(0.5, 0.4, "touch");
  assert.equal(scope.getSnapshot().active, true);
  assert.equal(scope.getSnapshot().source, "touch");
  assert.equal(scope.getPosition()?.normalizedX, 0.5);
  scope.clear();
  assert.equal(scope.getSnapshot().active, false);
  assert.equal(scope.getSnapshot().source, "touch");
  scope.dispose();
  world.destroy();
});

test("trait array factories give each entity independent defaults", () => {
  const world = createWorld();
  const a = world.spawn(ChartInspectionGeometry, ChartInspection);
  const b = world.spawn(ChartInspectionGeometry, ChartInspection);
  assert.notEqual(a.get(ChartInspectionGeometry)!.lines, b.get(ChartInspectionGeometry)!.lines);
  assert.notEqual(a.get(ChartInspection)!.hits, b.get(ChartInspection)!.hits);
  world.destroy();
});

test("late chart callbacks are safe when the provider destroys the world first", () => {
  const world = createWorld();
  const scope = createChartInspectionScope("teardown", world);
  scope.setGeometry(lines);
  scope.inspect(0.3, 0.5, "pointer");
  const snapshot = scope.getSnapshot();
  world.destroy();
  assert.equal(scope.getPosition(), null);
  assert.doesNotThrow(() => scope.inspect(0.5, 0.5, "pointer"));
  assert.doesNotThrow(() => scope.setGeometry([]));
  assert.doesNotThrow(() => scope.clear());
  assert.equal(scope.getSnapshot(), snapshot);
  assert.doesNotThrow(() => scope.dispose());
});

test("slope projection uses pixel distance and anchors to the exact sample", () => {
  const line = [
    {
      id: "line",
      points: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.5 },
        { x: 1, y: 1 },
      ],
    },
  ];
  const viewport = { width: 1000, height: 200, maxDistance: 32 };
  const hit = projectChartLines(line, 0.49, 0.55, viewport).nearest;
  assert.deepEqual(hit, { seriesId: "line", index: 1, x: 0.5, y: 0.5 });
  assert.equal(projectChartLines(line, 0.5, 0.9, viewport).nearest, undefined);
  assert.equal(projectChartLines(line, 0.99, 1, viewport).nearest?.index, 2);
});
test("configured ECS proximity hides inspection outside the line corridor", () => {
  const world = createWorld();
  const scope = createChartInspectionScope("proximity", world);
  scope.setViewport(1000, 200);
  scope.setGeometry([
    {
      id: "line",
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    },
  ]);
  scope.inspect(0.1, 0.9, "pointer");
  assert.equal(scope.getSnapshot().active, false);
  scope.inspect(0.99, 0.99, "pointer");
  assert.equal(scope.getPosition()?.normalizedX, 1);
  assert.equal(scope.getPosition()?.normalizedY, 1);
  scope.dispose();
  world.destroy();
});

test("a nearby segment cannot attach the popover to a distant recorded time", () => {
  const sparse = [
    {
      id: "line",
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    },
  ];
  assert.equal(
    projectChartLines(sparse, 0.5, 0.5, { width: 1000, height: 200, maxDistance: 32 }).nearest,
    undefined,
  );
  assert.equal(
    projectChartLines(sparse, 0.99, 0.99, { width: 1000, height: 200, maxDistance: 32 }).nearest
      ?.index,
    1,
  );
});

test("popover follows the slope normal and flips inside plot edges", () => {
  const plot = { width: 900, height: 300 };
  const box = { width: 240, height: 80 };
  const tangentX = 0.96,
    tangentY = 0.28;
  const middle = placeLinePopover({ x: 450, y: 150, tangentX, tangentY }, plot, box);
  assert.ok(middle.left + 120 > 450, "descending slope offsets popover uphill normal");
  assert.ok(middle.top + 80 < 150, "popover clears the line");
  for (const [x, y] of [
    [45, 21],
    [855, 279],
  ]) {
    const placed = placeLinePopover({ x, y, tangentX, tangentY }, plot, box);
    assert.ok(placed.left >= 4 && placed.left + box.width <= plot.width - 4);
    assert.ok(placed.top >= 4 && placed.top + box.height <= plot.height - 4);
    assert.ok(Math.hypot(placed.endX - x, placed.endY - y) >= 7);
  }
});

test("popover clears steep and shallow tangents and its leader follows their normal", () => {
  for (const angle of [0, 0.2, 0.8, 1.4, -0.8]) {
    const tangentX = Math.cos(angle),
      tangentY = Math.sin(angle);
    const anchor = { x: 500, y: 400, tangentX, tangentY };
    const box = { width: 240, height: 80 };
    const placed = placeLinePopover(anchor, { width: 1000, height: 800 }, box);
    const nx = tangentY,
      ny = -tangentX;
    for (const x of [placed.left, placed.left + box.width]) {
      for (const y of [placed.top, placed.top + box.height]) {
        assert.ok((x - anchor.x) * nx + (y - anchor.y) * ny >= 14 - 1e-8);
      }
    }
    assert.ok(
      Math.abs((placed.endX - anchor.x) * tangentX + (placed.endY - anchor.y) * tangentY) < 1e-8,
    );
  }
});
