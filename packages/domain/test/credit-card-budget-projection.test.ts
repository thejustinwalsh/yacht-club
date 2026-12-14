import test from "node:test";
import assert from "node:assert/strict";
import { parseSaveCreditCardStatementRequest } from "../src/credit-card-statement.ts";
import { projectCreditCardBudget } from "../src/credit-card-budget-projection.ts";
import type { HouseholdStrategy } from "../src/household-strategy.ts";

const statement = parseSaveCreditCardStatementRequest({
  householdId: "home",
  expectedRevision: 0,
  requestId: "req-1",
  statement: {
    accountId: "card-1",
    asOfOn: "2026-01-31",
    balance: { currency: "USD", minor: "10000" },
    annualAprPercent: "12",
    minimumPayment: { currency: "USD", minor: "500" },
    nextPaymentOn: "2026-02-28",
    source: "manual statement",
  },
}).statement;
const rule = (overrides = {}): HouseholdStrategy => ({
  householdId: "home",
  revision: 3,
  currency: "USD",
  allocations: [
    {
      id: "pay-card",
      label: "Card payoff",
      target: { kind: "debt", id: "card-1" },
      funding: "available-cash",
      amount: { kind: "fixed", amount: { currency: "USD", minor: "6000" } },
      schedule: { kind: "monthly", day: { policy: "last-day" } },
      startsOn: "2026-02-01",
      endsOn: null,
      ...overrides,
    },
  ],
});

test("statement parser rejects authority fields and invalid dated/money facts", () => {
  const base = { householdId: "home", expectedRevision: 0, requestId: "r", statement };
  assert.throws(() => parseSaveCreditCardStatementRequest({ ...base, actorId: "owner" }));
  assert.throws(() =>
    parseSaveCreditCardStatementRequest({
      ...base,
      statement: { ...statement, householdId: "other" },
    }),
  );
  assert.throws(() =>
    parseSaveCreditCardStatementRequest({
      ...base,
      statement: { ...statement, nextPaymentOn: "2026-05-01" },
    }),
  );
  assert.throws(() =>
    parseSaveCreditCardStatementRequest({
      ...base,
      statement: { ...statement, annualAprPercent: "12.0" },
    }),
  );
  assert.throws(() =>
    parseSaveCreditCardStatementRequest({
      ...base,
      statement: { ...statement, annualAprPercent: "100.1" },
    }),
  );
});

test("monthly fixed committed debt events amortize exactly and preserve capped events", () => {
  const result = projectCreditCardBudget({
    statement,
    strategy: rule(),
    incomeSchedules: [],
    maxPayments: 12,
  });
  assert.equal(result.status, "available");
  if (result.status !== "available") return;
  const { rows } = result.projection;
  assert.equal(result.strategyRevision, 3);
  assert.equal(rows[0]?.paymentOn, "2026-02-28");
  assert.equal(
    BigInt(rows[0]!.openingBalance.minor) +
      BigInt(rows[0]!.interest.minor) -
      BigInt(rows[0]!.payment.minor),
    BigInt(rows[0]!.closingBalance.minor),
  );
  assert.equal(result.projection.status, "paid-off");
  assert.equal(result.projection.payoffOn, "2026-04-28");
  assert.ok(result.projection.unusedPlannedEvents.length > 0);
});

test("zero balance is paid off without requiring a strategy", () => {
  const zero = { ...statement, balance: { currency: "USD", minor: "0" } };
  const result = projectCreditCardBudget({
    statement: zero,
    strategy: {
      ...rule(),
      currency: "CAD",
      allocations: [
        {
          ...rule().allocations[0]!,
          schedule: { kind: "per-paycheck", incomeSourceId: "missing" },
        },
      ],
    },
    incomeSchedules: [],
    maxPayments: 1,
  });
  assert.equal(result.status, "available");
  if (result.status === "available") assert.equal(result.projection.status, "paid-off");
});

