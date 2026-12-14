import assert from "node:assert/strict";
import test from "node:test";

import {
  AllocationConservationError,
  createMoney,
  createPayPeriodBudget,
  createSyntheticPayPeriodFixture,
  CurrencyMismatchError,
  InvalidAllocationKindError,
  moneyFromDto,
  moneyToDto,
  NegativeAmountError,
  OvercommittedReservationError,
  summarizeReservations,
  toPayPeriodOverviewDto,
} from "../src/index.ts";

test("the synthetic Overview fixture conserves every minor unit", () => {
  const budget = createSyntheticPayPeriodFixture();
  const overview = toPayPeriodOverviewDto(budget);

  assert.equal(budget.availableFunds.minor, 358_000n);
  assert.equal(overview.reserved.minor, "194000");
  assert.equal(overview.savings.minor, "36000");
  assert.equal(overview.safeToSpend.minor, "128000");
  assert.equal(
    BigInt(overview.reserved.minor) +
      BigInt(overview.savings.minor) +
      BigInt(overview.safeToSpend.minor),
    BigInt(overview.availableFunds.minor),
  );
});

test("a budget rejects allocations that do not conserve available funds", () => {
  const availableFunds = createMoney("USD", 100n);

  assert.throws(
    () =>
      createPayPeriodBudget({
        period: { startsOn: "2026-01-05", endsOn: "2026-01-18" },
        availableFunds,
        allocations: [
          {
            id: "spendable",
            label: "Spendable",
            kind: "spendable",
            amount: createMoney("USD", 99n),
          },
        ],
      }),
    AllocationConservationError,
  );
  assert.throws(
    () =>
      createPayPeriodBudget({
        period: { startsOn: "2026-01-05", endsOn: "2026-01-18" },
        availableFunds,
        allocations: [
          {
            id: "spendable",
            label: "Spendable",
            kind: "spendable",
            amount: createMoney("USD", 101n),
          },
        ],
      }),
    AllocationConservationError,
  );
});

test("a budget rejects unknown runtime allocation kinds before producing Overview totals", () => {
  const input = {
    period: { startsOn: "2026-01-05", endsOn: "2026-01-18" },
    availableFunds: createMoney("USD", 100n),
    allocations: [
      {
        id: "unclassified",
        label: "Unclassified",
        kind: "unclassified",
        amount: createMoney("USD", 100n),
      },
    ],
  } as unknown as Parameters<typeof createPayPeriodBudget>[0];

  assert.throws(() => createPayPeriodBudget(input), InvalidAllocationKindError);
});

test("pay-period dates use real Gregorian calendar days without Date parsing", () => {
  assert.doesNotThrow(() =>
    createPayPeriodBudget({
      period: { startsOn: "2028-02-29", endsOn: "2028-02-29" },
      availableFunds: createMoney("USD", 0n),
      allocations: [],
    }),
  );

  for (const invalidDate of ["2026-02-29", "2026-04-31", "2026-99-99"]) {
    assert.throws(() =>
      createPayPeriodBudget({
        period: { startsOn: invalidDate, endsOn: "2026-05-01" },
        availableFunds: createMoney("USD", 0n),
        allocations: [],
      }),
    );
  }
});

test("negative reservations are invalid and valid reservations cannot overcommit funds", () => {
  const availableFunds = createMoney("USD", 100n);

  assert.throws(
    () =>
      summarizeReservations(availableFunds, [
        { id: "invalid", amount: createMoney("USD", -1n) },
      ]),
    NegativeAmountError,
  );
  assert.throws(
    () =>
      summarizeReservations(availableFunds, [
        { id: "rent", amount: createMoney("USD", 80n) },
        { id: "utilities", amount: createMoney("USD", 21n) },
      ]),
    OvercommittedReservationError,
  );

  assert.deepEqual(
    summarizeReservations(availableFunds, [
      { id: "rent", amount: createMoney("USD", 80n) },
      { id: "utilities", amount: createMoney("USD", 20n) },
    ]),
    {
      reserved: createMoney("USD", 100n),
      remaining: createMoney("USD", 0n),
    },
  );
});

test("cross-currency arithmetic and allocations fail before totals are produced", () => {
  assert.throws(
    () =>
      summarizeReservations(createMoney("USD", 100n), [
        { id: "foreign", amount: createMoney("CAD", 1n) },
      ]),
    CurrencyMismatchError,
  );
});

test("money DTOs preserve exact values as decimal strings", () => {
  const dto = moneyToDto(createMoney("USD", 358_000n));
  assert.deepEqual(dto, { currency: "USD", minor: "358000" });
  assert.deepEqual(moneyFromDto(dto), createMoney("USD", 358_000n));
  assert.throws(() => moneyFromDto({ currency: "USD", minor: "3.58" }));
});
