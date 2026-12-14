import assert from "node:assert/strict";
import test from "node:test";

import { CurrencyMismatchError } from "../src/money.ts";
import {
  calculateLotSaleEconomics,
  InvalidLotSaleEconomicsInputError,
} from "../src/lot-sale-economics.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

function input(overrides: Partial<Parameters<typeof calculateLotSaleEconomics>[0]> = {}) {
  return {
    lotId: "lot-1",
    lotQuantity: { atoms: "3000", scale: 3 },
    saleQuantity: { atoms: "5", scale: 1 },
    basis: usd("1000"),
    unitPrice: { currency: "USD", minorAtoms: "1234", scale: 2 },
    fees: usd("2"),
    ...overrides,
  };
}

test("fractional quantities with different scales floor proceeds and apportioned basis exactly", () => {
  const result = calculateLotSaleEconomics(input());

  assert.deepEqual(result.quantity, { atoms: "5", scale: 1 });
  assert.deepEqual(result.grossProceeds, usd("6"));
  assert.deepEqual(result.allocatedBasis, usd("166"));
  assert.deepEqual(result.remainingBasis, usd("834"));
  assert.deepEqual(result.fees, usd("2"));
  assert.deepEqual(result.proceedsAfterFees, usd("4"));
  assert.deepEqual(result.gainAfterFees, usd("-162"));
  assert.deepEqual(result.rounding, { grossProceeds: "down", allocatedBasis: "down" });
  assert.equal(BigInt(result.allocatedBasis!.minor) + BigInt(result.remainingBasis!.minor), 1000n);
});

test("a full sale consumes all remaining basis and allows negative proceeds after fees", () => {
  const result = calculateLotSaleEconomics(input({
    lotQuantity: { atoms: "125", scale: 2 },
    saleQuantity: { atoms: "125", scale: 2 },
    basis: usd("13"),
    unitPrice: { currency: "USD", minorAtoms: "10", scale: 0 },
    fees: usd("20"),
  }));

  assert.deepEqual(result.grossProceeds, usd("12"));
  assert.deepEqual(result.allocatedBasis, usd("13"));
  assert.deepEqual(result.remainingBasis, usd("0"));
  assert.deepEqual(result.proceedsAfterFees, usd("-8"));
  assert.deepEqual(result.gainAfterFees, usd("-21"));
  assert.equal(result.rounding.allocatedBasis, "exact");
});

test("huge exact integers remain decimal strings and never pass through floating point", () => {
  const atoms = `1${"0".repeat(30)}`;
  const result = calculateLotSaleEconomics(input({
    lotQuantity: { atoms, scale: 0 },
    saleQuantity: { atoms, scale: 0 },
    basis: usd(atoms),
    unitPrice: { currency: "USD", minorAtoms: atoms, scale: 0 },
    fees: usd("0"),
  }));

  assert.equal(result.grossProceeds.minor, `1${"0".repeat(60)}`);
  assert.equal(result.allocatedBasis?.minor, atoms);
  assert.equal(result.remainingBasis?.minor, "0");
});

test("unknown basis and fees remain unknown without fabricating a zero amount", () => {
  const unknown = calculateLotSaleEconomics(input({ basis: null, fees: null }));
  assert.equal(unknown.allocatedBasis, null);
  assert.equal(unknown.remainingBasis, null);
  assert.equal(unknown.fees, null);
  assert.equal(unknown.proceedsAfterFees, null);
  assert.equal(unknown.gainAfterFees, null);
  assert.equal(unknown.rounding.allocatedBasis, null);

  const knownFees = calculateLotSaleEconomics(input({ basis: null, fees: usd("2") }));
  assert.deepEqual(knownFees.proceedsAfterFees, usd("4"));
  assert.equal(knownFees.gainAfterFees, null);
});

test("oversells, invalid exact values, and currency mismatch fail closed", () => {
  assert.throws(
    () => calculateLotSaleEconomics(input({ saleQuantity: { atoms: "31", scale: 0 } })),
    InvalidLotSaleEconomicsInputError,
  );
  assert.throws(
    () => calculateLotSaleEconomics(input({ saleQuantity: { atoms: "0", scale: 0 } })),
    InvalidLotSaleEconomicsInputError,
  );
  assert.throws(
    () => calculateLotSaleEconomics(input({ lotQuantity: { atoms: "01", scale: 0 } })),
    InvalidLotSaleEconomicsInputError,
  );
  assert.throws(
    () => calculateLotSaleEconomics(input({ unitPrice: { currency: "USD", minorAtoms: "1", scale: 19 } })),
    InvalidLotSaleEconomicsInputError,
  );
  assert.throws(
    () => calculateLotSaleEconomics(input({ fees: { currency: "EUR", minor: "1" } })),
    CurrencyMismatchError,
  );
});
