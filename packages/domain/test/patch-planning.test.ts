import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateGoalContribution,
  calculatePurchaseAffordability,
  InvalidPatchPlanningInputError,
  type GoalContributionInput,
  type PurchasePlanningInput,
} from "../src/patch-planning.ts";

const money = (minor: string, currency = "USD") => ({ currency, minor });

function purchaseInput(overrides: Partial<PurchasePlanningInput> = {}): PurchasePlanningInput {
  return {
    currentOn: "2026-10-12",
    purchase: { kind: "one-time", amount: money("30000") },
    operatingCosts: { knownRecurring: [], unknownKinds: [] },
    cash: {
      availableSpending: money("100000"),
      reserveBalance: money("20000"),
      reserveFloor: money("50000"),
    },
    payPeriod: {
      startsOn: "2026-10-09",
      endsOn: "2026-10-22",
      schedule: { kind: "fortnightly", anchorOn: "2026-10-02" },
      confirmedIncome: money("500000"),
      expectedIncome: money("200000"),
      existingObligations: money("100000"),
      plannedSpending: money("200000"),
      plannedGoalContributions: money("170000"),
    },
    ...overrides,
  };
}

function goalInput(overrides: Partial<GoalContributionInput> = {}): GoalContributionInput {
  return {
    currentOn: "2026-10-12",
    goal: {
      target: money("100000"),
      alreadyFunded: money("0"),
      deadlineOn: "2026-11-14",
    },
    incomeSchedule: { kind: "fortnightly", anchorOn: "2026-10-02" },
    confirmedIncomePerPayPeriod: money("500000"),
    expectedIncomePerPayPeriod: money("1000000"),
    existingPerPayPeriodCommitments: money("200000"),
    ...overrides,
  };
}

test("one-time purchase conserves exact cash and pay-period capacity without double-subtracting reserve", () => {
  const result = calculatePurchaseAffordability(purchaseInput());
  assert.equal(result.status, "tight");
  assert.equal(result.cash.before?.minor, "100000");
  assert.equal(result.cash.purchaseCost?.minor, "30000");
  assert.equal(result.cash.after?.minor, "70000");
  assert.equal(result.cash.reserveShortfall.before?.minor, "30000");
  assert.equal(result.cash.reserveShortfall.after?.minor, "30000");
  assert.equal(result.payPeriod.capacityBefore?.minor, "30000");
  assert.equal(result.payPeriod.purchaseCost?.minor, "30000");
  assert.equal(result.payPeriod.capacityAfter?.minor, "0");
  assert.equal(result.payPeriod.conditionalCapacityAfterExpectedIncome?.minor, "200000");
  assert.deepEqual(result.missingInputs, []);
});

test("a cash gap increases reserve shortfall by the exact amount that would cross the protected boundary", () => {
  const result = calculatePurchaseAffordability(
    purchaseInput({
      purchase: { kind: "one-time", amount: money("120000") },
      cash: {
        availableSpending: money("100000"),
        reserveBalance: money("60000"),
        reserveFloor: money("50000"),
      },
    }),
  );
  assert.equal(result.cash.after?.minor, "-20000");
  assert.equal(result.cash.reserveShortfall.before?.minor, "0");
  assert.equal(result.cash.reserveShortfall.after?.minor, "10000");
  assert.equal(result.cash.status, "short");
  assert.equal(result.status, "short");
});

test("recurring and operating costs count scheduled dates, not an assumed monthly multiplier", () => {
  const result = calculatePurchaseAffordability(
    purchaseInput({
      purchase: {
        kind: "recurring",
        amount: money("15000"),
        schedule: { kind: "fortnightly", anchorOn: "2026-10-16" },
      },
      operatingCosts: {
        knownRecurring: [
          {
            kind: "insurance",
            amount: money("8000"),
            schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
          },
        ],
        unknownKinds: [],
      },
    }),
  );
  assert.equal(result.payPeriod.payDatesRemaining, 1);
  assert.equal(result.payPeriod.purchaseCost?.minor, "23000");
  assert.equal(result.costs.knownCostInPeriod?.minor, "23000");
  assert.equal(result.status, "fits");
});

