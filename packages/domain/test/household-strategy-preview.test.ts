import assert from "node:assert/strict";
import test from "node:test";
import { composeHouseholdStrategyPreview } from "../src/household-strategy-preview.ts";
import type { HouseholdStrategy } from "../src/household-strategy.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const base = {
  incomeSourceId: "salary",
  on: "2026-10-01" as const,
  basis: "confirmed-net-pay" as const,
  amount: usd("10000"),
};
const rule = (extra: Record<string, unknown> = {}) => ({
  id: "reserve-rule",
  label: "Reserve",
  target: { kind: "reserve" as const, id: "reserve-1" },
  funding: "available-cash" as const,
  amount: { kind: "fixed" as const, amount: usd("1000") },
  schedule: { kind: "monthly" as const, day: { policy: "exact-day" as const, day: 1 } },
  startsOn: "2026-10-01" as const,
  endsOn: null,
  ...extra,
});
const strategy = (allocations: readonly any[]): HouseholdStrategy => ({
  householdId: "h1",
  revision: 7,
  currency: "USD",
  allocations,
});
const period = { startsOn: "2026-10-01" as const, endsOn: "2026-10-01" as const };

test("no strategy preserves existing reservations and cash arithmetic", () => {
  const result = composeHouseholdStrategyPreview({
    period,
    availableFunds: usd("10000"),
    alreadyReserved: [
      { obligationId: "housing", dueOn: "2026-10-01", amount: usd("2000"), essential: true },
    ],
    strategy: null,
    confirmedBases: [],
  });
  assert.deepEqual(result.reserved, usd("2000"));
  assert.deepEqual(result.remainingCash, usd("8000"));
  assert.equal(result.strategyRevision, null);
});
test("per-paycheck preview follows configured cadence without confirmed deposits", () => {
  const result = composeHouseholdStrategyPreview({
    period: { startsOn: "2026-10-01", endsOn: "2026-10-15" },
    availableFunds: usd("10000"),
    alreadyReserved: [],
    strategy: strategy([rule({ schedule: { kind: "per-paycheck", incomeSourceId: "salary" } })]),
    confirmedBases: [],
    incomeSchedules: [
      {
        incomeSourceId: "salary",
        schedule: {
          kind: "semimonthly",
          firstDay: { policy: "exact-day", day: 1 },
          secondDay: { policy: "exact-day", day: 15 },
        },
      },
    ],
  });
  assert.deepEqual(
    result.strategyAllocations.map((entry) => entry.on),
    ["2026-10-01", "2026-10-15"],
  );
  assert.equal(result.committedCash?.minor, "2000");
});

test("committed cash is deducted once and an obligation rule replaces its existing reservation", () => {
  const result = composeHouseholdStrategyPreview({
    period,
    availableFunds: usd("10000"),
    alreadyReserved: [
      { obligationId: "housing", dueOn: "2026-10-01", amount: usd("2000"), essential: true },
    ],
    strategy: strategy([
      rule({
        id: "housing-rule",
        label: "Housing",
        target: { kind: "obligation", id: "housing" },
        amount: { kind: "fixed", amount: usd("2500") },
      }),
      rule({
        id: "reserve-rule",
        target: { kind: "reserve", id: "reserve-1" },
        amount: { kind: "fixed", amount: usd("1000") },
      }),
    ]),
    confirmedBases: [],
  });
  assert.deepEqual(result.reserved, usd("2500"));
  assert.deepEqual(result.committedCash, usd("1000"));
  assert.deepEqual(result.remainingCash, usd("6500"));
  assert.equal(result.reservations.length, 1);
  assert.equal(result.strategyRevision, 7);
});

test("payroll-withheld commitments stay separate from confirmed net cash", () => {
  const result = composeHouseholdStrategyPreview({
    period,
    availableFunds: usd("10000"),
    alreadyReserved: [],
    strategy: strategy([
      rule({
        funding: "payroll-withheld",
        target: { kind: "reserve", id: "reserve-1" },
        amount: {
          kind: "percentage",
          basis: "gross-pay",
          incomeSourceId: "salary",
          basisPoints: 1000,
        },
      }),
    ]),
    confirmedBases: [{ ...base, basis: "gross-pay", amount: usd("12000") }],
  });
  assert.deepEqual(result.remainingCash, usd("10000"));
  assert.deepEqual(result.payrollWithheld, usd("1200"));
});

test("missing percentage basis makes derived remaining cash unknown", () => {
  const result = composeHouseholdStrategyPreview({
    period,
    availableFunds: usd("10000"),
    alreadyReserved: [],
    strategy: strategy([
      rule({
        amount: {
          kind: "percentage",
          basis: "confirmed-net-pay",
          incomeSourceId: "salary",
          basisPoints: 1000,
        },
      }),
    ]),
    confirmedBases: [],
  });
  assert.equal(result.remainingCash, null);
  assert.equal(result.committedCash, null);
  assert.equal(result.strategyAllocations[0]?.amount, null);
});

test("repeated obligation occurrences keep their dates and reserve every payment", () => {
  const result = composeHouseholdStrategyPreview({
    period: { startsOn: "2026-10-01", endsOn: "2026-10-14" },
    availableFunds: usd("10000"),
    alreadyReserved: [
      { obligationId: "weekly", dueOn: "2026-10-01", amount: usd("2000"), essential: true },
      { obligationId: "weekly", dueOn: "2026-10-08", amount: usd("2000"), essential: true },
    ],
    strategy: strategy([
      rule({
        id: "weekly-rule",
        target: { kind: "obligation", id: "weekly" },
        schedule: { kind: "weekly", anchorOn: "2026-10-01" },
        amount: { kind: "fixed", amount: usd("2500") },
      }),
    ]),
    confirmedBases: [],
  });
  assert.equal(result.reservations.length, 2);
  assert.deepEqual(result.reserved, usd("5000"));
  assert.deepEqual(result.remainingCash, usd("5000"));
});

test("a lower budget target cannot release funds reserved for a larger known bill", () => {
  const result = composeHouseholdStrategyPreview({
    period,
    availableFunds: usd("10000"),
    alreadyReserved: [
      { obligationId: "housing", dueOn: "2026-10-01", amount: usd("3000"), essential: true },
    ],
    strategy: strategy([
      rule({
        target: { kind: "obligation", id: "housing" },
        amount: { kind: "fixed", amount: usd("1000") },
      }),
    ]),
    confirmedBases: [],
  });
  assert.deepEqual(result.reserved, usd("3000"));
  assert.deepEqual(result.remainingCash, usd("7000"));
});
