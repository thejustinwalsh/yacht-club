import assert from "node:assert/strict";
import test from "node:test";

import {
  calculatePayPeriodActivity,
  InvalidPayPeriodActivityError,
} from "../src/pay-period-activity.ts";
import type { PaycheckReviewDto } from "../src/paycheck-review.ts";

const money = (minor: string) => ({ currency: "USD", minor });

function review(): PaycheckReviewDto {
  return {
    id: "review-1",
    revision: 1,
    status: "completed",
    deposit: {
      eventId: "paycheck-1",
      kind: "paycheck",
      confirmedOn: "2028-03-01",
      sourceIncomeId: "salary",
      amount: money("1000"),
    },
    expectedIncome: money("1000"),
    actualIncome: money("1000"),
    incomeVariance: money("0"),
    period: { startsOn: "2028-03-01", endsOn: "2028-03-14" },
    reservations: [
      { obligationId: "rent", dueOn: "2028-03-05", amount: money("400"), essential: true },
    ],
    allocation: { reserved: money("400"), savings: money("100"), flexibleRemainder: money("500") },
    missing: [],
  };
}

function source(
  sourceId: string,
  classification: "purchase" | "refund",
  minor: string,
  postedAt = "2028-03-05T12:00:00Z",
) {
  return {
    sourceId,
    accountId: "checking",
    postedAt,
    amount: money(minor),
    status: "posted" as const,
    classification,
  };
}

const base = { review: review(), attributions: [], householdTimeZone: "America/Detroit" } as const;

test("counts posted purchases and refunds, then restores attributed reservation coverage", () => {
  const result = calculatePayPeriodActivity({
    ...base,
    sources: [source("purchase-1", "purchase", "-100"), source("refund-1", "refund", "25")],
    attributions: [
      { sourceId: "purchase-1", obligationId: "rent", dueOn: "2028-03-05", amount: money("-100") },
      { sourceId: "refund-1", obligationId: "rent", dueOn: "2028-03-05", amount: money("25") },
    ],
  });
  assert.deepEqual(result.spending, money("100"));
  assert.deepEqual(result.refunds, money("25"));
  assert.deepEqual(result.netSpending, money("75"));
  assert.deepEqual(result.availableSpending, money("500"));
  assert.deepEqual(result.remainingReserved, money("325"));
  assert.deepEqual(result.sourceIds, ["purchase-1", "refund-1"]);
  assert.deepEqual(result.reservations[0], {
    obligationId: "rent",
    dueOn: "2028-03-05",
    reserved: money("400"),
    paid: money("75"),
    remaining: money("325"),
  });
});

test("groups effective activity by household date and conserves daily totals", () => {
  const result = calculatePayPeriodActivity({
    ...base,
    sources: [
      source("late", "purchase", "-100", "2028-03-02T04:30:00Z"),
      source("refund", "refund", "25", "2028-03-02T04:45:00Z"),
      source("next", "purchase", "-50", "2028-03-02T05:30:00Z"),
      source("old", "purchase", "-90", "2028-03-04T12:00:00Z"),
      {
        ...source("replacement", "purchase", "-40", "2028-03-04T12:00:00Z"),
        supersedesSourceId: "old",
      },
      { ...source("pending", "purchase", "-10"), status: "pending" },
      source("outside", "purchase", "-10", "2028-03-15T12:00:00Z"),
    ],
    attributions: [],
  });
  assert.deepEqual(result.sourceIds, ["late", "refund", "next", "replacement"]);
  assert.deepEqual(result.dailyActivity, [
    { date: "2028-03-01", spending: money("100"), refunds: money("25"), netSpending: money("75") },
    { date: "2028-03-02", spending: money("50"), refunds: money("0"), netSpending: money("50") },
    { date: "2028-03-04", spending: money("40"), refunds: money("0"), netSpending: money("40") },
  ]);
  assert.deepEqual(result.spending, money("190"));
  assert.deepEqual(result.refunds, money("25"));
  assert.deepEqual(result.netSpending, money("165"));
  assert.equal(
    result.dailyActivity!.reduce((sum, day) => sum + BigInt(day.spending.minor), 0n),
    BigInt(result.spending.minor),
  );
  assert.equal(
    result.dailyActivity!.reduce((sum, day) => sum + BigInt(day.refunds.minor), 0n),
    BigInt(result.refunds.minor),
  );
  assert.equal(
    result.dailyActivity!.reduce((sum, day) => sum + BigInt(day.netSpending.minor), 0n),
    BigInt(result.netSpending.minor),
  );
});

