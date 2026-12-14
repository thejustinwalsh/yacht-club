import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateHouseholdPaychecks,
  type HouseholdPaycheckAggregateInput,
} from "../src/household-paycheck-aggregate.ts";

const money = (minor: string): { currency: string; minor: string } => ({ currency: "USD", minor });

function entry(
  id: string,
  eventId: string,
  sourceIncomeId: string,
  start: string,
  end: string,
  income: string,
  savings: string,
  reserved: string,
  flexible: string,
  allocationId: string,
  allocationOn: string,
): HouseholdPaycheckAggregateInput["reviews"][number] {
  const review = {
    id,
    revision: 1,
    status: "completed" as const,
    deposit: {
      eventId,
      kind: "paycheck" as const,
      confirmedOn: start,
      sourceIncomeId,
      amount: money(income),
    },
    expectedIncome: null,
    actualIncome: money(income),
    incomeVariance: null,
    period: { startsOn: start, endsOn: end },
    reservations: [
      { obligationId: "card-1", dueOn: allocationOn, amount: money(reserved), essential: true },
    ],
    allocation: {
      reserved: money(reserved),
      savings: money(savings),
      flexibleRemainder: money(flexible),
    },
    missing: [],
  };
  return {
    review,
    proposal: {
      id: `proposal-${id}`,
      version: 1,
      status: "proposed",
      sourceReviewId: id,
      sourceDepositEventId: eventId,
      strategyRevision: 1,
      allocations: [
        { id: "obligations", kind: "reserved", amount: money(reserved) },
        { id: "savings", kind: "savings", amount: money(savings) },
        { id: "flexible-remainder", kind: "spendable", amount: money(flexible) },
      ],
      strategyAllocations: [
        {
          allocationId,
          target: { kind: "debt", id: "card-1" },
          on: allocationOn,
          funding: "available-cash",
          amount: money("5000"),
        },
      ],
      period: { startsOn: start, endsOn: end },
    },
  };
}

test("combines concurrent income sources and unions overlapping ledger sources", () => {
  const first = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "debt-a",
    "2028-01-10",
  );
  const second = entry(
    "review-b",
    "deposit-b",
    "partner",
    "2028-01-10",
    "2028-01-24",
    "50000",
    "5000",
    "10000",
    "30000",
    "debt-b",
    "2028-01-10",
  );
  const input: HouseholdPaycheckAggregateInput = {
    reviews: [first, second],
    householdTimeZone: "UTC",
    strategyOccurrenceScopes: [
      { allocationId: "debt-a", scope: "global" },
      { allocationId: "debt-b", scope: "per-paycheck", incomeSourceId: "partner" },
    ],
    sources: [
      {
        sourceId: "purchase-1",
        accountId: "card",
        postedAt: "2028-01-12T12:00:00Z",
        amount: money("-12000"),
        status: "posted",
        classification: "purchase",
      },
      {
        sourceId: "purchase-2",
        accountId: "card",
        postedAt: "2028-01-20T12:00:00Z",
        amount: money("-3000"),
        status: "posted",
        classification: "purchase",
      },
    ],
    attributions: [],
  };
  const result = aggregateHouseholdPaychecks(input);
  assert.equal(result.status, "combined-period");
  assert.deepEqual(result.actualIncome, money("150000"));
  assert.deepEqual(result.savings, money("15000"));
  assert.deepEqual(result.reserved, money("20000"));
  assert.deepEqual(result.strategyProtected, money("10000"));
  assert.deepEqual(result.flexibleRemainder, money("105000"));
  assert.deepEqual(result.spending, money("15000"));
  assert.deepEqual(result.availableSpending, money("90000"));
  assert.deepEqual(result.remainingReserved, money("20000"));
  assert.equal(result.period?.startsOn, "2028-01-01");
  assert.equal(result.period?.endsOn, "2028-01-24");
  assert.equal(result.nextPaydayOn, "2028-01-16");
  assert.deepEqual(
    result.dailyActivity.map((day) => day.date),
    ["2028-01-12", "2028-01-20"],
  );
  assert.deepEqual(result.dailyActivity[0]?.spending, money("12000"));
  assert.deepEqual(
    BigInt(result.actualIncome?.minor ?? "0"),
    BigInt(result.savings?.minor ?? "0") +
      BigInt(result.reserved?.minor ?? "0") +
      BigInt(result.strategyProtected?.minor ?? "0") +
      BigInt(result.flexibleRemainder?.minor ?? "0"),
  );
  assert.equal(result.sourceIds.length, 2);
  assert.equal(result.strategyOccurrences.length, 2);
});

