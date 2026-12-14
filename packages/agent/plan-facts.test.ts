import assert from "node:assert/strict";
import test from "node:test";
import type { AuthorizedHouseholdPlan } from "../server/setup-service.ts";
import type { CurrentPaycheckAllocation, HouseholdPlanSnapshot } from "../storage/index.ts";
import type { PayPeriodActivitySnapshot } from "../domain/src/pay-period-activity.ts";
import { answerPlanFact } from "./plan-facts.ts";
import { answerHouseholdFact } from "./household-facts.ts";

const known = <T>(value: T) => ({ status: "known" as const, value });
const money = (minor: string) => ({ currency: "USD", minor });

function plan(overrides: Partial<HouseholdPlanSnapshot> = {}): HouseholdPlanSnapshot {
  const sourceDraft = {
    baseCurrency: known("USD"),
    householdTimeZone: known("America/Detroit"),
    asOfOn: known("2026-09-29"),
    availableFunds: known(money("100000")),
    incomeSources: known([
      {
        id: "salary",
        label: "Salary",
        schedule: { kind: "weekly" as const, anchorOn: "2026-09-25" },
        pay: { mode: "net" as const, takeHome: known(money("123456")) },
      },
    ]),
    obligations: known([
      {
        id: "rent",
        label: "Rent",
        amount: known(money("45000")),
        schedule: {
          kind: "monthly" as const,
          day: { policy: "exact-day" as const, day: 30 },
        },
        nextDueOn: "2026-09-30",
        essential: true,
      },
    ]),
    emptyObligationsAcknowledged: false,
  };
  return {
    householdId: "household-a",
    setupRevision: 7,
    sourceDraft,
    payPeriodPreview: {
      status: "ready",
      missing: [],
      nextExpectedPaydayOn: "2026-10-02",
      period: { startsOn: "2026-09-29", endsOn: "2026-10-01" },
      reservations: [
        {
          obligationId: "rent",
          dueOn: "2026-09-30",
          amount: money("45000"),
          essential: true,
        },
      ],
      reserved: money("45000"),
      safeToSpend: money("55000"),
    },
    completedAt: "2026-09-29T15:00:00.000Z",
    completedBy: { issuer: "test", subject: "owner" },
    ...overrides,
  };
}

function authorized(
  planValue: HouseholdPlanSnapshot | null,
  currentAllocation: CurrentPaycheckAllocation | null = null,
): AuthorizedHouseholdPlan {
  return { householdId: "household-a", role: "owner", plan: planValue, currentAllocation };
}

const allocation = {
  review: {
    id: "review-1",
    revision: 2,
    status: "completed",
    deposit: {
      eventId: "event-1",
      kind: "paycheck",
      confirmedOn: "2026-09-29",
      sourceIncomeId: "salary",
      amount: money("123456"),
    },
    expectedIncome: money("123456"),
    actualIncome: money("123456"),
    incomeVariance: money("0"),
    period: { startsOn: "2026-09-29", endsOn: "2026-10-01" },
    reservations: [
      { obligationId: "rent", dueOn: "2026-09-30", amount: money("45000"), essential: true },
    ],
    allocation: {
      reserved: money("45000"),
      savings: money("10000"),
      flexibleRemainder: money("68456"),
    },
    missing: [],
  },
  proposal: {
    id: "proposal-1",
    version: 1,
    status: "proposed",
    sourceReviewId: "review-1",
    sourceDepositEventId: "event-1",
    period: { startsOn: "2026-09-29", endsOn: "2026-10-01" },
    allocations: [],
  },
  savedAt: "2026-09-29T16:00:00.000Z",
  savedBy: { issuer: "test", subject: "owner" },
} as CurrentPaycheckAllocation;

const activity: PayPeriodActivitySnapshot = {
  reviewId: "review-1",
  sourceIds: ["purchase-1", "refund-1"],
  spending: money("12500"),
  refunds: money("2500"),
  netSpending: money("10000"),
  availableSpending: money("58456"),
  remainingReserved: money("32500"),
  reservations: [
    {
      obligationId: "rent",
      dueOn: "2026-09-30",
      reserved: money("45000"),
      paid: money("12500"),
      remaining: money("32500"),
    },
  ],
};

