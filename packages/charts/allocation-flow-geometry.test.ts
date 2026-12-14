import { strict as assert } from "node:assert";
import test from "node:test";
import * as d from "typegpu/data";
import { createAllocationFlowGeometry } from "./allocation-flow-geometry.ts";

const allocations = [
  { id: "bills", minor: "208000", color: "#ff784f" },
  { id: "savings", minor: "52000", color: "#b49aff" },
  { id: "spendable", minor: "160000", color: "#e5ea36" },
];

test("allocation ribbons use exact minor-unit ratios and a physical destination gap", () => {
  const geometry = createAllocationFlowGeometry(allocations, "420000", null, 240);
  assert.equal(geometry.ribbons.length, 3);
  assert.equal(geometry.vertexCount, 3 * 28 * 6);
  // Destination y changes by the first ribbon's proportional height plus 20px.
  const firstBottom = geometry.ribbons[0].bottom[7];
  const secondTop = geometry.ribbons[1].top[7];
  assert.ok(Math.abs(firstBottom - secondTop - 40 / 240) < 0.0001);
});

test("source and destination caps meet exact projected ribbon boundaries, including branches", () => {
  const geometry = createAllocationFlowGeometry(allocations, "420000", null, 240, {
    parentId: "bills",
    children: [
      { id: "housing", minor: "156000", color: "#ff784f" },
      { id: "utilities", minor: "52000", color: "#ffc05e" },
    ],
  });
  const source = geometry.nodes.find((node) => node.allocationId === null)!;
  assert.equal(source.right, geometry.ribbons[0].top[0]);
  assert.equal(source.top, geometry.ribbons[0].top[1]);
  assert.ok(Math.abs(source.bottom - geometry.ribbons.at(-1)!.bottom[1]) < 1e-12);
  assert.equal(geometry.nodes.filter((node) => node.allocationId === "bills").length, 0);
  for (const node of geometry.nodes.filter((node) => node.allocationId !== null)) {
    const ribbon = geometry.ribbons.find((item) => item.id === node.allocationId)!;
    assert.equal(node.left, ribbon.top[6]);
    assert.equal(node.top, ribbon.top[7]);
    assert.equal(node.bottom, ribbon.bottom[7]);
    assert.equal(node.color, ribbon.color);
  }
  assert.equal(createAllocationFlowGeometry([], "0", null, 240).nodes.length, 0);
});

test("selection dims non-selected ribbons without changing their exact geometry", () => {
  const normal = createAllocationFlowGeometry(allocations, "420000", null, 240);
  const selected = createAllocationFlowGeometry(allocations, "420000", "savings", 240);
  assert.equal(selected.ribbons[1].opacity, 0.92);
  assert.equal(selected.ribbons[0].opacity, 0.22);
  assert.deepEqual(selected.ribbons[1].top, normal.ribbons[1].top);
});

test("packed geometry matches the GPU struct alignment", () => {
  const geometry = createAllocationFlowGeometry(allocations, "420000", null, 240);
  const schema = d.struct({ position: d.vec2f, color: d.vec4f });
  assert.equal(geometry.vertices.byteLength, geometry.vertexCount * d.sizeOf(schema));
  assert.equal(geometry.vertices[2], 0);
  assert.equal(geometry.vertices[3], 0);
  assert.ok(Math.abs(geometry.vertices[4] - 1) < 1e-6);
});

test("a valid child partition continues directly from its root destination band", () => {
  const breakdown = {
    parentId: "bills",
    children: [
      { id: "housing", minor: "156000", color: "#ff784f" },
      { id: "utilities", minor: "52000", color: "#ffc05e" },
    ],
  } as const;
  const geometry = createAllocationFlowGeometry(allocations, "420000", null, 240, breakdown);
  const parent = geometry.ribbons.find((ribbon) => ribbon.id === "bills")!;
  const children = geometry.ribbons.filter((ribbon) => ribbon.parentId === "bills");
  assert.equal(geometry.ribbons.length, allocations.length + 2);
  assert.equal(parent.top[6], children[0].top[0]);
  assert.equal(parent.bottom[6], children[0].top[0]);
  assert.equal(parent.top[7], children[0].top[1]);
  assert.equal(parent.bottom[7], children.at(-1)!.bottom[1]);
  assert.equal(children[0].bottom[1], children[1].top[1]);
  assert.ok(children[0].bottom[7] > children[1].top[7]);
  assert.equal(parent.top[7], children[0].top[7]);
  assert.equal(parent.bottom[7], children.at(-1)!.bottom[7]);
  assert.equal(children[0].parentId, "bills");
  assert.ok(children.every((ribbon) => Number.isFinite(ribbon.bottom[7])));
});