test("linked review savings aggregate only as the selected reserve", () => {
  const base = entry(
    "review-linked",
    "deposit-linked",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "reserve-rule",
    "2028-01-10",
  );
  const linked = {
    ...base,
    proposal: {
      ...base.proposal,
      savingsTreatment: {
        kind: "included-in-reserve" as const,
        targetId: "emergency",
        originalAmount: money("10000"),
        budgetAmount: money("5000"),
      },
      allocations: [
        { id: "obligations" as const, kind: "reserved" as const, amount: money("20000") },
        { id: "savings" as const, kind: "savings" as const, amount: money("0") },
        {
          id: "flexible-remainder" as const,
          kind: "spendable" as const,
          amount: money("75000"),
        },
      ],
      strategyAllocations: [
        {
          allocationId: "reserve-rule",
          target: { kind: "reserve" as const, id: "emergency" },
          on: "2028-01-10",
          funding: "available-cash" as const,
          amount: money("5000"),
        },
      ],
    },
  };
  const result = aggregateHouseholdPaychecks({
    reviews: [linked],
    sources: [],
    attributions: [],
    householdTimeZone: "Etc/UTC",
    strategyOccurrenceScopes: [{ allocationId: "reserve-rule", scope: "global" }],
  });
  assert.equal(result.status, "single-period");
  if (result.status !== "single-period") return;
  assert.ok(result.savings);
  assert.ok(result.strategyProtected);
  assert.ok(result.flexibleRemainder);
  assert.equal(result.savings.minor, "0");
  assert.equal(result.strategyProtected.minor, "5000");
  assert.equal(result.flexibleRemainder.minor, "75000");
});

test("uses configured per-paycheck income source for occurrence identity", () => {
  const first = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "debt-a",
    "2028-01-10",
  );
  const second = entry(
    "review-b",
    "deposit-b",
    "partner",
    "2028-01-10",
    "2028-01-24",
    "50000",
    "5000",
    "10000",
    "30000",
    "debt-a",
    "2028-01-10",
  );
  const result = aggregateHouseholdPaychecks({
    reviews: [first, second],
    sources: [],
    attributions: [],
    householdTimeZone: "UTC",
    strategyOccurrenceScopes: [
      { allocationId: "debt-a", scope: "per-paycheck", incomeSourceId: "salary" },
    ],
  });
  assert.equal(result.strategyOccurrences.length, 1);
});

test("deduplicates shared category funding and counts paid obligations once", () => {
  const first = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "category-a",
    "2028-01-10",
  );
  const second = entry(
    "review-b",
    "deposit-b",
    "partner",
    "2028-01-10",
    "2028-01-24",
    "50000",
    "5000",
    "10000",
    "30000",
    "category-a",
    "2028-01-10",
  );
  const reviews = [first, second].map((item) => ({
    review: item.review,
    proposal: {
      ...item.proposal,
      strategyAllocations: item.proposal.strategyAllocations?.map((allocationEntry) => ({
        ...allocationEntry,
        target: { kind: "budget-category" as const, id: "category-a" },
      })),
    },
  }));
  const result = aggregateHouseholdPaychecks({
    reviews,
    householdTimeZone: "UTC",
    strategyOccurrenceScopes: [{ allocationId: "category-a", scope: "global" }],
    sources: [
      {
        sourceId: "paid-card",
        accountId: "card",
        postedAt: "2028-01-12T12:00:00Z",
        amount: money("-5000"),
        status: "posted",
        classification: "purchase",
      },
      {
        sourceId: "refund",
        accountId: "card",
        postedAt: "2028-01-13T12:00:00Z",
        amount: money("1000"),
        status: "posted",
        classification: "refund",
      },
    ],
    attributions: [
      {
        sourceId: "paid-card",
        splits: [{ obligationId: "card-1", dueOn: "2028-01-10", amount: money("-5000") }],
      },
    ],
  });
  assert.deepEqual(result.categorySpendable, money("5000"));
  assert.deepEqual(result.strategyProtected, money("5000"));
  assert.deepEqual(result.spending, money("5000"));
  assert.deepEqual(result.refunds, money("1000"));
  assert.deepEqual(result.availableSpending, money("116000"));
  assert.deepEqual(result.remainingReserved, money("15000"));
});

test("does not invent totals when occurrence scope is absent", () => {
  const first = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "debt-a",
    "2028-01-10",
  );
  const result = aggregateHouseholdPaychecks({
    reviews: [first],
    sources: [],
    attributions: [],
    householdTimeZone: "UTC",
  });
  assert.equal(result.status, "unavailable");
  assert.equal(result.unresolved[0]?.reason, "missing-occurrence-scope");
});

test("returns mixed-currencies without arithmetic", () => {
  const first = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "debt-a",
    "2028-01-10",
  );
  const result = aggregateHouseholdPaychecks({
    reviews: [first],
    sources: [
      {
        sourceId: "foreign",
        accountId: "card",
        postedAt: "2028-01-10T12:00:00Z",
        amount: { currency: "EUR", minor: "1" },
        status: "posted",
        classification: "purchase",
      },
    ],
    attributions: [],
    householdTimeZone: "UTC",
    strategyOccurrenceScopes: [{ allocationId: "debt-a", scope: "global" }],
  });
  assert.equal(result.status, "mixed-currencies");
  assert.equal(result.actualIncome, null);
});