test("percentage rules require a known paycheck schedule and observed future bases", () => {
  const percent = rule({
    amount: { kind: "percentage", basis: "gross-pay", incomeSourceId: "job", basisPoints: 1000 },
  });
  assert.deepEqual(
    projectCreditCardBudget({ statement, strategy: percent, incomeSchedules: [], maxPayments: 1 }),
    { status: "unavailable", reasons: ["future-percentage-basis-unknown"] },
  );
  const paycheck = rule({ schedule: { kind: "per-paycheck", incomeSourceId: "job" } });
  assert.deepEqual(
    projectCreditCardBudget({ statement, strategy: paycheck, incomeSchedules: [], maxPayments: 1 }),
    { status: "unavailable", reasons: ["income-schedule-missing"] },
  );
});

test("finite observed percentage events project exact payments without inventing later bases", () => {
  const paycheck = rule({
    amount: { kind: "percentage", basis: "gross-pay", incomeSourceId: "job", basisPoints: 1000 },
    schedule: { kind: "per-paycheck", incomeSourceId: "job" },
    startsOn: "2026-02-01",
    endsOn: "2026-02-13",
  });
  const incomeSchedules = [
    { incomeSourceId: "job", schedule: { kind: "irregular" as const, expectedOn: ["2026-02-13"] } },
  ];
  const base = {
    incomeSourceId: "job",
    on: "2026-02-13",
    basis: "gross-pay" as const,
    amount: { currency: "USD", minor: "80000" },
  };
  const projected = projectCreditCardBudget({
    statement,
    strategy: paycheck,
    incomeSchedules,
    confirmedBases: [base],
    maxPayments: 1,
  });
  assert.equal(projected.status, "available");
  if (projected.status === "available") {
    assert.deepEqual(projected.projection.rows[0]?.appliedPayments, [
      { allocationId: "pay-card", on: "2026-02-13", amount: { currency: "USD", minor: "8000" } },
    ]);
  }

  const ongoing = { ...paycheck, allocations: [{ ...paycheck.allocations[0]!, endsOn: null }] };
  assert.deepEqual(
    projectCreditCardBudget({
      statement,
      strategy: ongoing,
      incomeSchedules: [
        { incomeSourceId: "job", schedule: { kind: "fortnightly", anchorOn: "2026-02-13" } },
      ],
      confirmedBases: [base],
      maxPayments: 1,
    }),
    { status: "unavailable", reasons: ["future-percentage-basis-unknown"] },
  );
});

test("fixed rules ignore unrelated bases and duplicate matching bases fail closed", () => {
  const unrelatedBase = {
    incomeSourceId: "other-job",
    on: "2026-02-13",
    basis: "gross-pay" as const,
    amount: { currency: "EUR", minor: "900000" },
  };
  const fixed = projectCreditCardBudget({
    statement,
    strategy: rule(),
    incomeSchedules: [],
    confirmedBases: [unrelatedBase],
    maxPayments: 1,
  });
  assert.equal(fixed.status, "available");
  const percent = rule({
    amount: { kind: "percentage", basis: "gross-pay", incomeSourceId: "job", basisPoints: 1000 },
    schedule: { kind: "per-paycheck", incomeSourceId: "job" },
    endsOn: "2026-02-13",
  });
  const duplicateBase = {
    ...unrelatedBase,
    incomeSourceId: "job",
    amount: { currency: "USD", minor: "80000" },
  };
  assert.deepEqual(
    projectCreditCardBudget({
      statement,
      strategy: percent,
      incomeSchedules: [
        { incomeSourceId: "job", schedule: { kind: "irregular", expectedOn: ["2026-02-13"] } },
      ],
      confirmedBases: [duplicateBase, duplicateBase],
      maxPayments: 1,
    }),
    { status: "unavailable", reasons: ["ambiguous-percentage-base"] },
  );
});

test("foreign currency and non-matching rules never fund this card", () => {
  const foreign = { ...statement, minimumPayment: { currency: "CAD", minor: "500" } };
  assert.throws(() =>
    projectCreditCardBudget({
      statement: foreign,
      strategy: null,
      incomeSchedules: [],
      maxPayments: 1,
    }),
  );
  const other = rule({ target: { kind: "debt", id: "other-card" } });
  const result = projectCreditCardBudget({
    statement,
    strategy: other,
    incomeSchedules: [],
    maxPayments: 1,
  });
  assert.deepEqual(result, { status: "unavailable", reasons: ["debt-payment-missing"] });
});

