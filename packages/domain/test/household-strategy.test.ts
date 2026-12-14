import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveStrategyPeriod,
  validateHouseholdStrategy,
  type HouseholdStrategy,
  type StrategyAllocation,
} from "../src/household-strategy.ts";
const money = (minor: string) => ({ currency: "USD", minor });
const rule = (overrides: Partial<StrategyAllocation> = {}): StrategyAllocation => ({
  id: "extra",
  label: "Extra principal",
  target: { kind: "mortgage-principal", id: "loan" },
  funding: "available-cash",
  amount: { kind: "fixed", amount: money("12000") },
  schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
  startsOn: "2026-01-01",
  endsOn: null,
  ...overrides,
});
const strategy = (allocations = [rule()]): HouseholdStrategy => ({
  householdId: "synthetic",
  revision: 1,
  currency: "USD",
  allocations,
});
const period = { startsOn: "2026-10-01", endsOn: "2026-10-31" };
test("committed principal follows its payment date, not arbitrary paycheck division", () => {
  assert.equal(
    resolveStrategyPeriod(strategy(), { startsOn: "2026-10-01", endsOn: "2026-10-14" }, [])
      .cashCommitments?.minor,
    "0",
  );
  assert.equal(
    resolveStrategyPeriod(strategy(), { startsOn: "2026-10-15", endsOn: "2026-10-28" }, [])
      .cashCommitments?.minor,
    "12000",
  );
  assert.equal(
    resolveStrategyPeriod(strategy(), period, []).entries[0]?.target.kind,
    "mortgage-principal",
  );
});
test("payroll withholding is visible but excluded from take-home cash commitments", () => {
  const retirement = rule({
    id: "retirement",
    target: { kind: "investment", id: "retirement-account" },
    funding: "payroll-withheld",
    amount: { kind: "percentage", basis: "gross-pay", incomeSourceId: "salary", basisPoints: 500 },
  });
  const result = resolveStrategyPeriod(strategy([rule(), retirement]), period, [
    { incomeSourceId: "salary", on: "2026-10-15", basis: "gross-pay", amount: money("100010") },
  ]);
  assert.equal(result.cashCommitments?.minor, "12000");
  assert.equal(result.payrollWithheld?.minor, "5001");
});
test("missing cash percentage basis withholds total; explicit zero remains known", () => {
  const percent = rule({
    amount: {
      kind: "percentage",
      basis: "confirmed-net-pay",
      incomeSourceId: "salary",
      basisPoints: 500,
    },
  });
  assert.equal(resolveStrategyPeriod(strategy([percent]), period, []).cashCommitments, null);
  assert.equal(
    resolveStrategyPeriod(strategy([percent]), period, [
      {
        incomeSourceId: "salary",
        on: "2026-10-15",
        basis: "confirmed-net-pay",
        amount: money("0"),
      },
    ]).cashCommitments?.minor,
    "0",
  );
});
test("per-paycheck allocation follows confirmed dates for its configured income source", () => {
  const perPaycheck = rule({
    id: "paycheck-reserve",
    target: { kind: "reserve", id: "emergency" },
    schedule: { kind: "per-paycheck", incomeSourceId: "salary" },
    amount: { kind: "fixed", amount: money("2500") },
  });
  const result = resolveStrategyPeriod(strategy([perPaycheck]), period, [
    {
      incomeSourceId: "salary",
      on: "2026-10-01",
      basis: "confirmed-net-pay",
      amount: money("10000"),
    },
    {
      incomeSourceId: "salary",
      on: "2026-10-15",
      basis: "confirmed-net-pay",
      amount: money("10000"),
    },
    {
      incomeSourceId: "other",
      on: "2026-10-08",
      basis: "confirmed-net-pay",
      amount: money("10000"),
    },
  ]);
  assert.deepEqual(
    result.entries.map((entry) => entry.on),
    ["2026-10-01", "2026-10-15"],
  );
  assert.equal(result.cashCommitments?.minor, "5000");
});
test("per-paycheck includes confirmed paydays on both period boundaries and ignores other sources", () => {
  const perPaycheck = rule({
    id: "semimonthly-reserve",
    target: { kind: "reserve", id: "emergency" },
    schedule: { kind: "per-paycheck", incomeSourceId: "salary" },
    amount: { kind: "fixed", amount: money("1000") },
  });
  const result = resolveStrategyPeriod(
    strategy([perPaycheck]),
    { startsOn: "2026-10-15", endsOn: "2026-10-31" },
    [
      {
        incomeSourceId: "salary",
        on: "2026-10-14",
        basis: "confirmed-net-pay",
        amount: money("10000"),
      },
      {
        incomeSourceId: "salary",
        on: "2026-10-15",
        basis: "confirmed-net-pay",
        amount: money("10000"),
      },
      {
        incomeSourceId: "salary",
        on: "2026-10-31",
        basis: "confirmed-net-pay",
        amount: money("10000"),
      },
    ],
  );
  assert.deepEqual(
    result.entries.map((entry) => entry.on),
    ["2026-10-15", "2026-10-31"],
  );
  assert.equal(result.cashCommitments?.minor, "2000");
});
test("per-paycheck rejects an income source outside the household", () => {
  assert.throws(() =>
    validateHouseholdStrategy(
      strategy([rule({ schedule: { kind: "per-paycheck", incomeSourceId: "missing-income" } })]),
      { targetExists: () => true, incomeSourceExists: (id) => id !== "missing-income" },
    ),
  );
});
test("per-paycheck uses configured cadence without fabricating a confirmed deposit", () => {
  const perPaycheck = rule({
    id: "cadence-reserve",
    target: { kind: "reserve", id: "emergency" },
    schedule: { kind: "per-paycheck", incomeSourceId: "salary" },
    amount: { kind: "fixed", amount: money("1000") },
  });
  const result = resolveStrategyPeriod(
    strategy([perPaycheck]),
    period,
    [],
    [
      {
        incomeSourceId: "salary",
        schedule: {
          kind: "semimonthly",
          firstDay: { policy: "exact-day", day: 1 },
          secondDay: { policy: "exact-day", day: 15 },
        },
      },
    ],
  );
  assert.deepEqual(
    result.entries.map((entry) => entry.on),
    ["2026-10-01", "2026-10-15"],
  );
  assert.equal(result.cashCommitments?.minor, "2000");
});
test("per-paycheck is unresolved when its configured cadence is unavailable", () => {
  const perPaycheck = rule({ schedule: { kind: "per-paycheck", incomeSourceId: "salary" } });
  const result = resolveStrategyPeriod(strategy([perPaycheck]), period, [], []);
  assert.equal(result.unresolvedSchedule, true);
  const unavailable = resolveStrategyPeriod(
    strategy([perPaycheck]),
    period,
    [],
    [
      {
        incomeSourceId: "other",
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
      },
    ],
  );
  assert.equal(unavailable.unresolvedSchedule, true);
  assert.equal(unavailable.cashCommitments, null);
});
test("duplicate destinations and cross-household references are rejected", () => {
  assert.throws(() => validateHouseholdStrategy(strategy([rule(), rule({ id: "duplicate" })])));
  assert.throws(() =>
    validateHouseholdStrategy(strategy(), {
      targetExists: () => false,
      incomeSourceExists: () => true,
    }),
  );
  assert.throws(() =>
    resolveStrategyPeriod(strategy(), period, [
      { incomeSourceId: "salary", on: "2026-10-15", basis: "gross-pay", amount: money("100") },
      { incomeSourceId: "salary", on: "2026-10-15", basis: "gross-pay", amount: money("100") },
    ]),
  );
});
test("effective range limits recurrence and rejects negative allocations", () => {
  assert.equal(
    resolveStrategyPeriod(strategy([rule({ endsOn: "2026-09-30" })]), period, []).entries.length,
    0,
  );
  assert.throws(() =>
    validateHouseholdStrategy(strategy([rule({ amount: { kind: "fixed", amount: money("-1") } })])),
  );
});
