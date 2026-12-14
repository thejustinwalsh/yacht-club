import { compareFixedRateMortgagePlans } from "../src/mortgage-comparison.ts";
import assert from "node:assert/strict";
import test from "node:test";

import { CurrencyMismatchError } from "../src/money.ts";
import {
  InvalidMortgageProjectionInputError,
  projectFixedRateMortgage,
} from "../src/mortgage-projection.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

test("a resumed schedule preserves its original day after a clamped month", () => {
  const result = projectFixedRateMortgage(
    input({ firstPaymentOn: "2024-02-29", paymentAnchorDay: 31 }),
  );
  assert.deepEqual(
    result.rows.map((row) => row.paymentOn),
    ["2024-02-29", "2024-03-31", "2024-04-30", "2024-05-31"],
  );
  assert.throws(
    () => projectFixedRateMortgage(input({ firstPaymentOn: "2024-03-30", paymentAnchorDay: 31 })),
    InvalidMortgageProjectionInputError,
  );
});

function input(overrides: Partial<Parameters<typeof projectFixedRateMortgage>[0]> = {}) {
  return {
    principal: usd("1000"),
    annualInterestRatePercent: "0",
    monthlyPrincipalAndInterest: usd("300"),
    monthlyEscrow: usd("25"),
    extraMonthlyPrincipal: usd("0"),
    firstPaymentOn: "2024-01-31",
    maxPayments: 12,
    ...overrides,
  };
}

test("zero-rate final payment caps scheduled P&I and keeps escrow outside principal", () => {
  const projection = projectFixedRateMortgage(input());

  assert.equal(projection.status, "paid-off");
  assert.deepEqual(
    projection.rows.map((row) => row.paymentOn),
    ["2024-01-31", "2024-02-29", "2024-03-31", "2024-04-30"],
  );
  assert.deepEqual(projection.rows.at(-1)?.scheduledPI, usd("100"));
  assert.deepEqual(projection.rows.at(-1)?.principalPaid, usd("100"));
  assert.deepEqual(projection.rows.at(-1)?.escrow, usd("25"));
  assert.deepEqual(projection.totalInterest, usd("0"));
  assert.deepEqual(projection.totalPrincipal, usd("1000"));
  assert.deepEqual(projection.totalEscrow, usd("100"));
  assert.deepEqual(projection.totalCash, usd("1100"));
  assert.equal(projection.payoffOn, "2024-04-30");
});

test("monthly note-rate interest uses half-up minor rounding and final payment includes final-period interest", () => {
  const projection = projectFixedRateMortgage(
    input({
      annualInterestRatePercent: "12",
      monthlyPrincipalAndInterest: usd("400"),
      monthlyEscrow: usd("0"),
    }),
  );

  assert.deepEqual(
    projection.rows.map((row) => row.interest),
    [usd("10"), usd("6"), usd("2")],
  );
  assert.deepEqual(projection.rows.at(-1)?.scheduledPI, usd("218"));
  assert.deepEqual(projection.totalInterest, usd("18"));
  assert.deepEqual(projection.totalPrincipal, usd("1000"));
  assert.deepEqual(projection.model.monthlyNoteRate, {
    numerator: "12",
    denominator: "1200",
  });

  const eighthPointRate = projectFixedRateMortgage(
    input({
      principal: usd("1200000"),
      annualInterestRatePercent: "6.125",
      monthlyPrincipalAndInterest: usd("100000"),
      monthlyEscrow: usd("0"),
      maxPayments: 1,
    }),
  );
  assert.deepEqual(eighthPointRate.rows[0]?.interest, usd("6125"));
  assert.deepEqual(eighthPointRate.model.monthlyNoteRate, {
    numerator: "6125",
    denominator: "1200000",
  });
});

test("non-amortizing inputs return no fabricated payoff rows", () => {
  const projection = projectFixedRateMortgage(
    input({
      principal: usd("100000"),
      annualInterestRatePercent: "100",
      monthlyPrincipalAndInterest: usd("8333"),
      monthlyEscrow: usd("5"),
      maxPayments: 10,
    }),
  );

  assert.equal(projection.status, "non-amortizing");
  assert.deepEqual(projection.rows, []);
  assert.deepEqual(projection.totalCash, usd("0"));
  assert.equal(projection.payoffOn, null);

  const designatedExtra = projectFixedRateMortgage(
    input({
      principal: usd("100000"),
      annualInterestRatePercent: "100",
      monthlyPrincipalAndInterest: usd("8333"),
      extraMonthlyPrincipal: usd("100000"),
      monthlyEscrow: usd("0"),
    }),
  );
  assert.equal(designatedExtra.status, "paid-off");
  assert.equal(designatedExtra.rows.length, 1);

  const shortScheduledPayment = projectFixedRateMortgage(
    input({
      principal: usd("100000"),
      annualInterestRatePercent: "100",
      monthlyPrincipalAndInterest: usd("8332"),
      extraMonthlyPrincipal: usd("100000"),
      monthlyEscrow: usd("0"),
    }),
  );
  assert.equal(shortScheduledPayment.status, "non-amortizing");
  assert.deepEqual(shortScheduledPayment.rows, []);
});

