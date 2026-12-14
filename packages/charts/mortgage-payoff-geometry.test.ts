import test from "node:test";
import assert from "node:assert/strict";
import { projectFixedRateMortgage } from "../domain/src/mortgage-projection.ts";
import { createMortgagePayoffGeometry } from "./mortgage-payoff-geometry.ts";

function projection(extraMonthlyPrincipal: string, maxPayments = 1_200) {
  return projectFixedRateMortgage({
    principal: { currency: "USD", minor: "4800000" },
    annualInterestRatePercent: "6",
    monthlyPrincipalAndInterest: { currency: "USD", minor: "287800" },
    monthlyEscrow: { currency: "USD", minor: "0" },
    extraMonthlyPrincipal: { currency: "USD", minor: extraMonthlyPrincipal },
    firstPaymentOn: "2026-10-01",
    maxPayments,
  });
}

test("payoff geometry shares x scale and starts at the same principal", () => {
  const geometry = createMortgagePayoffGeometry(
    projection("0"),
    projection("15000"),
  );
  assert.equal(
    geometry.series.baseline.points[0]?.x,
    geometry.series.accelerated.points[0]?.x,
  );
  assert.equal(
    geometry.series.baseline.points[0]?.y,
    geometry.series.accelerated.points[0]?.y,
  );
  assert.equal(geometry.series.baseline.points.at(-1)?.y, -0.86);
  assert.equal(geometry.series.accelerated.points.at(-1)?.y, -0.86);
  assert.equal(
    geometry.maxMonths,
    Math.max(
      geometry.series.baseline.months,
      geometry.series.accelerated.months,
    ),
  );
  assert.ok(
    geometry.series.accelerated.months < geometry.series.baseline.months,
  );
  assert.equal(geometry.series.baseline.points.at(-1)?.x, 0.9);
  assert.ok(geometry.series.accelerated.points.at(-1)!.x < 0.9);
  assert.ok(
    Math.abs(
      geometry.series.accelerated.points.at(-1)!.x -
        (-0.9 +
          (1.8 * geometry.series.accelerated.months) / geometry.maxMonths),
    ) < 1e-12,
  );
});

test("one-payment schedules connect the opening principal to zero", () => {
  const once = projection("999999999");
  const geometry = createMortgagePayoffGeometry(once, once);
  assert.deepEqual(geometry.series.baseline.points, [
    { x: -0.9, y: 0.86 },
    { x: 0.9, y: -0.86 },
  ]);
  assert.ok(geometry.series.baseline.segments.some((segment) => segment.drawn));
});

test("dash rhythm follows viewport arc length across sloped segments", () => {
  const geometry = createMortgagePayoffGeometry(
    projection("0", 24),
    projection("15000", 24),
    {
      width: 1200,
      height: 480,
    },
  );
  const segments = geometry.series.baseline.segments.filter((segment) => {
    const dx = (segment.to.x - segment.from.x) * 600;
    const dy = (segment.to.y - segment.from.y) * 240;
    return Math.hypot(dx, dy) > 0;
  });
  assert.ok(segments.length > 4);
  const lengths = segments.slice(0, 4).map((segment) => {
    const dx = (segment.to.x - segment.from.x) * 600;
    const dy = (segment.to.y - segment.from.y) * 240;
    return Math.hypot(dx, dy);
  });
  assert.ok(lengths.every((length) => length <= 14.001));
  assert.ok(lengths.some((length) => length > 13.5));
  assert.equal(segments[0]?.drawn, true);
  assert.equal(segments[1]?.drawn, false);
  assert.equal(segments[2]?.drawn, true);
});

test("dash rhythm uses the viewBox half-scale at portrait and landscape aspects", () => {
  const landscape = createMortgagePayoffGeometry(
    projection("0", 24),
    projection("15000", 24),
    {
      width: 1200,
      height: 480,
    },
  );
  const portrait = createMortgagePayoffGeometry(
    projection("0", 24),
    projection("15000", 24),
    {
      width: 480,
      height: 1200,
    },
  );
  const physicalLength = (
    segment: (typeof landscape.series.baseline.segments)[number],
    width: number,
    height: number,
  ) =>
    Math.hypot(
      (segment.to.x - segment.from.x) * (width / 2),
      (segment.to.y - segment.from.y) * (height / 2),
    );
  for (const [geometry, width, height] of [
    [landscape, 1200, 480],
    [portrait, 480, 1200],
  ] as const) {
    const drawn = geometry.series.baseline.segments.filter(
      (segment) => segment.drawn,
    );
    assert.ok(drawn.length > 4);
    assert.ok(
      drawn.every(
        (segment) => physicalLength(segment, width, height) <= 14.001,
      ),
    );
    assert.ok(
      drawn.some((segment) => physicalLength(segment, width, height) > 13.5),
    );
  }
});

test("all emitted display coordinates are finite and bounded for long schedules", () => {
  const geometry = createMortgagePayoffGeometry(
    projection("0", 1_200),
    projection("1", 1_200),
  );
  for (const series of Object.values(geometry.series)) {
    for (const point of series.points) {
      assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
      assert.ok(point.x >= -0.9 && point.x <= 0.9);
      assert.ok(point.y >= -0.86 && point.y <= 0.86);
    }
  }
});

test("geometry remains finite with very large exact money values", () => {
  const huge = projectFixedRateMortgage({
    principal: { currency: "USD", minor: "1" + "0".repeat(40) },
    annualInterestRatePercent: "0",
    monthlyPrincipalAndInterest: {
      currency: "USD",
      minor: "1" + "0".repeat(38),
    },
    monthlyEscrow: { currency: "USD", minor: "0" },
    extraMonthlyPrincipal: { currency: "USD", minor: "0" },
    firstPaymentOn: "2026-10-01",
    maxPayments: 1_200,
  });
  const geometry = createMortgagePayoffGeometry(huge, huge);
  assert.ok(
    geometry.series.baseline.points.every(
      (point) => Number.isFinite(point.x) && Number.isFinite(point.y),
    ),
  );
});