test("ignores out-of-period foreign activity", () => {
  const first = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "debt-a",
    "2028-01-10",
  );
  const result = aggregateHouseholdPaychecks({
    reviews: [first],
    sources: [
      {
        sourceId: "old-foreign",
        accountId: "card",
        postedAt: "2027-12-01T12:00:00Z",
        amount: { currency: "EUR", minor: "1" },
        status: "posted",
        classification: "purchase",
      },
    ],
    attributions: [],
    householdTimeZone: "UTC",
    strategyOccurrenceScopes: [{ allocationId: "debt-a", scope: "global" }],
  });
  assert.equal(result.status, "single-period");
  assert.deepEqual(result.spending, money("0"));
});

test("rejects invalid attribution sign and over-attribution", () => {
  const first = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "debt-a",
    "2028-01-10",
  );
  const base = {
    reviews: [first],
    sources: [
      {
        sourceId: "purchase",
        accountId: "card",
        postedAt: "2028-01-10T12:00:00Z",
        amount: money("-100"),
        status: "posted" as const,
        classification: "purchase" as const,
      },
    ],
    householdTimeZone: "UTC",
    strategyOccurrenceScopes: [{ allocationId: "debt-a", scope: "global" as const }],
  };
  assert.throws(() =>
    aggregateHouseholdPaychecks({
      ...base,
      attributions: [
        {
          sourceId: "purchase",
          splits: [{ obligationId: "card-1", dueOn: "2028-01-10", amount: money("100") }],
        },
      ],
    }),
  );
  assert.throws(() =>
    aggregateHouseholdPaychecks({
      ...base,
      attributions: [
        {
          sourceId: "purchase",
          splits: [{ obligationId: "card-1", dueOn: "2028-01-10", amount: money("-101") }],
        },
      ],
    }),
  );
});

test("rejects conflicting duplicate source identities", () => {
  const first = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "debt-a",
    "2028-01-10",
  );
  const source = {
    sourceId: "purchase",
    accountId: "card",
    postedAt: "2028-01-10T12:00:00Z",
    amount: money("-100"),
    status: "posted" as const,
    classification: "purchase" as const,
  };
  assert.throws(() =>
    aggregateHouseholdPaychecks({
      reviews: [first],
      sources: [source, { ...source, amount: money("-101") }],
      attributions: [],
      householdTimeZone: "UTC",
      strategyOccurrenceScopes: [{ allocationId: "debt-a", scope: "global" }],
    }),
  );
});

test("does not turn payroll-withheld obligations into cash reservations", () => {
  const base = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "debt-a",
    "2028-01-10",
  );
  const proposal = {
    ...base.proposal,
    strategyRevision: 1,
    allocations: base.proposal.allocations.map((item) =>
      item.id === "flexible-remainder" ? { ...item, amount: money("70000") } : item,
    ),
    strategyAllocations: base.proposal.strategyAllocations?.map((item) => ({
      ...item,
      target: { kind: "obligation" as const, id: "payroll-obligation" },
      funding: "payroll-withheld" as const,
      amount: money("5000"),
    })),
  };
  const result = aggregateHouseholdPaychecks({
    reviews: [{ review: base.review, proposal }],
    sources: [],
    attributions: [],
    householdTimeZone: "UTC",
    strategyOccurrenceScopes: [{ allocationId: "debt-a", scope: "global" }],
  });
  assert.deepEqual(result.reserved, money("20000"));
});

test("bounds attributions across multiple records for one source", () => {
  const base = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "debt-a",
    "2028-01-10",
  );
  const review = {
    ...base.review,
    reservations: [
      ...base.review.reservations,
      { obligationId: "card-2", dueOn: "2028-01-10", amount: money("0"), essential: false },
    ],
  };
  const source = {
    sourceId: "purchase",
    accountId: "card",
    postedAt: "2028-01-10T12:00:00Z",
    amount: money("-100"),
    status: "posted" as const,
    classification: "purchase" as const,
  };
  assert.throws(() =>
    aggregateHouseholdPaychecks({
      reviews: [{ review, proposal: base.proposal }],
      sources: [source],
      householdTimeZone: "UTC",
      strategyOccurrenceScopes: [{ allocationId: "debt-a", scope: "global" }],
      attributions: [
        {
          sourceId: "purchase",
          splits: [{ obligationId: "card-1", dueOn: "2028-01-10", amount: money("-50") }],
        },
        {
          sourceId: "purchase",
          splits: [{ obligationId: "card-2", dueOn: "2028-01-10", amount: money("-60") }],
        },
      ],
    }),
  );
});

test("rejects invalid purchase signs", () => {
  const base = entry(
    "review-a",
    "deposit-a",
    "salary",
    "2028-01-01",
    "2028-01-15",
    "100000",
    "10000",
    "20000",
    "65000",
    "debt-a",
    "2028-01-10",
  );
  const source = {
    sourceId: "purchase",
    accountId: "card",
    postedAt: "2028-01-10T12:00:00Z",
    amount: money("100"),
    status: "posted" as const,
    classification: "purchase" as const,
  };
  assert.throws(() =>
    aggregateHouseholdPaychecks({
      reviews: [{ review: base.review, proposal: base.proposal }],
      sources: [source],
      attributions: [],
      householdTimeZone: "UTC",
      strategyOccurrenceScopes: [{ allocationId: "debt-a", scope: "global" }],
    }),
  );
});
