import assert from "node:assert/strict";
import test from "node:test";
import { createSpendingRhythmGeometry } from "./spending-rhythm-geometry.ts";

const money = (minor: string) => ({ currency: "USD", minor });
const day = (
  date: string,
  spending: string,
  refunds: string,
  net = (BigInt(spending) - BigInt(refunds)).toString(),
) => ({
  date,
  spending: money(spending),
  refunds: money(refunds),
  netSpending: money(net),
});

test("uses actual calendar gaps and one shared exact-money maximum", () => {
  const geometry = createSpendingRhythmGeometry(
    [day("2026-09-01", "100", "20"), day("2026-09-10", "50", "0")],
    { startsOn: "2026-09-01", endsOn: "2026-09-30" },
  );
  assert.equal(geometry.maximumMinor, "100");
  assert.equal(geometry.bars[0]?.x, 0.1 / 30);
  assert.equal(geometry.bars[1]?.x, 9.1 / 30);
  assert.equal(geometry.bars[0]?.spendingHeight, 1);
  assert.equal(geometry.bars[0]?.refundHeight, 0.2);
  assert.equal(geometry.bars[0]?.width, 0.8 / 30);
  assert.deepEqual(
    geometry.purchaseCells.map(({ date }) => date),
    ["2026-09-01", "2026-09-10"],
  );
  assert.equal(geometry.purchaseCells[0]?.intensity, 1);
  assert.equal(geometry.purchaseCells[1]?.intensity, 0.5);
  assert.ok(geometry.bars.every((bar) => bar.x >= 0 && bar.x + bar.width <= 1));
});

test("preserves huge exact values without converting money to Number", () => {
  const huge = "900719925474099312345678901234567890";
  const geometry = createSpendingRhythmGeometry(
    [day("2026-09-01", huge, "0"), day("2026-09-02", "1", "0")],
    { startsOn: "2026-09-01", endsOn: "2026-09-02" },
  );
  assert.equal(geometry.maximumMinor, huge);
  assert.equal(geometry.bars[0]?.spendingHeight, 1);
  assert.equal(geometry.bars[1]?.spendingHeight, 0);
});

test("supports zero and refund-only days with a zero-safe maximum", () => {
  const geometry = createSpendingRhythmGeometry(
    [day("2026-09-01", "0", "0"), day("2026-09-02", "0", "25")],
    { startsOn: "2026-09-01", endsOn: "2026-09-02" },
  );
  assert.equal(geometry.maximumMinor, "25");
  assert.equal(geometry.bars[1]?.refundHeight, 1);
  assert.equal(geometry.bars[0]?.spendingHeight, 0);
  assert.deepEqual(geometry.purchaseCells, []);
  assert.ok(geometry.bars.every((bar) => bar.x + bar.width <= 1));
});

test("purchase intensity compares purchases to other purchases, not refunds", () => {
  const geometry = createSpendingRhythmGeometry(
    [day("2026-09-01", "50", "100"), day("2026-09-02", "25", "0")],
    { startsOn: "2026-09-01", endsOn: "2026-09-02" },
  );
  assert.equal(geometry.maximumMinor, "100");
  assert.deepEqual(
    geometry.purchaseCells.map(({ intensity }) => intensity),
    [1, 0.5],
  );
});

test("returns an empty zero geometry for no events", () => {
  assert.deepEqual(
    createSpendingRhythmGeometry([], { startsOn: "2026-09-01", endsOn: "2026-09-30" }),
    { bars: [], purchaseCells: [], maximumMinor: "0" },
  );
});

test("keeps a single-day rectangle inside normalized bounds", () => {
  const [bar] = createSpendingRhythmGeometry([day("2026-09-01", "10", "0")], {
    startsOn: "2026-09-01",
    endsOn: "2026-09-01",
  }).bars;
  assert.ok(bar);
  assert.equal(bar.x, 0.1);
  assert.equal(bar.width, 0.8);
  assert.ok(bar.x + bar.width <= 1);
});

test("rejects invalid dates, scope, duplicates, mixed currencies, negatives, and net mismatches", () => {
  const period = { startsOn: "2026-09-01", endsOn: "2026-09-30" };
  assert.throws(
    () => createSpendingRhythmGeometry([day("2026-09-01", "1", "0", "2")], period),
    /net/,
  );
  assert.throws(
    () => createSpendingRhythmGeometry([day("2026-09-01", "-1", "0")], period),
    /canonical/,
  );
  assert.throws(
    () => createSpendingRhythmGeometry([day("2026-10-01", "1", "0")], period),
    /outside/,
  );
  assert.throws(
    () =>
      createSpendingRhythmGeometry(
        [day("2026-09-01", "1", "0"), day("2026-09-01", "2", "0")],
        period,
      ),
    /Duplicate/,
  );
  assert.throws(
    () =>
      createSpendingRhythmGeometry(
        [{ ...day("2026-09-01", "1", "0"), refunds: { currency: "CAD", minor: "0" } }],
        period,
      ),
    /currencies/,
  );
  assert.throws(
    () => createSpendingRhythmGeometry([], { startsOn: "2026-09-30", endsOn: "2026-09-01" }),
    /reversed/,
  );
});