test("extra principal pays off earlier than the baseline while retaining exact conservation", () => {
  const baseline = projectFixedRateMortgage(
    input({
      monthlyPrincipalAndInterest: usd("200"),
      monthlyEscrow: usd("0"),
    }),
  );
  const accelerated = projectFixedRateMortgage(
    input({
      monthlyPrincipalAndInterest: usd("200"),
      monthlyEscrow: usd("0"),
      extraMonthlyPrincipal: usd("100"),
    }),
  );

  assert.equal(baseline.rows.length, 5);
  assert.equal(accelerated.rows.length, 4);
  assert.equal(accelerated.status, "paid-off");
  assert.equal(
    accelerated.rows.reduce((sum, row) => sum + BigInt(row.principalPaid.minor), 0n),
    1000n,
  );
  assert.equal(
    accelerated.rows.reduce((sum, row) => sum + BigInt(row.totalCashOutflow.minor), 0n),
    BigInt(accelerated.totalCash.minor),
  );
});

test("zero principal is already paid off, while invalid money and calendar facts fail closed", () => {
  const zero = projectFixedRateMortgage(input({ principal: usd("0") }));
  assert.equal(zero.status, "paid-off");
  assert.deepEqual(zero.rows, []);
  assert.equal(zero.payoffOn, null);
  assert.throws(
    () => projectFixedRateMortgage(input({ annualInterestRatePercent: "6.1250" })),
    InvalidMortgageProjectionInputError,
  );
  assert.throws(
    () => projectFixedRateMortgage(input({ firstPaymentOn: "2024-02-30" })),
    InvalidMortgageProjectionInputError,
  );
  assert.throws(
    () => projectFixedRateMortgage(input({ principal: usd("-1") })),
    InvalidMortgageProjectionInputError,
  );
  assert.throws(
    () => projectFixedRateMortgage(input({ monthlyEscrow: { currency: "EUR", minor: "1" } })),
    CurrencyMismatchError,
  );
  assert.doesNotThrow(() =>
    projectFixedRateMortgage(
      input({
        principal: usd("0"),
        firstPaymentOn: "9999-12-31",
      }),
    ),
  );
  assert.throws(
    () =>
      projectFixedRateMortgage(
        input({
          firstPaymentOn: "9999-12-31",
          monthlyPrincipalAndInterest: usd("1"),
          monthlyEscrow: usd("0"),
          maxPayments: 2,
        }),
      ),
    InvalidMortgageProjectionInputError,
  );
});

test("a bounded projection reports horizon exceeded without inventing a payoff date", () => {
  const projection = projectFixedRateMortgage(
    input({
      monthlyPrincipalAndInterest: usd("200"),
      monthlyEscrow: usd("0"),
      maxPayments: 2,
    }),
  );
  assert.equal(projection.status, "horizon-exceeded");
  assert.equal(projection.rows.length, 2);
  assert.equal(projection.payoffOn, null);
  assert.deepEqual(projection.totalPrincipal, usd("400"));
});

test("dated contributions apply on the next contractual payment and retain event dates", () => {
  const projection = projectFixedRateMortgage(
    input({
      monthlyPrincipalAndInterest: usd("200"),
      monthlyEscrow: usd("0"),
      extraPrincipalEvents: [
        { allocationId: "pay-a", on: "2024-01-31", amount: usd("100") },
        { allocationId: "pay-b", on: "2024-02-15", amount: usd("200") },
      ],
    }),
  );
  assert.equal(projection.status, "paid-off");
  assert.deepEqual(projection.rows[0]?.appliedExtraPrincipalEvents, [
    { allocationId: "pay-a", on: "2024-01-31", amount: usd("100") },
  ]);
  assert.deepEqual(projection.rows[1]?.appliedExtraPrincipalEvents, [
    { allocationId: "pay-b", on: "2024-02-15", amount: usd("200") },
  ]);
  assert.equal(projection.model.extraPrincipalPolicy, "dated-events-on-next-contractual-payment");
  assert.equal(
    projection.model.extraPrincipalInterestConvention,
    "monthly-balance-at-contractual-payment",
  );
});

