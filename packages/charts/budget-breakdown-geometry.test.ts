import { strict as assert } from "node:assert";
import test from "node:test";
import type { HouseholdStrategy, StrategyAllocation } from "../domain/src/household-strategy.ts";
import {
  projectBudgetBreakdown,
  projectBudgetCommitments,
  type BudgetPeriodContext,
} from "./budget-breakdown-geometry.ts";

const context: BudgetPeriodContext = {
  period: { startsOn: "2026-10-01", endsOn: "2026-10-14" },
  confirmedBases: [],
  incomeSchedules: [],
};

function rule(
  id: string,
  minor: string,
  patch: Partial<StrategyAllocation> = {},
): StrategyAllocation {
  return {
    id,
    label: id,
    target: { kind: "reserve", id },
    funding: "available-cash",
    amount: { kind: "fixed", amount: { currency: "USD", minor } },
    schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
    startsOn: "2026-10-01",
    endsOn: null,
    ...patch,
  };
}

function strategy(allocations: readonly StrategyAllocation[]): HouseholdStrategy {
  return { householdId: "synthetic", revision: 3, currency: "USD", allocations };
}

test("before the first budget, only known in-period bills are graphed once", () => {
  const reservation = {
    obligationId: "bill",
    essential: true,
    dueOn: "2026-10-05",
    amount: { currency: "USD", minor: "65001" },
  };
  const projection = projectBudgetCommitments("USD", {
    ...context,
    reservationInput: {
      availableFunds: { currency: "USD", minor: "90000" },
      alreadyReserved: [reservation, reservation, { ...reservation, dueOn: "2026-11-05" }],
    },
  });
  assert.equal(projection.strategyRevision, null);
  assert.equal(projection.cashTotal, "65001");
  assert.equal(projection.payrollTotal, "0");
  assert.equal(projection.cashGroups.find((group) => group.kind === "investment")?.minor, "0");
  assert.deepEqual(projection.segments, [{ kind: "obligation", minor: "65001", start: 0, end: 1 }]);
  assert.equal(projectBudgetCommitments("USD", context).ringState, "empty");
  assert.throws(
    () =>
      projectBudgetCommitments("USD", {
        ...context,
        reservationInput: {
          availableFunds: { currency: "USD", minor: "90000" },
          alreadyReserved: [
            reservation,
            { ...reservation, amount: { currency: "EUR", minor: "65001" } },
          ],
        },
      }),
    /household currency/,
  );
});

test("huge amounts remain exact while contiguous ring boundaries remain finite", () => {
  const huge = "900719925474099312345678901234567890";
  const projection = projectBudgetBreakdown(
    strategy([
      rule("reserve", huge),
      rule("invest", huge, { target: { kind: "investment", id: "invest" } }),
    ]),
    context,
  );
  assert.equal(projection.cashTotal, String(BigInt(huge) * 2n));
  assert.equal(projection.strategyRevision, 3);
  assert.equal(projection.cashGroups.length, 6);
  assert.deepEqual(
    projection.segments.map(({ start, end }) => [start, end]),
    [
      [0, 0.5],
      [0.5, 1],
    ],
  );
  assert.ok(projection.segments.every(({ start, end }) => Number.isFinite(start + end)));
});

test("amounts are resolved per occurrence with half-up rounding rather than averaged cadence", () => {
  const projection = projectBudgetBreakdown(
    {
      ...strategy([
        rule("weekly", "101", { schedule: { kind: "weekly", anchorOn: "2026-10-01" } }),
        rule("percent", "0", {
          target: { kind: "investment", id: "percent" },
          schedule: { kind: "per-paycheck", incomeSourceId: "pay" },
          amount: {
            kind: "percentage",
            basis: "confirmed-net-pay",
            incomeSourceId: "pay",
            basisPoints: 5000,
          },
        }),
        rule("food-rule", "50", {
          label: "Food target",
          target: { kind: "budget-category", id: "food" },
        }),
      ]),
      categories: [{ id: "food", label: "Food" }],
    },
    {
      ...context,
      incomeSchedules: [
        { incomeSourceId: "pay", schedule: { kind: "weekly", anchorOn: "2026-10-01" } },
      ],
      confirmedBases: ["2026-10-01", "2026-10-08"].map((on) => ({
        incomeSourceId: "pay",
        on,
        basis: "confirmed-net-pay" as const,
        amount: { currency: "USD", minor: "1" },
      })),
    },
  );
  assert.equal(projection.cashTotal, "254");
  assert.equal(projection.cashGroups.find(({ kind }) => kind === "investment")?.minor, "2");
  assert.deepEqual(
    projection.allocations.find(({ allocationId }) => allocationId === "weekly"),
    {
      allocationId: "weekly",
      label: "weekly",
      kind: "reserve",
      targetId: "weekly",
      funding: "available-cash",
      minor: "202",
      unresolvedCount: 0,
    },
  );
  assert.equal(
    projection.allocations.find(({ allocationId }) => allocationId === "food-rule")?.label,
    "Food",
  );
  assert.equal(projection.ringState, "ready");
});