test("many root categories keep positive destination bands instead of consuming the plot with gaps", () => {
  const items = Array.from({ length: 16 }, (_, index) => ({
    id: `category-${index}`,
    minor: "100",
    color: "#ff784f",
  }));
  const geometry = createAllocationFlowGeometry(items, "1600", null, 120);
  assert.ok(geometry.ribbons.every((ribbon) => ribbon.top[7] > ribbon.bottom[7]));
  assert.ok(geometry.vertices.every(Number.isFinite));
});

test("a selected child keeps its parent and child readable while dimming root siblings", () => {
  const geometry = createAllocationFlowGeometry(allocations, "420000", "utilities", 240, {
    parentId: "bills",
    children: [
      { id: "housing", minor: "156000", color: "#ff784f" },
      { id: "utilities", minor: "52000", color: "#ffc05e" },
    ],
  });
  assert.equal(geometry.ribbons.find((ribbon) => ribbon.id === "bills")!.opacity, 0.92);
  assert.equal(geometry.ribbons.find((ribbon) => ribbon.id === "utilities")!.opacity, 0.96);
  assert.ok(geometry.ribbons.find((ribbon) => ribbon.id === "housing")!.opacity < 0.5);
  assert.ok(geometry.ribbons.find((ribbon) => ribbon.id === "savings")!.opacity < 0.5);
  assert.ok(geometry.ribbons.find((ribbon) => ribbon.id === "spendable")!.opacity < 0.5);
});

test("a malformed or mismatched breakdown preserves the original graph", () => {
  const normal = createAllocationFlowGeometry(allocations, "420000", null, 240);
  const mismatch = createAllocationFlowGeometry(allocations, "420000", null, 240, {
    parentId: "bills",
    children: [{ id: "rent", minor: "207999", color: "#ff784f" }],
  });
  const malformed = createAllocationFlowGeometry(allocations, "420000", null, 240, {
    parentId: "bills",
    children: [{ id: "rent", minor: "208000.00", color: "#ff784f" }],
  });
  assert.deepEqual(mismatch, normal);
  assert.deepEqual(malformed, normal);
});

test("zero child amounts remain valid but create no fabricated ribbon", () => {
  const geometry = createAllocationFlowGeometry(allocations, "420000", null, 240, {
    parentId: "bills",
    children: [
      { id: "rent", minor: "208000", color: "#ff784f" },
      { id: "utilities", minor: "0", color: "#ffc05e" },
    ],
  });
  assert.equal(geometry.ribbons.filter((ribbon) => ribbon.parentId === "bills").length, 1);
  assert.ok(geometry.vertices.every(Number.isFinite));
});

test("very large exact partitions produce finite connected geometry", () => {
  const largeAllocations = [
    { id: "bills", minor: "90071992547409931234567890", color: "#ff784f" },
    { id: "savings", minor: "10000000000000000000000000", color: "#b49aff" },
  ] as const;
  const geometry = createAllocationFlowGeometry(
    largeAllocations,
    "100071992547409931234567890",
    null,
    240,
    {
      parentId: "bills",
      children: [
        { id: "housing", minor: "60000000000000000000000000", color: "#ff784f" },
        { id: "other", minor: "30071992547409931234567890", color: "#ffc05e" },
      ],
    },
  );
  const parent = geometry.ribbons.find((ribbon) => ribbon.id === "bills")!;
  const child = geometry.ribbons.find((ribbon) => ribbon.id === "housing")!;
  assert.equal(parent.top[6], child.top[0]);
  assert.equal(parent.top[7], child.top[1]);
  assert.ok(geometry.vertices.every(Number.isFinite));
});
