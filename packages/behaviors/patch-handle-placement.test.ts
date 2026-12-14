import { strict as assert } from "node:assert";
import test from "node:test";

import { findPatchHandleTop, type PatchHandlePlacementInput } from "./patch-handle-placement.ts";

const viewport = { left: 0, top: 0, width: 390, height: 844 };
const input = (overrides: Partial<PatchHandlePlacementInput> = {}): PatchHandlePlacementInput => ({
  viewport,
  handleWidth: 44,
  handleHeight: 48,
  desiredTop: 700,
  obstacles: [],
  ...overrides,
});

test("preserves a clear current slot inside viewport insets", () => {
  assert.equal(findPatchHandleTop(input({ topInset: 12, bottomInset: 84 })), 700);
});

test("moves to the nearest clear slot around a control intersecting the edge", () => {
  assert.equal(
    findPatchHandleTop(
      input({
        obstacles: [{ left: 20, right: 370, top: 680, bottom: 724 }],
      }),
    ),
    732,
  );
});

test("ignores controls that do not reach the home-handle edge", () => {
  assert.equal(
    findPatchHandleTop(
      input({
        obstacles: [{ left: 12, right: 330, top: 690, bottom: 740 }],
      }),
    ),
    700,
  );
});

test("returns no position when controls cover every safe slot", () => {
  assert.equal(
    findPatchHandleTop(
      input({
        viewport: { left: 0, top: 0, width: 390, height: 100 },
        desiredTop: 24,
        obstacles: [{ left: 340, right: 390, top: 0, bottom: 100 }],
      }),
    ),
    null,
  );
});