test("effective date clipping includes boundaries and excludes inactive rules", () => {
  const projection = projectBudgetBreakdown(
    strategy([
      rule("clipped", "10", {
        schedule: { kind: "weekly", anchorOn: "2026-10-01" },
        startsOn: "2026-10-08",
        endsOn: "2026-10-08",
      }),
      rule("future", "500", { startsOn: "2026-11-01" }),
      rule("expired", "500", { startsOn: "2026-09-01", endsOn: "2026-09-30" }),
    ]),
    context,
  );
  assert.equal(projection.cashTotal, "10");
  assert.deepEqual(projection.cashGroups.find(({ kind }) => kind === "reserve")?.ruleIds, [
    "clipped",
  ]);
});

test("unknown percentages preserve known subtotals and use an explicitly incomplete ring", () => {
  const projection = projectBudgetBreakdown(
    strategy([
      rule("known", "200"),
      rule("unknown", "0", {
        target: { kind: "investment", id: "unknown" },
        amount: {
          kind: "percentage",
          basis: "gross-pay",
          incomeSourceId: "pay",
          basisPoints: 1000,
        },
      }),
    ]),
    context,
  );
  assert.equal(projection.cashTotal, "200");
  assert.equal(projection.cashUnresolvedCount, 1);
  assert.equal(projection.cashGroups.find(({ kind }) => kind === "investment")?.unresolvedCount, 1);
  assert.equal(projection.ringState, "incomplete");
  assert.deepEqual(projection.segments, [{ kind: "reserve", minor: "200", start: 0, end: 1 }]);
  const noKnown = projectBudgetBreakdown(
    strategy([
      rule("unknown", "0", {
        amount: {
          kind: "percentage",
          basis: "gross-pay",
          incomeSourceId: "pay",
          basisPoints: 1000,
        },
      }),
    ]),
    context,
  );
  assert.equal(noKnown.ringState, "incomplete");
  assert.deepEqual(noKnown.segments, []);
});

test("missing per-paycheck schedules retain omitted rules as unresolved without invented occurrences", () => {
  const input = strategy([
    rule("missing", "300", { schedule: { kind: "per-paycheck", incomeSourceId: "pay" } }),
  ]);
  for (const incomeSchedules of [
    [],
    [{ incomeSourceId: "other", schedule: { kind: "weekly", anchorOn: "2026-10-01" } }],
  ] satisfies readonly BudgetPeriodContext["incomeSchedules"][]) {
    const projection = projectBudgetBreakdown(input, { ...context, incomeSchedules });
    assert.equal(projection.unresolvedSchedule, true);
    assert.equal(projection.cashTotal, "0");
    assert.equal(projection.cashUnresolvedCount, 1);
    assert.deepEqual(projection.cashGroups.find(({ kind }) => kind === "reserve")?.ruleIds, [
      "missing",
    ]);
    assert.deepEqual(
      projection.allocations.find(({ allocationId }) => allocationId === "missing"),
      {
        allocationId: "missing",
        label: "missing",
        kind: "reserve",
        targetId: "missing",
        funding: "available-cash",
        minor: "0",
        unresolvedCount: 1,
      },
    );
    assert.deepEqual(projection.segments, []);
  }
});