test("three paycheck occurrences in a month remain dated events and insufficient payments capitalize interest", () => {
  const paycheck = rule({
    amount: { kind: "fixed", amount: { currency: "USD", minor: "100" } },
    schedule: { kind: "per-paycheck", incomeSourceId: "job" },
    startsOn: "2026-03-01",
  });
  const result = projectCreditCardBudget({
    statement,
    strategy: paycheck,
    incomeSchedules: [
      {
        incomeSourceId: "job",
        schedule: { kind: "irregular", expectedOn: ["2026-03-05", "2026-03-15", "2026-03-25"] },
      },
    ],
    maxPayments: 2,
  });
  assert.equal(result.status, "available");
  if (result.status !== "available") return;
  assert.deepEqual(
    result.projection.rows[1]?.appliedPayments.map((item) => item.on),
    ["2026-03-05", "2026-03-15", "2026-03-25"],
  );
  const row = result.projection.rows[1]!;
  assert.equal(
    BigInt(row.openingBalance.minor) + BigInt(row.interest.minor) - BigInt(row.payment.minor),
    BigInt(row.closingBalance.minor),
  );
});

test("zero APR and strategy validation retain exact fixed-payment behavior", () => {
  const zeroApr = { ...statement, annualAprPercent: "0" };
  const onePayment = projectCreditCardBudget({
    statement: zeroApr,
    strategy: rule({ amount: { kind: "fixed", amount: { currency: "USD", minor: "50" } } }),
    incomeSchedules: [],
    maxPayments: 1,
  });
  assert.equal(onePayment.status, "available");
  if (onePayment.status === "available") {
    assert.equal(onePayment.projection.rows[0]?.interest.minor, "0");
    assert.equal(onePayment.projection.rows[0]?.closingBalance.minor, "9950");
  }
  const duplicateDestination = rule();
  assert.throws(() =>
    projectCreditCardBudget({
      statement,
      strategy: {
        ...duplicateDestination,
        allocations: [
          ...duplicateDestination.allocations,
          { ...duplicateDestination.allocations[0]!, id: "duplicate-rule" },
        ],
      },
      incomeSchedules: [],
      maxPayments: 1,
    }),
  );
  assert.throws(() =>
    projectCreditCardBudget({ statement, strategy: null, incomeSchedules: [], maxPayments: 601 }),
  );
});

test("monthly due dates recover the original day after February clamping", () => {
  const anchored = {
    ...statement,
    asOfOn: "2026-01-01",
    nextPaymentOn: "2026-01-31",
    annualAprPercent: "0",
  };
  const zeroRule = rule({
    amount: { kind: "fixed", amount: { currency: "USD", minor: "0" } },
    schedule: { kind: "monthly", day: { policy: "last-day" } },
    startsOn: "2026-01-01",
  });
  const result = projectCreditCardBudget({
    statement: anchored,
    strategy: zeroRule,
    incomeSchedules: [],
    maxPayments: 4,
  });
  assert.equal(result.status, "available");
  if (result.status === "available")
    assert.deepEqual(
      result.projection.rows.map((row) => row.paymentOn),
      ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"],
    );
});

test("runtime APR validation rejects a rate above 100 percent", () => {
  assert.throws(() =>
    projectCreditCardBudget({
      statement: { ...statement, annualAprPercent: "100.1" },
      strategy: rule(),
      incomeSchedules: [],
      maxPayments: 1,
    }),
  );
});

test("unrelated strategy schedules do not invalidate the card projection", () => {
  const unrelated = {
    ...rule(),
    allocations: [
      ...rule().allocations,
      {
        ...rule().allocations[0]!,
        id: "other",
        target: { kind: "debt" as const, id: "other-card" },
        schedule: { kind: "per-paycheck" as const, incomeSourceId: "unconfigured" },
      },
    ],
  };
  const result = projectCreditCardBudget({
    statement,
    strategy: unrelated,
    incomeSchedules: [],
    maxPayments: 1,
  });
  assert.equal(result.status, "available");
});

