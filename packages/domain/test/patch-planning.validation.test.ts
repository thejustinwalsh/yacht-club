import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateGoalContribution,
  calculatePurchaseAffordability,
  InvalidPatchPlanningInputError,
  type GoalContributionInput,
  type PurchasePlanningInput,
} from "../src/patch-planning.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

function purchase(overrides: Partial<PurchasePlanningInput> = {}): PurchasePlanningInput {
  return {
    currentOn: "2026-10-12",
    purchase: { kind: "one-time", amount: usd("1000") },
    operatingCosts: { knownRecurring: [], unknownKinds: [] },
    cash: {
      availableSpending: usd("10000"),
      reserveBalance: usd("8000"),
      reserveFloor: usd("5000"),
    },
    payPeriod: {
      startsOn: "2026-10-09",
      endsOn: "2026-10-22",
      schedule: { kind: "fortnightly", anchorOn: "2026-10-09" },
      confirmedIncome: usd("10000"),
      expectedIncome: usd("90000"),
      existingObligations: usd("2000"),
      plannedSpending: usd("3000"),
      plannedGoalContributions: usd("4000"),
    },
    ...overrides,
  };
}

function goal(overrides: Partial<GoalContributionInput> = {}): GoalContributionInput {
  return {
    currentOn: "2026-10-12",
    goal: { target: usd("10001"), alreadyFunded: usd("1"), deadlineOn: "2026-11-14" },
    incomeSchedule: { kind: "fortnightly", anchorOn: "2026-10-02" },
    confirmedIncomePerPayPeriod: usd("5000"),
    expectedIncomePerPayPeriod: usd("8000"),
    existingPerPayPeriodCommitments: usd("3000"),
    ...overrides,
  };
}

test("one-time, recurring, and financed purchases keep upfront and scheduled costs distinct", () => {
  const once = calculatePurchaseAffordability(
    purchase({ purchase: { kind: "one-time", amount: usd("2500") } }),
  );
  assert.equal(once.cash.purchaseCost?.minor, "2500");
  assert.equal(once.payPeriod.purchaseCost?.minor, "2500");
  assert.equal(once.costs.scheduledPaymentsInPeriod?.minor, "0");

  const recurring = calculatePurchaseAffordability(
    purchase({
      purchase: {
        kind: "recurring",
        amount: usd("1200"),
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
      },
    }),
  );
  assert.equal(recurring.cash.purchaseCost?.minor, "0");
  assert.equal(recurring.payPeriod.purchaseCost?.minor, "1200");
  assert.equal(recurring.costs.upfront?.minor, "0");

  const financed = calculatePurchaseAffordability(
    purchase({
      purchase: {
        kind: "financed",
        upfront: usd("2200"),
        payment: usd("700"),
        paymentSchedule: { kind: "monthly", day: { policy: "exact-day", day: 18 } },
        termMonths: 12,
        aprBasisPoints: 0,
      },
    }),
  );
  assert.equal(financed.cash.purchaseCost?.minor, "2200");
  assert.equal(financed.payPeriod.purchaseCost?.minor, "2900");
  assert.equal(financed.costs.scheduledPaymentsInPeriod?.minor, "700");
});

test("fortnightly, semimonthly, and irregular costs use only schedule dates still ahead in this period", () => {
  const cases = [
    {
      name: "fortnightly",
      schedule: { kind: "fortnightly" as const, anchorOn: "2026-10-16" },
      expected: "100",
    },
    {
      name: "semimonthly",
      schedule: {
        kind: "semimonthly" as const,
        firstDay: { policy: "exact-day" as const, day: 10 },
        secondDay: { policy: "exact-day" as const, day: 20 },
      },
      expected: "100",
    },
    {
      name: "irregular",
      schedule: {
        kind: "irregular" as const,
        expectedOn: ["2026-10-11", "2026-10-12", "2026-10-20", "2026-10-23"],
      },
      expected: "200",
    },
  ];
  for (const row of cases) {
    const result = calculatePurchaseAffordability(
      purchase({
        purchase: { kind: "recurring", amount: usd("100"), schedule: row.schedule },
      }),
    );
    assert.equal(result.payPeriod.purchaseCost?.minor, row.expected, row.name);
  }
});