test("payroll withholding stays outside the cash denominator even when unresolved", () => {
  const projection = projectBudgetBreakdown(
    strategy([
      rule("cash", "150"),
      rule("withheld", "50", {
        funding: "payroll-withheld",
        target: { kind: "investment", id: "withheld" },
      }),
      rule("unknown", "0", {
        funding: "payroll-withheld",
        amount: { kind: "percentage", basis: "gross-pay", incomeSourceId: "pay", basisPoints: 500 },
      }),
    ]),
    context,
  );
  assert.equal(projection.cashTotal, "150");
  assert.equal(projection.payrollTotal, "50");
  assert.equal(projection.payrollUnresolvedCount, 1);
  assert.equal(projection.cashUnresolvedCount, 0);
  assert.equal(projection.ringState, "ready");
  assert.deepEqual(projection.segments, [{ kind: "reserve", minor: "150", start: 0, end: 1 }]);
  assert.deepEqual(
    projection.allocations.find(({ allocationId }) => allocationId === "withheld"),
    {
      allocationId: "withheld",
      label: "withheld",
      kind: "investment",
      targetId: "withheld",
      funding: "payroll-withheld",
      minor: "50",
      unresolvedCount: 0,
    },
  );
  assert.equal(
    projection.allocations.find(({ allocationId }) => allocationId === "unknown")?.unresolvedCount,
    1,
  );
});

test("zero policies keep their legend and never create a ring mark or require a pay base", () => {
  const projection = projectBudgetBreakdown(
    strategy([
      rule("zero", "0"),
      rule("zero-rate", "0", {
        target: { kind: "investment", id: "zero-rate" },
        amount: { kind: "percentage", basis: "gross-pay", incomeSourceId: "pay", basisPoints: 0 },
      }),
    ]),
    context,
  );
  assert.equal(projection.cashTotal, "0");
  assert.equal(projection.cashUnresolvedCount, 0);
  assert.equal(projection.ringState, "empty");
  assert.equal(projection.cashGroups.length, 6);
  assert.deepEqual(projection.cashGroups.find(({ kind }) => kind === "reserve")?.ruleIds, ["zero"]);
  assert.deepEqual(projection.segments, []);
});

test("period commitments merge known bills with policy once and include unbudgeted bills", () => {
  const projection = projectBudgetBreakdown(
    strategy([
      rule("mortgage-rule", "100", { target: { kind: "obligation", id: "mortgage" } }),
      rule("phone-rule", "80", { target: { kind: "obligation", id: "phone" } }),
      rule("reserve", "30"),
      rule("withheld", "40", {
        funding: "payroll-withheld",
        target: { kind: "investment", id: "withheld" },
      }),
    ]),
    {
      ...context,
      reservationInput: {
        availableFunds: { currency: "USD", minor: "1000" },
        alreadyReserved: [
          {
            obligationId: "mortgage",
            dueOn: "2026-10-01",
            amount: { currency: "USD", minor: "150" },
            essential: true,
          },
          {
            obligationId: "phone",
            dueOn: "2026-10-01",
            amount: { currency: "USD", minor: "50" },
            essential: false,
          },
          {
            obligationId: "power",
            dueOn: "2026-10-14",
            amount: { currency: "USD", minor: "20" },
            essential: true,
          },
          {
            obligationId: "past",
            dueOn: "2026-09-30",
            amount: { currency: "USD", minor: "900" },
            essential: true,
          },
          {
            obligationId: "future",
            dueOn: "2026-10-15",
            amount: { currency: "USD", minor: "900" },
            essential: true,
          },
        ],
      },
    },
  );
  assert.equal(projection.cashGroups.find(({ kind }) => kind === "obligation")?.minor, "250");
  assert.equal(projection.cashGroups.find(({ kind }) => kind === "reserve")?.minor, "30");
  assert.equal(projection.cashTotal, "280");
  assert.equal(projection.payrollTotal, "40");
  assert.equal(projection.cashUnresolvedCount, 0);
  assert.equal(projection.segments.at(-1)?.end, 1);
});

test("a known bill cannot erase uncertainty in its unresolved policy percentage", () => {
  const projection = projectBudgetBreakdown(
    strategy([
      rule("bill-rule", "0", {
        target: { kind: "obligation", id: "bill" },
        amount: {
          kind: "percentage",
          basis: "gross-pay",
          incomeSourceId: "pay",
          basisPoints: 1000,
        },
      }),
    ]),
    {
      ...context,
      reservationInput: {
        availableFunds: { currency: "USD", minor: "1000" },
        alreadyReserved: [
          {
            obligationId: "bill",
            dueOn: "2026-10-01",
            amount: { currency: "USD", minor: "150" },
            essential: true,
          },
        ],
      },
    },
  );
  assert.equal(projection.cashTotal, "150");
  assert.equal(projection.cashUnresolvedCount, 1);
  assert.equal(projection.ringState, "incomplete");
  assert.deepEqual(projection.segments, [{ kind: "obligation", minor: "150", start: 0, end: 1 }]);
});