test("overpayment stays flexible and split attributions cannot exceed the source", () => {
  const result = calculatePayPeriodActivity({
    ...base,
    sources: [source("purchase-1", "purchase", "-500")],
    attributions: [
      { sourceId: "purchase-1", obligationId: "rent", dueOn: "2028-03-05", amount: money("-500") },
    ],
  });
  assert.deepEqual(result.availableSpending, money("400"));
  assert.deepEqual(result.remainingReserved, money("0"));
  assert.throws(
    () =>
      calculatePayPeriodActivity({
        ...base,
        sources: [source("purchase-1", "purchase", "-100")],
        attributions: [
          {
            sourceId: "purchase-1",
            obligationId: "rent",
            dueOn: "2028-03-05",
            amount: money("-50"),
          },
          {
            sourceId: "purchase-1",
            obligationId: "rent",
            dueOn: "2028-03-05",
            amount: money("-50"),
          },
        ],
      }),
    InvalidPayPeriodActivityError,
  );
  assert.throws(
    () =>
      calculatePayPeriodActivity({
        ...base,
        sources: [source("purchase-1", "purchase", "-100")],
        attributions: [
          {
            sourceId: "purchase-1",
            obligationId: "rent",
            dueOn: "2028-03-05",
            amount: money("-101"),
          },
        ],
      }),
    InvalidPayPeriodActivityError,
  );
});

test("ignores pending replacements, transfers, repayments, openings, and income", () => {
  const result = calculatePayPeriodActivity({
    ...base,
    sources: [
      { ...source("pending", "purchase", "-90"), status: "pending" },
      { ...source("posted", "purchase", "-90"), supersedesSourceId: "pending" },
      { ...source("transfer", "purchase", "-1"), classification: "transfer" as const },
      { ...source("repayment", "purchase", "-1"), classification: "card-repayment" as const },
      { ...source("opening", "purchase", "-1"), classification: "opening-balance" as const },
      { ...source("income", "refund", "1"), classification: "income" as const },
    ],
    attributions: [],
  });
  assert.deepEqual(result.spending, money("90"));
  assert.deepEqual(result.refunds, money("0"));
  assert.deepEqual(result.availableSpending, money("410"));
});

test("uses household timezone for period membership and rejects invalid attribution", () => {
  const result = calculatePayPeriodActivity({
    ...base,
    sources: [source("late", "purchase", "-10", "2028-03-15T04:00:00Z")],
    attributions: [],
  });
  assert.deepEqual(result.spending, money("0"));
  assert.throws(
    () =>
      calculatePayPeriodActivity({
        ...base,
        sources: [source("purchase-1", "purchase", "-10")],
        attributions: [
          {
            sourceId: "purchase-1",
            obligationId: "missing",
            dueOn: "2028-03-05",
            amount: money("-10"),
          },
        ],
      }),
    InvalidPayPeriodActivityError,
  );
  assert.throws(
    () =>
      calculatePayPeriodActivity({
        ...base,
        review: { ...review(), period: { startsOn: "2028-03-15", endsOn: "2028-03-14" } },
        sources: [],
      }),
    InvalidPayPeriodActivityError,
  );
});

test("budget envelopes can restore only cash already deducted by strategy commitments", () => {
  const withStrategy = review();
  const input = {
    ...base,
    review: {
      ...withStrategy,
      allocation: { ...withStrategy.allocation, flexibleRemainder: money("300") },
    },
    sources: [],
    additionalProtected: money("200"),
    additionalSpendable: money("150"),
  };
  assert.deepEqual(calculatePayPeriodActivity(input).availableSpending, money("450"));
  assert.throws(
    () => calculatePayPeriodActivity({ ...input, additionalSpendable: money("201") }),
    InvalidPayPeriodActivityError,
  );
});

test("posted correction chains count only the current amount and require attribution review", () => {
  const sources = [
    source("original", "purchase", "-100"),
    { ...source("correction", "purchase", "-120"), supersedesSourceId: "original" },
    { ...source("final", "purchase", "-80"), supersedesSourceId: "correction" },
  ];
  const result = calculatePayPeriodActivity({ ...base, sources });
  assert.deepEqual(result.netSpending, money("80"));
  assert.deepEqual(result.availableSpending, money("420"));
  assert.deepEqual(result.sourceIds, ["final"]);
  // A prior bill attribution must not silently carry an obsolete amount forward.
  assert.throws(
    () =>
      calculatePayPeriodActivity({
        ...base,
        sources,
        attributions: [
          {
            sourceId: "original",
            obligationId: "rent",
            dueOn: "2028-03-05",
            amount: money("-100"),
          },
        ],
      }),
    InvalidPayPeriodActivityError,
  );
});