test("partial pay periods exclude passed monthly expenses and include a due-today charge once", () => {
  const result = calculatePurchaseAffordability(
    purchase({
      currentOn: "2026-10-16",
      purchase: {
        kind: "recurring",
        amount: usd("500"),
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
      },
      operatingCosts: {
        knownRecurring: [
          {
            kind: "insurance",
            amount: usd("300"),
            schedule: { kind: "monthly", day: { policy: "exact-day", day: 18 } },
          },
        ],
        unknownKinds: [],
      },
    }),
  );
  assert.equal(result.payPeriod.purchaseCost?.minor, "300");
  assert.equal(result.costs.operatingCostsInPeriod?.minor, "300");
  assert.equal(result.payPeriod.payDatesRemaining, 0);
});

test("unknown operating costs block a complete verdict while known amounts remain visible", () => {
  const result = calculatePurchaseAffordability(
    purchase({
      purchase: { kind: "one-time", amount: usd("500") },
      operatingCosts: {
        knownRecurring: [
          {
            kind: "insurance",
            amount: usd("200"),
            schedule: { kind: "monthly", day: { policy: "exact-day", day: 20 } },
          },
        ],
        unknownKinds: ["maintenance"],
      },
    }),
  );
  assert.equal(result.status, "needs-information");
  assert.equal(result.payPeriod.purchaseCost, null);
  assert.equal(result.costs.upfront?.minor, "500");
  assert.equal(result.costs.operatingCostsInPeriod, null);
  assert.deepEqual(result.missingInputs, ["operatingCosts.unknownKinds.maintenance"]);
});

test("available spending is already reserve-adjusted and a known reserve gap is not subtracted twice", () => {
  const result = calculatePurchaseAffordability(
    purchase({
      purchase: { kind: "one-time", amount: usd("1000") },
      cash: {
        availableSpending: usd("2000"),
        reserveBalance: usd("1000"),
        reserveFloor: usd("4000"),
      },
    }),
  );
  assert.equal(result.cash.after?.minor, "1000");
  assert.equal(result.cash.reserveShortfall.before?.minor, "3000");
  assert.equal(result.cash.reserveShortfall.after?.minor, "3000");
});

test("expected income is shown as conditional capacity and never changes the confirmed verdict", () => {
  const baseline = calculatePurchaseAffordability(
    purchase({ purchase: { kind: "one-time", amount: usd("1000") } }),
  );
  const largerExpectation = calculatePurchaseAffordability(
    purchase({
      purchase: { kind: "one-time", amount: usd("1000") },
      payPeriod: { ...purchase().payPeriod, expectedIncome: usd("999999") },
    }),
  );
  assert.equal(baseline.status, "tight");
  assert.equal(largerExpectation.status, "tight");
  assert.equal(baseline.payPeriod.capacityAfter?.minor, "0");
  assert.equal(largerExpectation.payPeriod.capacityAfter?.minor, "0");
  assert.equal(largerExpectation.payPeriod.conditionalCapacityAfterExpectedIncome?.minor, "999999");
});

test("missing spendable cash cannot produce a hard overall fit or short conclusion from period arithmetic alone", () => {
  const affordablePeriodOnly = calculatePurchaseAffordability(
    purchase({
      purchase: { kind: "one-time", amount: usd("100") },
      cash: { availableSpending: null, reserveBalance: usd("5000"), reserveFloor: usd("1000") },
    }),
  );
  assert.equal(affordablePeriodOnly.payPeriod.capacityAfter?.minor, "900");
  assert.equal(affordablePeriodOnly.status, "needs-information");
  assert.ok(affordablePeriodOnly.missingInputs.includes("cash.availableSpending"));

  const shortPeriodOnly = calculatePurchaseAffordability(
    purchase({
      purchase: { kind: "one-time", amount: usd("5000") },
      cash: { availableSpending: null, reserveBalance: usd("5000"), reserveFloor: usd("1000") },
    }),
  );
  assert.equal(shortPeriodOnly.payPeriod.capacityAfter?.minor, "-4000");
  assert.equal(shortPeriodOnly.payPeriod.status, "needs-information");
  assert.equal(shortPeriodOnly.status, "needs-information");
});

