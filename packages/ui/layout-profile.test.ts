import assert from "node:assert/strict";
import test from "node:test";
import {
  layoutProfiles,
  packMaxRects,
  packResponsiveBento,
  resolveLayoutProfile,
} from "./layout-profile.ts";

test("mobile profile bypasses packing and remains a single full-width stream", () => {
  assert.equal(resolveLayoutProfile({ inlineSize: 390 }).packing, "stream");
  assert.deepEqual(layoutProfiles.mobile.masks, ["single-full-width"]);
  assert.equal(resolveLayoutProfile({ inlineSize: 640 }).name, "mobile");
  assert.equal(resolveLayoutProfile({ inlineSize: 641 }).name, "tablet");
  assert.equal(resolveLayoutProfile({ inlineSize: 820 }).name, "tablet");
  assert.equal(resolveLayoutProfile({ inlineSize: 896 }).name, "tablet");
  assert.equal(resolveLayoutProfile({ inlineSize: 897 }).name, "desktop");
  assert.equal(resolveLayoutProfile({ inlineSize: 1200 }).name, "desktop");
});

test("wide profiles pack deterministic no-rotation footprints", () => {
  const input = [
    { id: "hero", minColumns: 6, preferredColumns: 8, rows: 2 },
    { id: "review", minColumns: 3, preferredColumns: 4, rows: 2 },
    { id: "chart", minColumns: 6, preferredColumns: 6, rows: 3 },
  ] as const;
  const first = packMaxRects(input, 12);
  const second = packMaxRects(input, 12);
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.map(({ id }) => id),
    ["hero", "review", "chart"],
  );
  assert.ok(first.every((item) => item.column + item.columns <= 12));
  assert.ok(first.every((item) => item.rows > 0));
  for (let left = 0; left < first.length; left++) {
    for (let right = left + 1; right < first.length; right++) {
      const a = first[left]!;
      const b = first[right]!;
      const overlaps =
        a.column < b.column + b.columns &&
        a.column + a.columns > b.column &&
        a.row < b.row + b.rows &&
        a.row + a.rows > b.row;
      assert.equal(overlaps, false);
    }
  }
});

test("responsive Bento packing provides container-sized tablet geometry", () => {
  const result = packResponsiveBento([
    { id: "lead", span: 8, mediumSpan: 4 },
    { id: "support", span: 4, mediumSpan: 2 },
    { id: "evidence", span: 12, mediumSpan: 6 },
  ]);
  assert.deepEqual(
    result.desktop.map(({ columns }) => columns),
    [8, 4, 12],
  );
  assert.deepEqual(
    result.tablet.map(({ columns }) => columns),
    [4, 2, 6],
  );
  assert.deepEqual(
    result.desktop.map(({ row }) => row),
    [0, 0, 1],
  );
  assert.deepEqual(
    result.tablet.map(({ row }) => row),
    [0, 0, 1],
  );
  assert.deepEqual(
    result.desktop.map(({ id }) => id),
    ["lead", "support", "evidence"],
  );
});

test("packing rejects invalid cell dimensions instead of producing broken CSS", () => {
  assert.throws(
    () => packMaxRects([{ id: "bad", minColumns: 1, preferredColumns: 2, rows: 0 }], 12),
    /positive integer row span/,
  );
});

test("MaxRects placements preserve source reading order when spans leave open space", () => {
  const placements = packMaxRects(
    [
      { id: "lead", minColumns: 1, preferredColumns: 8, rows: 1 },
      { id: "comparison", minColumns: 1, preferredColumns: 8, rows: 1 },
      { id: "evidence", minColumns: 1, preferredColumns: 4, rows: 1 },
    ],
    12,
  );
  assert.deepEqual(
    placements.map(({ id }) => id),
    ["lead", "comparison", "evidence"],
  );
  for (let index = 1; index < placements.length; index++) {
    const previous = placements[index - 1]!;
    const current = placements[index]!;
    assert.ok(
      current.row > previous.row ||
        (current.row === previous.row && current.column >= previous.column + previous.columns),
    );
  }
});