test("summarizes exact saved amounts and cites the immutable snapshot", () => {
  const result = answerPlanFact(authorized(plan()), "summary");
  assert.equal(result.source.kind, "saved-plan");
  assert.equal(result.source.asOf, "2026-09-29");
  assert.equal(result.source.setupRevision, 7);
  assert.match(result.text, /USD 550\.00/);
  assert.match(result.text, /USD 450\.00/);
  assert.match(result.text, /2026-10-02/);
  assert.match(result.text, /not counted until confirmed/);
  assert.match(result.text, /later purchases are not included/);
});

test("lists due dates and bounds commitments at five with a remainder", () => {
  const snapshot = plan({
    payPeriodPreview: {
      ...plan().payPeriodPreview,
      reservations: Array.from({ length: 6 }, (_, index) => ({
        obligationId: "rent",
        dueOn: `2026-09-${String(25 + index).padStart(2, "0")}`,
        amount: money(String(1000 + index)),
        essential: true,
      })),
    },
  });
  const result = answerPlanFact(authorized(snapshot), "commitments");
  assert.equal((result.text.match(/due 2026-/g) ?? []).length, 5);
  assert.match(result.text, /1 more commitment/);
  assert.match(result.text, /Rent/);
  assert.match(result.text, /USD 10\.00/);
});

test("does not make an incomplete plan sound like zero", () => {
  const snapshot = plan({
    payPeriodPreview: {
      ...plan().payPeriodPreview,
      status: "incomplete",
      reservations: [],
      reserved: null,
      safeToSpend: null,
    },
  });
  const result = answerPlanFact(authorized(snapshot), "commitments");
  assert.match(result.text, /incomplete/);
  assert.match(result.text, /unknown amounts as zero/);
  assert.doesNotMatch(result.text, /No commitments are reserved/);
});

