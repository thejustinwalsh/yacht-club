import test from "node:test";
import assert from "node:assert/strict";
import { calculateMortgageAssetConvergence } from "../domain/src/mortgage-asset-convergence.ts";
import { createMortgageAssetChartGeometry } from "./mortgage-asset-chart-geometry.ts";

function snapshot() {
  return calculateMortgageAssetConvergence({
    scenarioId: "chart-test",
    assumptionRevision: 1,
    evidenceIds: ["synthetic"],
    samples: [
      {
        date: "2026-01-01",
        mortgagePrincipal: { currency: "USD", minor: "100000" },
        afterTaxAssets: { currency: "USD", minor: "20000" },
      },
      {
        date: "2026-01-11",
        mortgagePrincipal: { currency: "USD", minor: "90000" },
        afterTaxAssets: null,
      },
      {
        date: "2026-02-01",
        mortgagePrincipal: { currency: "USD", minor: "80000" },
        afterTaxAssets: { currency: "USD", minor: "120000" },
      },
      {
        date: "2026-02-11",
        mortgagePrincipal: { currency: "USD", minor: "70000" },
        afterTaxAssets: { currency: "USD", minor: "130000" },
      },
    ],
  });
}

test("uses calendar spacing and preserves unknown asset gaps", () => {
  const geometry = createMortgageAssetChartGeometry(snapshot());
  assert.equal(geometry.points[0]?.x, -0.9);
  assert.equal(geometry.points.at(-1)?.x, 0.9);
  assert.ok((geometry.points[1]?.x ?? 0) > -0.9 && (geometry.points[1]?.x ?? 0) < 0.9);
  assert.equal(geometry.assets.length, 1);
  assert.equal(geometry.mortgage.length, 3);
});

test("keeps exact huge values bounded through bigint ratios", () => {
  const huge = calculateMortgageAssetConvergence({
    scenarioId: "huge-chart-test",
    assumptionRevision: 1,
    evidenceIds: ["synthetic"],
    samples: [
      {
        date: "2026-01-01",
        mortgagePrincipal: { currency: "USD", minor: "1" + "0".repeat(50) },
        afterTaxAssets: { currency: "USD", minor: "1" + "0".repeat(49) },
      },
      {
        date: "2026-02-01",
        mortgagePrincipal: { currency: "USD", minor: "0" },
        afterTaxAssets: { currency: "USD", minor: "1" + "0".repeat(50) },
      },
    ],
  });
  const geometry = createMortgageAssetChartGeometry(huge, { width: 600, height: 240 });
  assert.ok(
    geometry.points.every(
      (point) =>
        Number.isFinite(point.x) &&
        Number.isFinite(point.mortgageY) &&
        Number.isFinite(point.assetsY ?? 0),
    ),
  );
  assert.equal(geometry.strokeWidth, 3 / 240);
});

test("single samples remain finite and do not invent a segment", () => {
  const value = calculateMortgageAssetConvergence({
    scenarioId: "single-chart-test",
    assumptionRevision: 1,
    evidenceIds: ["synthetic"],
    samples: [
      {
        date: "2026-01-01",
        mortgagePrincipal: { currency: "USD", minor: "1" },
        afterTaxAssets: null,
      },
    ],
  });
  const geometry = createMortgageAssetChartGeometry(value);
  assert.equal(geometry.mortgage.length, 0);
  assert.equal(geometry.points[0]?.x, 0);
});
