import assert from "node:assert/strict";
import test from "node:test";

import { CurrencyMismatchError } from "../src/money.ts";
import {
  calculateSaleGoalCoverage,
  InvalidSaleGoalCoverageInputError,
} from "../src/sale-goal-coverage.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

function input(overrides: Partial<Parameters<typeof calculateSaleGoalCoverage>[0]> = {}) {
  return {
    goalTarget: usd("1000"),
    alreadyAllocatedToGoal: usd("250"),
    protectedReserveShortfall: usd("300"),
    proposedNetProceeds: usd("1200"),
    ...overrides,
  };
}

test("proposed net proceeds restore reserve first, then only the remaining goal shortfall", () => {
  const result = calculateSaleGoalCoverage(input());

  assert.deepEqual(result.goalShortfall, usd("750"));
  assert.deepEqual(result.allocatedToReserve, usd("300"));
  assert.deepEqual(result.allocatedToGoal, usd("750"));
  assert.deepEqual(result.remainder, usd("150"));
  assert.equal(result.goalCovered, true);
  assert.equal(
    BigInt(result.allocatedToReserve!.minor) +
      BigInt(result.allocatedToGoal!.minor) +
      BigInt(result.remainder!.minor),
    BigInt(result.proposedNetProceeds!.minor),
  );
});

test("existing goal allocation is not double-counted or redirected to reserve", () => {
  const result = calculateSaleGoalCoverage(input({ proposedNetProceeds: usd("1050") }));

  assert.deepEqual(result.goalShortfall, usd("750"));
  assert.deepEqual(result.allocatedToReserve, usd("300"));
  assert.deepEqual(result.allocatedToGoal, usd("750"));
  assert.deepEqual(result.remainder, usd("0"));
  assert.equal(result.goalCovered, true);
});

test("unknown net proceeds remain unknown, while a previously covered goal stays covered", () => {
  const unknown = calculateSaleGoalCoverage(input({ proposedNetProceeds: null }));
  assert.deepEqual(unknown.goalShortfall, usd("750"));
  assert.equal(unknown.allocatedToReserve, null);
  assert.equal(unknown.allocatedToGoal, null);
  assert.equal(unknown.remainder, null);
  assert.equal(unknown.goalCovered, null);
  assert.equal(unknown.remainingGoalShortfall, null);
  assert.equal(unknown.remainingReserveShortfall, null);

  const alreadyCovered = calculateSaleGoalCoverage(
    input({
      alreadyAllocatedToGoal: usd("1000"),
      proposedNetProceeds: null,
    }),
  );
  assert.deepEqual(alreadyCovered.goalShortfall, usd("0"));
  assert.equal(alreadyCovered.goalCovered, true);
  assert.deepEqual(alreadyCovered.remainingGoalShortfall, usd("0"));
  assert.equal(alreadyCovered.allocatedToReserve, null);
});

test("coverage rejects negative, non-canonical, and currency-mismatched inputs", () => {
  assert.throws(
    () => calculateSaleGoalCoverage(input({ goalTarget: { currency: "usd", minor: "1" } })),
    InvalidSaleGoalCoverageInputError,
  );
  assert.throws(
    () => calculateSaleGoalCoverage(input({ goalTarget: usd("-1") })),
    InvalidSaleGoalCoverageInputError,
  );
  assert.throws(
    () => calculateSaleGoalCoverage(input({ proposedNetProceeds: usd("01") })),
    InvalidSaleGoalCoverageInputError,
  );
  assert.throws(
    () =>
      calculateSaleGoalCoverage(
        input({ protectedReserveShortfall: { currency: "EUR", minor: "1" } }),
      ),
    CurrencyMismatchError,
  );
});

test("insufficient proceeds cannot fund a goal before the reserve and large values remain exact", () => {
  const small = calculateSaleGoalCoverage(input({ proposedNetProceeds: usd("200") }));
  assert.deepEqual(small.allocatedToReserve, usd("200"));
  assert.deepEqual(small.allocatedToGoal, usd("0"));
  assert.equal(small.goalCovered, false);
  assert.deepEqual(small.remainingGoalShortfall, usd("750"));
  assert.deepEqual(small.remainingReserveShortfall, usd("100"));
  const large = calculateSaleGoalCoverage(
    input({
      goalTarget: usd("900719925474099300"),
      proposedNetProceeds: usd("900719925474099351"),
    }),
  );
  assert.deepEqual(large.remainder, usd("1"));
  assert.equal(large.goalCovered, true);
  assert.deepEqual(large.remainingGoalShortfall, usd("0"));
  assert.deepEqual(large.remainingReserveShortfall, usd("0"));
});