test("explains that no saved plan exists without inventing facts", () => {
  const result = answerPlanFact(authorized(null), "payday");
  assert.deepEqual(result.source, {
    kind: "saved-plan",
    asOf: null,
    setupRevision: null,
  });
  assert.match(result.text, /no saved plan/i);
  assert.match(result.text, /won't invent/);
});

test("is nonmutating", () => {
  const snapshot = plan();
  const before = JSON.stringify(snapshot);
  answerPlanFact(authorized(snapshot), "payday");
  assert.equal(JSON.stringify(snapshot), before);
});

test("retains estimated status in both summary and commitments", () => {
  const snapshot = plan();
  const record = authorized({
    ...snapshot,
    payPeriodPreview: { ...snapshot.payPeriodPreview, status: "estimated" },
  });
  for (const intent of ["summary", "commitments"] as const)
    assert.match(answerPlanFact(record, intent).text, /estimated inputs/);
});

test("uses the current saved paycheck allocation for Patch facts", () => {
  const record = authorized(plan(), allocation);
  assert.match(answerPlanFact(record, "summary").text, /USD 684\.56/);
  assert.match(answerPlanFact(record, "summary").text, /USD 450\.00/);
  assert.match(answerPlanFact(record, "commitments").text, /due 2026-09-30/);
  assert.match(answerPlanFact(record, "payday").text, /confirmed on 2026-09-29/);
  assert.doesNotMatch(answerPlanFact(record, "summary").text, /Expected pay is not counted/);
});

test("uses live activity for available spending, remaining commitments, and posted activity", () => {
  const record = authorized(plan(), { ...allocation, activity });
  const summary = answerPlanFact(record, "summary").text;
  const commitments = answerPlanFact(record, "commitments").text;
  assert.match(summary, /USD 584\.56/);
  assert.match(summary, /USD 325\.00 remaining/);
  assert.match(summary, /USD 125\.00 in spending and USD 25\.00 in refunds/);
  assert.match(summary, /net spending of USD 100\.00/);
  assert.match(commitments, /USD 325\.00 due 2026-09-30/);
  assert.doesNotMatch(summary, /not a rolling/);
});

test("states when live activity is unavailable and keeps saved allocation language", () => {
  const record = authorized(plan(), {
    ...allocation,
    activity: null,
    activityUnavailable: "overlapping-periods",
    updatedAt: "2026-09-30T12:00:00.000Z",
  });
  const summary = answerPlanFact(record, "summary").text;
  const commitments = answerPlanFact(record, "commitments").text;
  assert.match(summary, /Live activity is unavailable because pay periods overlap/);
  assert.match(summary, /not a rolling available-spending figure/);
  assert.match(commitments, /not a rolling available-spending figure/);
  assert.match(commitments, /USD 450\.00 due 2026-09-30/);
});

test("narrates the selected strategy proposal rather than the historical review baseline", () => {
  const current: CurrentPaycheckAllocation = {
    ...allocation,
    activity: null,
    activityUnavailable: "overlapping-periods",
    proposal: {
      ...allocation.proposal,
      strategyRevision: 3,
      allocations: [
        { id: "obligations", kind: "reserved", amount: money("45000") },
        { id: "savings", kind: "savings", amount: money("10000") },
        { id: "flexible-remainder", kind: "spendable", amount: money("48456") },
      ],
      strategyAllocations: [
        {
          allocationId: "mortgage-extra",
          target: { kind: "mortgage-principal", id: "home" },
          on: "2026-09-29",
          funding: "available-cash",
          amount: money("20000"),
        },
      ],
    },
  };
  const before = JSON.stringify(current);
  const text = answerPlanFact(authorized(plan(), current), "summary").text;
  assert.match(text, /USD 484\.56/);
  assert.match(text, /USD 200\.00 for extra mortgage principal/);
  assert.match(
    answerPlanFact(authorized(plan(), current), "commitments").text,
    /USD 200\.00 for extra mortgage principal/,
  );
  assert.doesNotMatch(text, /USD 684\.56/);
  assert.match(text, /not a rolling available-spending figure/);
  assert.equal(JSON.stringify(current), before);
  assert.throws(
    () =>
      answerPlanFact(
        authorized(plan(), {
          ...current,
          proposal: { ...current.proposal, sourceReviewId: "another-review" },
        }),
        "summary",
      ),
    /does not belong/,
  );
  assert.throws(
    () =>
      answerPlanFact(
        authorized(plan(), {
          ...current,
          proposal: { ...current.proposal, allocations: [] },
        }),
        "summary",
      ),
    /invalid allocation baseline/,
  );
});

test("explains when review savings are included within a budget reserve", () => {
  const current: CurrentPaycheckAllocation = {
    ...allocation,
    proposal: {
      ...allocation.proposal,
      strategyRevision: 3,
      savingsTreatment: {
        kind: "included-in-reserve",
        targetId: "emergency",
        originalAmount: money("10000"),
        budgetAmount: money("20000"),
      },
      allocations: [
        { id: "obligations", kind: "reserved", amount: money("45000") },
        { id: "savings", kind: "savings", amount: money("0") },
        { id: "flexible-remainder", kind: "spendable", amount: money("58456") },
      ],
      strategyAllocations: [
        {
          allocationId: "reserve-emergency",
          target: { kind: "reserve", id: "emergency" },
          on: "2026-09-30",
          funding: "available-cash",
          amount: money("20000"),
        },
      ],
    },
  };
  const text = answerPlanFact(authorized(plan(), current), "summary").text;
  assert.match(text, /USD 0\.00 for additional savings/);
  assert.match(
    text,
    /used the selected budget reserve of USD 200\.00 instead of the review's USD 100\.00 savings target/,
  );
  assert.match(text, /USD 200\.00 for reserves/);
});

test("uses combined aggregate totals and occurrences for household facts", () => {
  const current = {
    ...allocation,
    updatedAt: "2026-10-01T12:00:00.000Z",
    aggregate: {
      status: "combined-period",
      actualIncome: money("300000"),
      savings: money("20000"),
      reserved: money("70000"),
      flexibleRemainder: money("100000"),
      strategyProtected: money("10000"),
      categorySpendable: money("30000"),
      spending: money("15000"),
      refunds: money("2500"),
      netSpending: money("12500"),
      availableSpending: money("130000"),
      remainingReserved: money("50000"),
      sourceIds: ["purchase-1"],
      reviewIds: ["review-1", "review-2"],
      depositEventIds: ["event-1", "event-2"],
      period: { startsOn: "2026-09-29", endsOn: "2026-10-03" },
      nextPaydayOn: "2026-10-04",
      reservationOccurrences: [
        { obligationId: "rent", dueOn: "2026-10-01", amount: money("70000") },
      ],
      strategyOccurrences: [
        {
          allocationId: "reserve-1",
          on: "2026-09-30",
          amount: money("10000"),
          targetKind: "reserve",
          targetId: "emergency",
          funding: "available-cash",
        },
      ],
      unresolved: [],
    },
  } as unknown as CurrentPaycheckAllocation;
  const record = authorized(plan(), current);
  const summary = answerPlanFact(record, "summary").text;
  assert.match(summary, /USD 1,000\.00/);
  assert.match(summary, /USD 1,300\.00/);
  assert.match(summary, /USD 200\.00/);
  assert.match(summary, /2 paycheck reviews/);
  assert.doesNotMatch(summary, /USD 684\.56/);
  assert.match(answerPlanFact(record, "commitments").text, /USD 700\.00 due 2026-10-01/);
  assert.match(answerPlanFact(record, "payday").text, /2026-10-04/);
  assert.match(answerPlanFact(record, "payday").text, /2 confirmed deposits/);
  assert.equal(answerPlanFact(record, "summary").source.asOf, "2026-10-01T12:00:00.000Z");
});

test("does not fall back to an anchor review when aggregate totals are unavailable", () => {
  const current = {
    ...allocation,
    aggregate: {
      status: "mixed-currencies",
      actualIncome: null,
      savings: null,
      reserved: null,
      flexibleRemainder: null,
      strategyProtected: null,
      categorySpendable: null,
      spending: null,
      refunds: null,
      netSpending: null,
      availableSpending: null,
      remainingReserved: null,
      sourceIds: [],
      reviewIds: ["review-1", "review-2"],
      depositEventIds: ["event-1", "event-2"],
      period: null,
      nextPaydayOn: null,
      reservationOccurrences: [],
      strategyOccurrences: [],
      unresolved: [],
    },
  } as unknown as CurrentPaycheckAllocation;
  const record = authorized(plan(), current);
  const summary = answerPlanFact(record, "summary").text;
  assert.match(summary, /Combined spending is unavailable because/);
  assert.doesNotMatch(summary, /USD 684\.56|USD 450\.00/);
  assert.match(answerPlanFact(record, "commitments").text, /different currencies/);
  assert.doesNotMatch(answerPlanFact(record, "commitments").text, /due 2026-09-30/);
  assert.match(answerPlanFact(record, "payday").text, /different currencies/);
});

test("Patch summary distinguishes an unapplied budget from reviewed paycheck amounts", () => {
  const strategy = { householdId: "household-a", revision: 4, currency: "USD", allocations: [] };
  const current: CurrentPaycheckAllocation = {
    ...allocation,
    proposal: {
      ...allocation.proposal,
      strategyRevision: 3,
      allocations: [
        { id: "obligations", kind: "reserved", amount: money("45000") },
        { id: "savings", kind: "savings", amount: money("10000") },
        { id: "flexible-remainder", kind: "spendable", amount: money("68456") },
      ],
    },
  };
  const record = authorized(plan(), current);
  const result = answerHouseholdFact(record, "summary", strategy);
  assert.match(result.text, /^Your saved budget has changed/);
  assert.ok(result.text.endsWith(answerPlanFact(record, "summary").text));
  assert.deepEqual(result.source, answerPlanFact(record, "summary").source);
  const applied = {
    ...record,
    currentAllocation: { ...current, proposal: { ...current.proposal, strategyRevision: 4 } },
  };
  assert.doesNotMatch(
    answerHouseholdFact(applied, "summary", strategy).text,
    /saved budget has changed/,
  );
  assert.doesNotMatch(
    answerHouseholdFact(authorized(plan()), "summary", strategy).text,
    /saved budget has changed/,
  );
  assert.throws(
    () => answerHouseholdFact(record, "summary", { ...strategy, householdId: "foreign" }),
    /scope/,
  );
});