test("three events in one calendar month are grouped once at the next payment", () => {
  const projection = projectFixedRateMortgage(
    input({
      principal: usd("2000"),
      monthlyPrincipalAndInterest: usd("500"),
      monthlyEscrow: usd("0"),
      firstPaymentOn: "2024-01-31",
      extraPrincipalEvents: [
        { allocationId: "pay-a", on: "2024-02-01", amount: usd("100") },
        { allocationId: "pay-b", on: "2024-02-15", amount: usd("100") },
        { allocationId: "pay-c", on: "2024-02-29", amount: usd("100") },
      ],
    }),
  );
  assert.deepEqual(
    projection.rows[1]?.appliedExtraPrincipalEvents?.map((event) => event.on),
    ["2024-02-01", "2024-02-15", "2024-02-29"],
  );
  assert.deepEqual(projection.rows[1]?.extraPrincipal, usd("300"));
});

test("dated amounts are capped at payoff and remaining events stay observable", () => {
  const projection = projectFixedRateMortgage(
    input({
      principal: usd("1000"),
      monthlyPrincipalAndInterest: usd("300"),
      monthlyEscrow: usd("0"),
      maxPayments: 1,
      extraPrincipalEvents: [
        { allocationId: "pay-a", on: "2024-01-31", amount: usd("900") },
        { allocationId: "pay-b", on: "2024-02-01", amount: usd("50") },
      ],
    }),
  );
  assert.equal(projection.status, "paid-off");
  assert.deepEqual(projection.rows[0]?.extraPrincipal, usd("700"));
  assert.deepEqual(projection.unappliedExtraPrincipalEvents, [
    { allocationId: "pay-a", on: "2024-01-31", amount: usd("200") },
    { allocationId: "pay-b", on: "2024-02-01", amount: usd("50") },
  ]);
});

test("dated events can rescue a non-amortizing scheduled payment", () => {
  const projection = projectFixedRateMortgage(
    input({
      principal: usd("100000"),
      annualInterestRatePercent: "100",
      monthlyPrincipalAndInterest: usd("8333"),
      monthlyEscrow: usd("0"),
      extraPrincipalEvents: [{ allocationId: "pay-a", on: "2024-01-31", amount: usd("100000") }],
    }),
  );
  assert.equal(projection.status, "paid-off");
  assert.equal(projection.rows.length, 1);
});

test("dated principal cannot hide a scheduled payment below accrued interest", () => {
  const projection = projectFixedRateMortgage(
    input({
      principal: usd("100000"),
      annualInterestRatePercent: "100",
      monthlyPrincipalAndInterest: usd("8332"),
      monthlyEscrow: usd("0"),
      extraPrincipalEvents: [{ allocationId: "pay-a", on: "2024-01-31", amount: usd("100000") }],
    }),
  );
  assert.equal(projection.status, "non-amortizing");
  assert.deepEqual(projection.rows, []);
});

test("dated event identity, currency, and first-date boundaries are validated", () => {
  assert.throws(
    () =>
      projectFixedRateMortgage(
        input({
          extraPrincipalEvents: [
            { allocationId: "pay-a", on: "2024-01-01", amount: usd("1") },
            { allocationId: "pay-a", on: "2024-01-01", amount: usd("2") },
          ],
        }),
      ),
    InvalidMortgageProjectionInputError,
  );
  assert.throws(
    () =>
      projectFixedRateMortgage(
        input({
          extraPrincipalEvents: [{ allocationId: "pay-a", on: "2023-12-31", amount: usd("1") }],
        }),
      ),
    InvalidMortgageProjectionInputError,
  );
  assert.throws(
    () =>
      projectFixedRateMortgage(
        input({
          extraPrincipalEvents: [
            { allocationId: "pay-a", on: "2024-01-31", amount: { currency: "EUR", minor: "1" } },
          ],
        }),
      ),
    InvalidMortgageProjectionInputError,
  );
});

test("monthly what-if comparison cannot inherit dated events from a supplied object", () => {
  const supplied = input({
    extraPrincipalEvents: [{ allocationId: "saved", on: "2024-01-31", amount: usd("500") }],
  });
  const result = compareFixedRateMortgagePlans(supplied, usd("0"));
  assert.deepEqual(result.baseline, result.accelerated);
  assert.equal(result.comparison?.paymentsSaved, 0);
});
