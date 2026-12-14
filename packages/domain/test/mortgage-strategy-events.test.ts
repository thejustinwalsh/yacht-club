import assert from "node:assert/strict";
import test from "node:test";
import { resolveMortgageStrategyEvents } from "../src/mortgage-strategy-events.ts";
import type { HouseholdStrategy } from "../src/household-strategy.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const strategy = (allocations: HouseholdStrategy["allocations"]): HouseholdStrategy => ({
  householdId: "home",
  revision: 4,
  currency: "USD",
  allocations,
});

test("resolves mortgage rules without unrelated unresolved schedules", () => {
  const result = resolveMortgageStrategyEvents({
    strategy: strategy([
      {
        id: "mortgage-extra",
        label: "Mortgage extra",
        target: { kind: "mortgage-principal", id: "mortgage-account" },
        funding: "available-cash",
        amount: { kind: "fixed", amount: usd("10000") },
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
        startsOn: "2028-03-01",
        endsOn: null,
      },
      {
        id: "unrelated",
        label: "Unrelated paycheck",
        target: { kind: "reserve", id: "reserve" },
        funding: "available-cash",
        amount: { kind: "fixed", amount: usd("1000") },
        schedule: { kind: "per-paycheck", incomeSourceId: "missing" },
        startsOn: "2028-03-01",
        endsOn: null,
      },
    ]),
    mortgageId: "mortgage-account",
    startsOn: "2028-03-01",
    endsOn: "2028-05-31",
    incomeSchedules: [],
    currency: "USD",
  });
  assert.equal(result.status, "resolved");
  assert.deepEqual(
    result.events.map((event) => event.on),
    ["2028-03-15", "2028-04-15", "2028-05-15"],
  );
});

test("missing matched per-paycheck schedule is explicit", () => {
  const result = resolveMortgageStrategyEvents({
    strategy: strategy([
      {
        id: "mortgage-extra",
        label: "Mortgage extra",
        target: { kind: "mortgage-principal", id: "mortgage-account" },
        funding: "available-cash",
        amount: { kind: "fixed", amount: usd("10000") },
        schedule: { kind: "per-paycheck", incomeSourceId: "salary" },
        startsOn: "2028-03-01",
        endsOn: null,
      },
    ]),
    mortgageId: "mortgage-account",
    startsOn: "2028-03-01",
    endsOn: "2028-05-31",
    incomeSchedules: [],
    currency: "USD",
  });
  assert.deepEqual(result, {
    status: "unavailable",
    events: [],
    reasons: ["missing-income-schedule"],
  });
});

test("per-paycheck rules preserve three-payday months and end-date bounds", () => {
  const rule = {
    id: "regular",
    label: "Extra",
    target: { kind: "mortgage-principal", id: "loan" },
    funding: "available-cash",
    amount: { kind: "fixed", amount: usd("12500") },
    schedule: { kind: "per-paycheck", incomeSourceId: "pay" },
    startsOn: "2026-10-01",
    endsOn: "2026-10-31",
  } satisfies HouseholdStrategy["allocations"][number];
  const result = resolveMortgageStrategyEvents({
    strategy: strategy([rule]),
    mortgageId: "loan",
    startsOn: "2026-10-01",
    endsOn: "2026-12-31",
    currency: "USD",
    incomeSchedules: [
      { incomeSourceId: "pay", schedule: { kind: "fortnightly", anchorOn: "2026-10-02" } },
    ],
  });
  assert.equal(result.status, "resolved");
  assert.deepEqual(
    result.events.map(({ allocationId, on, amount }) => [allocationId, on, amount.minor]),
    [
      ["regular", "2026-10-02", "12500"],
      ["regular", "2026-10-16", "12500"],
      ["regular", "2026-10-30", "12500"],
    ],
  );
});

test("unknown percentage bases and currency mismatch cannot become zero extra principal", () => {
  const rule = {
    id: "extra",
    label: "Extra",
    target: { kind: "mortgage-principal", id: "loan" },
    funding: "available-cash",
    amount: {
      kind: "percentage",
      basis: "confirmed-net-pay",
      incomeSourceId: "pay",
      basisPoints: 1000,
    },
    schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
    startsOn: "2026-10-01",
    endsOn: null,
  } satisfies HouseholdStrategy["allocations"][number];
  const input = {
    strategy: strategy([rule]),
    mortgageId: "loan",
    startsOn: "2026-10-01",
    endsOn: "2026-12-31",
    incomeSchedules: [],
    currency: "USD",
  };
  assert.deepEqual(resolveMortgageStrategyEvents(input), {
    status: "unavailable",
    events: [],
    reasons: ["missing-percentage-base"],
  });
  assert.deepEqual(
    resolveMortgageStrategyEvents({
      ...input,
      strategy: strategy([{ ...rule, amount: { kind: "fixed", amount: usd("1000") } }]),
      currency: "EUR",
    }),
    {
      status: "unavailable",
      events: [],
      reasons: ["currency-mismatch"],
    },
  );
});

test("percentage projection consumes only matching observed dates and leaves future bases unknown", () => {
  const rule = {
    id: "observed-extra",
    label: "Observed extra",
    target: { kind: "mortgage-principal", id: "loan" },
    funding: "available-cash",
    amount: {
      kind: "percentage",
      basis: "confirmed-net-pay",
      incomeSourceId: "salary",
      basisPoints: 1000,
    },
    schedule: { kind: "per-paycheck", incomeSourceId: "salary" },
    startsOn: "2026-10-01",
    endsOn: null,
  } satisfies HouseholdStrategy["allocations"][number];
  const result = resolveMortgageStrategyEvents({
    strategy: strategy([rule]),
    mortgageId: "loan",
    startsOn: "2026-10-01",
    endsOn: "2026-10-31",
    incomeSchedules: [
      { incomeSourceId: "salary", schedule: { kind: "fortnightly", anchorOn: "2026-10-02" } },
    ],
    confirmedBases: [
      {
        incomeSourceId: "salary",
        on: "2026-10-02",
        basis: "confirmed-net-pay",
        amount: usd("500000"),
      },
    ],
    currency: "USD",
  });
  assert.equal(result.status, "unavailable");
  assert.deepEqual(result.reasons, ["missing-percentage-base"]);
  assert.deepEqual(result.events, [
    { allocationId: "observed-extra", on: "2026-10-02", amount: usd("50000") },
  ]);
});

test("duplicate source/date/basis observations remain ambiguous", () => {
  const rule = {
    id: "observed-extra",
    label: "Observed extra",
    target: { kind: "mortgage-principal", id: "loan" },
    funding: "available-cash",
    amount: {
      kind: "percentage",
      basis: "confirmed-net-pay",
      incomeSourceId: "salary",
      basisPoints: 1000,
    },
    schedule: { kind: "per-paycheck", incomeSourceId: "salary" },
    startsOn: "2026-10-01",
    endsOn: "2026-10-31",
  } satisfies HouseholdStrategy["allocations"][number];
  const base = {
    incomeSourceId: "salary",
    on: "2026-10-02",
    basis: "confirmed-net-pay" as const,
    amount: usd("500000"),
  };
  assert.deepEqual(
    resolveMortgageStrategyEvents({
      strategy: strategy([rule]),
      mortgageId: "loan",
      startsOn: "2026-10-01",
      endsOn: "2026-10-31",
      incomeSchedules: [
        { incomeSourceId: "salary", schedule: { kind: "fortnightly", anchorOn: "2026-10-02" } },
      ],
      confirmedBases: [base, base],
      currency: "USD",
    }),
    { status: "unavailable", events: [], reasons: ["ambiguous-percentage-base"] },
  );
});