test("a finite irregular paycheck schedule stops at its last known payment", () => {
  const paycheck = rule({
    amount: { kind: "fixed", amount: { currency: "USD", minor: "100" } },
    schedule: { kind: "per-paycheck", incomeSourceId: "job" },
    startsOn: "2026-02-01",
  });
  const result = projectCreditCardBudget({
    statement: { ...statement, asOfOn: "2026-02-27", nextPaymentOn: "2026-02-28" },
    strategy: paycheck,
    incomeSchedules: [
      { incomeSourceId: "job", schedule: { kind: "irregular", expectedOn: ["2026-03-09"] } },
    ],
    maxPayments: 600,
  });
  assert.equal(result.status, "available");
  if (result.status !== "available") return;
  assert.equal(result.projection.status, "schedule-exhausted");
  assert.deepEqual(
    result.projection.rows.map((row) => row.paymentOn),
    ["2026-02-28", "2026-03-28"],
  );
  assert.equal(result.projection.rows[1]?.appliedPayments[0]?.on, "2026-03-09");
  assert.ok(BigInt(result.projection.totalInterest.minor) < 2000n);
});

test("an ended monthly rule stops after its last occurrence", () => {
  const bounded = rule({
    amount: { kind: "fixed", amount: { currency: "USD", minor: "1" } },
    startsOn: "2026-01-01",
    endsOn: "2026-03-31",
  });
  const result = projectCreditCardBudget({
    statement: {
      ...statement,
      asOfOn: "2026-01-01",
      nextPaymentOn: "2026-01-31",
      annualAprPercent: "0",
    },
    strategy: bounded,
    incomeSchedules: [],
    maxPayments: 600,
  });
  assert.equal(result.status, "available");
  if (result.status !== "available") return;
  assert.equal(result.projection.status, "schedule-exhausted");
  assert.deepEqual(
    result.projection.rows.map((row) => row.paymentOn),
    ["2026-01-31", "2026-02-28", "2026-03-31"],
  );
});

test("an empty finite schedule is unavailable, while a recurring zero rule keeps the horizon", () => {
  const emptyFinite = rule({
    schedule: { kind: "irregular", expectedOn: [] },
    startsOn: "2026-02-01",
  });
  assert.deepEqual(
    projectCreditCardBudget({
      statement,
      strategy: emptyFinite,
      incomeSchedules: [],
      maxPayments: 2,
    }),
    {
      status: "unavailable",
      reasons: ["payment-schedule-exhausted"],
    },
  );
  const recurringZero = rule({
    amount: { kind: "fixed", amount: { currency: "USD", minor: "0" } },
  });
  const recurring = projectCreditCardBudget({
    statement,
    strategy: recurringZero,
    incomeSchedules: [],
    maxPayments: 2,
  });
  assert.equal(recurring.status, "available");
  if (recurring.status === "available") {
    assert.equal(recurring.projection.status, "horizon-exceeded");
    assert.equal(recurring.projection.rows.length, 2);
  }
});

test("finite schedule dates beyond the requested horizon remain horizon-exceeded", () => {
  const futureIrregular = rule({
    amount: { kind: "fixed", amount: { currency: "USD", minor: "1" } },
    schedule: { kind: "irregular", expectedOn: ["2026-05-09"] },
    startsOn: "2026-02-01",
  });
  const irregular = projectCreditCardBudget({
    statement,
    strategy: futureIrregular,
    incomeSchedules: [],
    maxPayments: 2,
  });
  assert.equal(irregular.status, "available");
  if (irregular.status === "available") {
    assert.equal(irregular.projection.status, "horizon-exceeded");
    assert.equal(irregular.projection.rows.length, 2);
  }

  const endsLater = rule({
    amount: { kind: "fixed", amount: { currency: "USD", minor: "1" } },
    startsOn: "2026-02-01",
    endsOn: "2026-04-30",
  });
  const bounded = projectCreditCardBudget({
    statement,
    strategy: endsLater,
    incomeSchedules: [],
    maxPayments: 2,
  });
  assert.equal(bounded.status, "available");
  if (bounded.status === "available") {
    assert.equal(bounded.projection.status, "horizon-exceeded");
    assert.equal(bounded.projection.rows.length, 2);
  }
});