test("financing reports known installment impact and keeps unknown term, APR, and ownership costs explicit", () => {
  const result = calculatePurchaseAffordability(
    purchaseInput({
      purchase: {
        kind: "financed",
        upfront: money("25000"),
        payment: money("18000"),
        paymentSchedule: { kind: "monthly", day: { policy: "exact-day", day: 18 } },
        termMonths: null,
        aprBasisPoints: null,
      },
      operatingCosts: { knownRecurring: [], unknownKinds: ["registration", "maintenance"] },
    }),
  );
  assert.equal(result.status, "needs-information");
  assert.deepEqual(result.missingInputs, [
    "purchase.termMonths",
    "purchase.aprBasisPoints",
    "operatingCosts.unknownKinds.registration",
    "operatingCosts.unknownKinds.maintenance",
  ]);
  assert.equal(result.cash.after?.minor, "75000");
  assert.equal(result.payPeriod.purchaseCost, null);
  assert.equal(result.costs.scheduledPaymentsInPeriod?.minor, "18000");
  assert.equal(result.costs.operatingCostsInPeriod, null);
});

test("missing expected income does not turn a confirmed result into an unknown result", () => {
  const result = calculatePurchaseAffordability(
    purchaseInput({
      payPeriod: { ...purchaseInput().payPeriod, expectedIncome: null },
      tightRemainder: money("5000"),
    }),
  );
  assert.equal(result.status, "tight");
  assert.equal(result.payPeriod.expectedIncome, null);
  assert.equal(result.payPeriod.conditionalCapacityAfterExpectedIncome, null);
  assert.deepEqual(result.missingInputs, []);
});

test("goal contribution counts the configured fortnightly dates and uses exact ceiling division", () => {
  const result = calculateGoalContribution(
    goalInput({ goal: { ...goalInput().goal, target: money("10001") } }),
  );
  assert.equal(result.payDatesRemaining, 3);
  assert.equal(result.goalShortfall.minor, "10001");
  assert.equal(result.requiredPerPaycheck?.minor, "3334");
  assert.equal(result.confirmedCapacityPerPaycheck?.minor, "300000");
  assert.equal(result.conditionalCapacityPerPaycheck?.minor, "1300000");
  assert.equal(result.remainderAfterContribution?.minor, "296666");
  assert.equal(result.status, "fits");
});

test("irregular pay dates are counted exactly and expected income never rescues a short status", () => {
  const result = calculateGoalContribution(
    goalInput({
      incomeSchedule: {
        kind: "irregular",
        expectedOn: ["2026-10-20", "2026-11-03", "2026-11-13"],
      },
      goal: { ...goalInput().goal, target: money("900001") },
    }),
  );
  assert.equal(result.payDatesRemaining, 3);
  assert.equal(result.requiredPerPaycheck?.minor, "300001");
  assert.equal(result.confirmedCapacityPerPaycheck?.minor, "300000");
  assert.equal(result.conditionalCapacityPerPaycheck?.minor, "1300000");
  assert.equal(result.status, "short");
});

test("exact zero is tight by default and configured thresholds are household supplied", () => {
  const input = goalInput({
    goal: { ...goalInput().goal, target: money("900000") },
    expectedIncomePerPayPeriod: null,
  });
  assert.equal(calculateGoalContribution(input).status, "tight");
  assert.equal(
    calculateGoalContribution({ ...input, tightRemainder: money("100") }).status,
    "tight",
  );
});

test("invalid dates, negative amounts, refunds, and mixed currencies are rejected", () => {
  assert.throws(
    () => calculatePurchaseAffordability(purchaseInput({ currentOn: "2026-02-30" })),
    InvalidPatchPlanningInputError,
  );
  assert.throws(
    () =>
      calculatePurchaseAffordability(
        purchaseInput({ purchase: { kind: "one-time", amount: money("-1") } }),
      ),
    InvalidPatchPlanningInputError,
  );
  assert.throws(
    () =>
      calculatePurchaseAffordability(
        purchaseInput({ purchase: { kind: "one-time", amount: money("100", "EUR") } }),
      ),
    Error,
  );
  assert.throws(
    () =>
      calculateGoalContribution(
        goalInput({ goal: { ...goalInput().goal, alreadyFunded: money("-1") } }),
      ),
    InvalidPatchPlanningInputError,
  );
  assert.throws(
    () =>
      calculateGoalContribution(
        goalInput({ goal: { ...goalInput().goal, deadlineOn: "2026-10-12" } }),
      ),
    InvalidPatchPlanningInputError,
  );
});