test("goal contributions count dates strictly after today through the deadline, including a same-day deadline paycheck", () => {
  const result = calculateGoalContribution(
    goal({
      currentOn: "2026-10-20",
      incomeSchedule: {
        kind: "irregular",
        expectedOn: ["2026-10-20", "2026-10-21", "2026-11-03", "2026-11-14", "2026-11-15"],
      },
      goal: { target: usd("10001"), alreadyFunded: usd("0"), deadlineOn: "2026-11-14" },
      confirmedIncomePerPayPeriod: usd("4000"),
      expectedIncomePerPayPeriod: usd("99999"),
      existingPerPayPeriodCommitments: usd("3000"),
    }),
  );
  assert.equal(result.payDatesRemaining, 3);
  assert.equal(result.goalShortfall.minor, "10001");
  assert.equal(result.requiredPerPaycheck?.minor, "3334");
  assert.equal(result.confirmedCapacityPerPaycheck?.minor, "1000");
  assert.equal(result.conditionalCapacityPerPaycheck?.minor, "100999");
  assert.equal(result.remainderAfterContribution?.minor, "-2334");
  assert.equal(result.status, "short");
});

test("goal ceil division, already-funded balance, and very large integer amounts stay exact", () => {
  const target = "9007199254740993123456789012345678901234567890123456789";
  const alreadyFunded = "9007199254740993123456789012345678901234567890123456780";
  const result = calculateGoalContribution(
    goal({
      goal: { target: usd(target), alreadyFunded: usd(alreadyFunded), deadlineOn: "2026-11-14" },
      incomeSchedule: { kind: "fortnightly", anchorOn: "2026-10-02" },
    }),
  );
  assert.equal(result.goalShortfall.minor, "9");
  assert.equal(result.payDatesRemaining, 3);
  assert.equal(result.requiredPerPaycheck?.minor, "3");

  const funded = calculateGoalContribution(
    goal({
      goal: { target: usd("700"), alreadyFunded: usd("900"), deadlineOn: "2026-11-14" },
      confirmedIncomePerPayPeriod: usd("4000"),
      existingPerPayPeriodCommitments: usd("3000"),
    }),
  );
  assert.equal(funded.goalShortfall.minor, "0");
  assert.equal(funded.requiredPerPaycheck?.minor, "0");
  assert.equal(funded.remainderAfterContribution?.minor, "1000");
});

test("low, minimum, and balanced reserves are independently reflected without changing spendable cash", () => {
  const examples = [
    { reserve: "999", floor: "1000", before: "1", after: "1" },
    { reserve: "1000", floor: "1000", before: "0", after: "0" },
    { reserve: "1500", floor: "1000", before: "0", after: "0" },
  ];
  for (const example of examples) {
    const result = calculatePurchaseAffordability(
      purchase({
        purchase: { kind: "one-time", amount: usd("100") },
        cash: {
          availableSpending: usd("500"),
          reserveBalance: usd(example.reserve),
          reserveFloor: usd(example.floor),
        },
      }),
    );
    assert.equal(result.cash.after?.minor, "400");
    assert.equal(result.cash.reserveShortfall.before?.minor, example.before);
    assert.equal(result.cash.reserveShortfall.after?.minor, example.after);
  }
});

test("thresholds are caller-supplied and current date must be within the represented period", () => {
  const positiveButSmallRemainder = calculateGoalContribution(
    goal({
      goal: { target: usd("10001"), alreadyFunded: usd("0"), deadlineOn: "2026-11-14" },
      confirmedIncomePerPayPeriod: usd("3335"),
      existingPerPayPeriodCommitments: usd("0"),
      expectedIncomePerPayPeriod: null,
    }),
  );
  assert.equal(positiveButSmallRemainder.remainderAfterContribution?.minor, "1");
  assert.equal(positiveButSmallRemainder.status, "fits");
  assert.equal(
    calculateGoalContribution({
      ...goal({
        goal: { target: usd("10001"), alreadyFunded: usd("0"), deadlineOn: "2026-11-14" },
        confirmedIncomePerPayPeriod: usd("3335"),
        existingPerPayPeriodCommitments: usd("0"),
        expectedIncomePerPayPeriod: null,
      }),
      tightRemainder: usd("10000"),
    }).status,
    "tight",
  );

  assert.throws(
    () => calculatePurchaseAffordability(purchase({ currentOn: "2026-10-23" })),
    InvalidPatchPlanningInputError,
  );
});
