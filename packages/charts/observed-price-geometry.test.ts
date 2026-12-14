import test from "node:test";
import assert from "node:assert/strict";
import { createObservedPriceGeometry, type ObservedPricePoint } from "./observed-price-geometry.ts";

function observation(id: string, observedAt: string, minorAtoms: string): ObservedPricePoint {
  return {
    id,
    observedAt,
    receivedAt: `${observedAt}+00:00`,
    delayed: false,
    unitPrice: { currency: "USD", minorAtoms, scale: 2 },
  };
}

test("observed price geometry keeps isolated samples and breaks long gaps", () => {
  const observations = [
    observation("late", "2026-10-01T10:31:00Z", "12000"),
    observation("first", "2026-10-01T10:00:00Z", "10000"),
    observation("nearby", "2026-10-01T10:10:00Z", "11000"),
  ];
  const geometry = createObservedPriceGeometry(observations, "USD");

  assert.deepEqual(
    geometry.points.map(({ observation: point }) => point.id),
    ["first", "nearby", "late"],
  );
  assert.deepEqual(
    geometry.segments.map((segment) => segment.length),
    [2, 1],
  );
  assert.equal(geometry.segments[0]?.[0]?.observation.unitPrice.minorAtoms, "10000");
  assert.equal(geometry.points[0]?.y, 0.76);
  assert.equal(geometry.points[1]?.y, 0.44);
  assert.equal(geometry.points[2]?.y, 0.12);
});

test("one observation remains one visible truthful point and equal prices share a level", () => {
  const one = createObservedPriceGeometry(
    [observation("only", "2026-10-01T10:00:00Z", "10500")],
    "USD",
  );
  assert.equal(one.points.length, 1);
  assert.deepEqual(
    one.segments.map((segment) => segment.length),
    [1],
  );
  assert.deepEqual([one.points[0]?.x, one.points[0]?.y], [0.5, 0.5]);

  const flat = createObservedPriceGeometry(
    [
      observation("a", "2026-10-01T10:00:00Z", "10500"),
      observation("b", "2026-10-01T10:05:00Z", "10500"),
    ],
    "USD",
  );
  assert.deepEqual(
    flat.points.map((point) => point.y),
    [0.5, 0.5],
  );
});

test("price geometry rejects currency or precision values outside its display contract", () => {
  assert.throws(
    () =>
      createObservedPriceGeometry(
        [
          {
            ...observation("bad", "2026-10-01T10:00:00Z", "100"),
            unitPrice: { currency: "EUR", minorAtoms: "100", scale: 2 },
          },
        ],
        "USD",
      ),
    RangeError,
  );
  for (const minorAtoms of ["-1", "01"]) {
    assert.throws(
      () =>
        createObservedPriceGeometry(
          [
            {
              ...observation("noncanonical", "2026-10-01T10:00:00Z", "100"),
              unitPrice: { currency: "USD", minorAtoms, scale: 2 },
            },
          ],
          "USD",
        ),
      RangeError,
    );
  }
});

test("high precision provider prices remain exact at the scale limit", () => {
  const geometry = createObservedPriceGeometry(
    [
      {
        ...observation("lower", "2026-10-01T10:00:00Z", "100"),
        unitPrice: { currency: "USD", minorAtoms: "100000000000000000000", scale: 18 },
      },
      {
        ...observation("higher", "2026-10-01T10:05:00Z", "100"),
        unitPrice: { currency: "USD", minorAtoms: "100000000000000000001", scale: 18 },
      },
    ],
    "USD",
  );
  assert.equal(geometry.points[0]?.observation.unitPrice.minorAtoms, "100000000000000000000");
  assert.equal(geometry.points[0]?.y, 0.76);
  assert.equal(geometry.points[1]?.y, 0.12);
});
