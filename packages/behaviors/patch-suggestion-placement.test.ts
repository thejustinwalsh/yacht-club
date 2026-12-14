import { strict as assert } from "node:assert";
import test from "node:test";
import {
  findPatchSuggestionPlacement,
  type PatchSuggestionPlacementInput,
} from "./patch-suggestion-placement.ts";

const viewport = { left: 0, top: 0, width: 390, height: 844 };
const input = (
  overrides: Partial<PatchSuggestionPlacementInput> = {},
): PatchSuggestionPlacementInput => ({
  viewport,
  width: 280,
  height: 220,
  desired: { left: 98, top: 580 },
  topInset: 8,
  rightInset: 8,
  bottomInset: 84,
  leftInset: 8,
  obstacles: [],
  ...overrides,
});

test("keeps the preferred orbit rectangle when it is clear", () => {
  assert.deepEqual(findPatchSuggestionPlacement(input({ desired: { left: 90, top: 528 } })), {
    left: 90,
    top: 528,
  });
});

test("moves around protected charts and primary controls", () => {
  const position = findPatchSuggestionPlacement(
    input({
      obstacles: [
        { left: 70, right: 390, top: 560, bottom: 780 },
        { left: 8, right: 382, top: 100, bottom: 250 },
      ],
    }),
  );
  assert.ok(position);
  for (const obstacle of [
    { left: 70, right: 390, top: 560, bottom: 780 },
    { left: 8, right: 382, top: 100, bottom: 250 },
  ]) {
    const separated: boolean =
      position.left + 280 + 12 <= obstacle.left ||
      position.left >= obstacle.right + 12 ||
      position.top + 220 + 12 <= obstacle.top ||
      position.top >= obstacle.bottom + 12;
    assert.ok(separated, "Placement must not intersect either complete obstacle rectangle");
  }
  assert.ok(position.top >= 20);
  assert.ok(position.top + 220 <= 844 - 84 - 8);
});

test("finds a safe pocket formed by edges of different obstacles", () => {
  const position = findPatchSuggestionPlacement(
    input({
      viewport: { left: 0, top: 0, width: 500, height: 500 },
      width: 100,
      height: 100,
      desired: { left: 90, top: 90 },
      topInset: 0,
      rightInset: 0,
      bottomInset: 0,
      leftInset: 0,
      gap: 8,
      obstacles: [
        { left: 0, right: 130, top: 0, bottom: 500 },
        { left: 0, right: 500, top: 0, bottom: 130 },
        { left: 260, right: 500, top: 0, bottom: 500 },
        { left: 0, right: 500, top: 260, bottom: 500 },
      ],
    }),
  );
  assert.ok(position);
  assert.deepEqual(position, { left: 138, top: 138 });
});

test("returns null when no viewport rectangle clears protected content", () => {
  assert.equal(
    findPatchSuggestionPlacement(
      input({
        width: 300,
        height: 760,
        desired: { left: 45, top: 20 },
        obstacles: [{ left: 0, right: 390, top: 0, bottom: 844 }],
      }),
    ),
    null,
  );
});

test("respects visual viewport offsets and safe-area insets", () => {
  assert.deepEqual(
    findPatchSuggestionPlacement(
      input({
        viewport: { left: 20, top: 30, width: 390, height: 700 },
        width: 150,
        height: 120,
        desired: { left: 220, top: 0 },
        topInset: 24,
        rightInset: 18,
        bottomInset: 34,
        leftInset: 10,
      }),
    ),
    { left: 220, top: 66 },
  );
});
