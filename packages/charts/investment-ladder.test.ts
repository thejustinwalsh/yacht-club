import assert from "node:assert/strict";
import test from "node:test";
import { investmentPriceMarks } from "./investment-ladder.ts";
const lot = {
  id: "a",
  assetId: "fund",
  acquiredOn: "2028-01-01",
  costBasis: { currency: "USD", minor: "120000" },
  quantity: { atoms: "12", scale: 0 },
};
test("investment ladder preserves exact threshold positions and explicitly marks repeating display values", () => {
  const marks = investmentPriceMarks(
    lot,
    {
      assetId: "fund",
      unitPrice: { currency: "USD", minorAtoms: "15000", scale: 0 },
      observedAt: "2028-03-01T00:00:00Z",
      source: "Manual",
      delayed: true,
    },
    {
      id: "r",
      lotId: "a",
      kind: "cost-basis-multiple",
      multipleBps: 20000,
      sellFractionBps: 2500,
    },
  );
  assert.deepEqual(
    marks.map((m) => m.position),
    [0, 0.5, 1],
  );
  assert.equal(marks[2]?.price.minorAtoms, "20000000000");
  assert.equal(marks[0]?.approximate, false);
  const repeating = investmentPriceMarks(
    {
      ...lot,
      costBasis: { currency: "USD", minor: "100" },
      quantity: { atoms: "3", scale: 0 },
    },
    null,
  );
  assert.equal(repeating[0]?.approximate, true);
  assert.equal(repeating[0]?.position, 0.5);
  const huge = investmentPriceMarks(
    { ...lot, costBasis: { currency: "USD", minor: "9007199254740993123456" } },
    null,
  );
  assert.equal(huge[0]?.position, 0.5);
});
