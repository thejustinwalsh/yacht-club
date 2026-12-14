import assert from "node:assert/strict";
import test from "node:test";
import {
  calculatePortfolioExposure,
  createPortfolioExposureGroups,
} from "../src/portfolio-exposure.ts";

const priced = (lotId: string, assetId: string, minor: string, currency = "USD") => ({
  lotId,
  assetId,
  currency,
  value: { currency, minor },
  unavailableReason: null,
});

const unavailable = (
  lotId: string,
  assetId: string,
  reason: "missing-price" | "stale-price" | "currency-mismatch",
  currency = "USD",
) => ({ lotId, assetId, currency, value: null, unavailableReason: reason });

test("sums exact large holdings across multiple lots and sorts by value then asset ID", () => {
  const result = calculatePortfolioExposure({
    currency: "USD",
    rows: [
      priced("a-1", "A", "900719925474099300000"),
      priced("b-1", "B", "100"),
      priced("a-2", "A", "7"),
      priced("c-1", "C", "107"),
    ],
  });
  assert.deepEqual(result.totalPricedValue, { currency: "USD", minor: "900719925474099300214" });
  assert.deepEqual(
    result.positions.map(({ assetId, lotIds, value }) => ({ assetId, lotIds, value })),
    [
      {
        assetId: "A",
        lotIds: ["a-1", "a-2"],
        value: { currency: "USD", minor: "900719925474099300007" },
      },
      { assetId: "C", lotIds: ["c-1"], value: { currency: "USD", minor: "107" } },
      { assetId: "B", lotIds: ["b-1"], value: { currency: "USD", minor: "100" } },
    ],
  );
  assert.equal(
    result.positions.reduce((sum, position) => sum + (position.shareBps ?? 0), 0),
    10_000,
  );
});

test("uses already-rounded integer minor units without introducing fractional cents", () => {
  const result = calculatePortfolioExposure({
    currency: "USD",
    rows: [priced("l1", "fund", "1"), priced("l2", "fund", "2")],
  });
  assert.deepEqual(result.totalPricedValue, { currency: "USD", minor: "3" });
  assert.deepEqual(result.positions[0].value, { currency: "USD", minor: "3" });
  assert.equal(result.positions[0].shareBps, 10_000);
});

test("distributes share rounding by largest remainder with stable asset-ID ties", () => {
  const result = calculatePortfolioExposure({
    currency: "USD",
    rows: [priced("c", "C", "1"), priced("b", "B", "1"), priced("a", "A", "1")],
  });
  assert.deepEqual(
    result.positions.map(({ assetId, shareBps }) => [assetId, shareBps]),
    [
      ["A", 3334],
      ["B", 3333],
      ["C", 3333],
    ],
  );
});

test("keeps unknown priced state distinct from known zero and counts other currencies", () => {
  const result = calculatePortfolioExposure({
    currency: "USD",
    rows: [
      unavailable("unknown", "fund", "stale-price"),
      priced("zero", "cash", "0"),
      priced("eur", "euro-fund", "500", "EUR"),
      unavailable("cad", "canada-fund", "currency-mismatch", "CAD"),
    ],
  });
  assert.deepEqual(result.totalPricedValue, { currency: "USD", minor: "0" });
  assert.deepEqual(result.positions, [
    { assetId: "cash", lotIds: ["zero"], value: { currency: "USD", minor: "0" }, shareBps: null },
  ]);
  assert.deepEqual(result.unavailableLots, [
    { lotId: "unknown", assetId: "fund", reason: "stale-price" },
  ]);
  assert.equal(result.otherCurrencyLotCount, 2);
});

test("returns a null total when no selected-currency prices are known", () => {
  const result = calculatePortfolioExposure({
    currency: "USD",
    rows: [unavailable("unknown", "fund", "missing-price")],
  });
  assert.equal(result.totalPricedValue, null);
  assert.deepEqual(result.positions, []);
});

test("rejects duplicate lots, malformed or negative values, bad currency and oversized input", () => {
  assert.throws(
    () =>
      calculatePortfolioExposure({
        currency: "USD",
        rows: [priced("x", "a", "1"), priced("x", "b", "2")],
      }),
    /Duplicate lot ID/,
  );
  assert.throws(
    () => calculatePortfolioExposure({ currency: "USD", rows: [priced("x", "a", "-1")] }),
    /cannot be negative/,
  );
  assert.throws(() =>
    calculatePortfolioExposure({ currency: "USD", rows: [priced("x", "a", "01")] }),
  );
  assert.throws(() => calculatePortfolioExposure({ currency: "usd", rows: [] }), /currency code/);
  assert.throws(
    () =>
      calculatePortfolioExposure({
        currency: "USD",
        rows: Array.from({ length: 4097 }, (_, i) => priced(String(i), "a", "0")),
      }),
    /at most 4096/,
  );
});

test("groups the bounded chart tail into an exact Other slice without absorbing unknown lots", () => {
  const snapshot = calculatePortfolioExposure({
    currency: "USD",
    rows: [
      ...Array.from({ length: 8 }, (_, index) =>
        priced(`lot-${index}`, `asset-${index}`, String(100 - index)),
      ),
      unavailable("unknown-lot", "unknown-asset", "missing-price"),
    ],
  });
  const groups = createPortfolioExposureGroups(snapshot, 4);
  assert.equal(groups.length, 4);
  assert.deepEqual(
    groups.slice(0, 3).map((group) => group.id),
    ["asset:asset-0", "asset:asset-1", "asset:asset-2"],
  );
  const other = groups[3];
  assert.equal(other.id, "other");
  assert.equal(other.label, "Other holdings");
  assert.deepEqual(other.assetIds, ["asset-3", "asset-4", "asset-5", "asset-6", "asset-7"]);
  assert.equal(other.assetIds.includes("unknown-asset"), false);
  assert.equal(other.value.minor, "475");
  assert.equal(
    groups.reduce((sum, group) => sum + BigInt(group.value.minor), 0n),
    BigInt(snapshot.totalPricedValue!.minor),
  );
  assert.equal(
    groups.reduce((sum, group) => sum + (group.shareBps ?? 0), 0),
    10_000,
  );
  assert.equal(snapshot.unavailableLots.length, 1);
  assert.throws(() => createPortfolioExposureGroups(snapshot, 1), /from 2 through 12/);
});
