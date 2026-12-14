import assert from "node:assert/strict";
import test from "node:test";

import {
  InvalidCreditCardProjectionInputError,
  projectCreditCardPayoff,
} from "../src/credit-card-projection.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const input = (overrides: Partial<Parameters<typeof projectCreditCardPayoff>[0]> = {}) => ({
  balance: usd("1000"),
  asOfOn: "2024-01-31",
  annualAprPercent: "0",
  scheduledMonthlyPayment: usd("300"),
  maxPayments: 12,
  ...overrides,
});

test("zero APR caps the final payment and uses the existing monthly calendar schedule", () => {
  const result = projectCreditCardPayoff(input());
  assert.equal(result.status, "paid-off");
  assert.deepEqual(
    result.rows.map((row) => row.paymentOn),
    ["2024-02-29", "2024-03-31", "2024-04-30", "2024-05-31"],
  );
  assert.deepEqual(result.rows.at(-1)?.scheduledPayment, usd("100"));
  assert.deepEqual(result.totalPrincipal, usd("1000"));
  assert.deepEqual(result.totalInterest, usd("0"));
  assert.deepEqual(result.totalCash, usd("1000"));
  assert.equal(result.payoffOn, "2024-05-31");
});

test("APR interest uses exact rational monthly math and half-up minor rounding", () => {
  const result = projectCreditCardPayoff(
    input({
      balance: usd("1000"),
      annualAprPercent: "12",
      scheduledMonthlyPayment: usd("400"),
    }),
  );
  assert.deepEqual(
    result.rows.map((row) => row.interest),
    [usd("10"), usd("6"), usd("2")],
  );
  assert.deepEqual(result.rows.at(-1)?.scheduledPayment, usd("218"));
  assert.deepEqual(result.totalInterest, usd("18"));
  assert.deepEqual(result.model.monthlyApr, { numerator: "12", denominator: "1200" });
});

test("non-amortizing payments return no fabricated rows", () => {
  const result = projectCreditCardPayoff(
    input({
      balance: usd("100000"),
      annualAprPercent: "100",
      scheduledMonthlyPayment: usd("8333"),
    }),
  );
  assert.equal(result.status, "non-amortizing");
  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.totalCash, usd("0"));
});

test("horizon status preserves dated rows and exact conservation", () => {
  const result = projectCreditCardPayoff(
    input({
      balance: usd("1000"),
      scheduledMonthlyPayment: usd("200"),
      maxPayments: 2,
    }),
  );
  assert.equal(result.status, "horizon-exceeded");
  assert.equal(result.rows.length, 2);
  assert.equal(result.payoffOn, null);
  assert.equal(
    result.rows.reduce((sum, row) => sum + BigInt(row.principalPaid.minor), 0n),
    400n,
  );
  assert.equal(
    result.rows.reduce((sum, row) => sum + BigInt(row.totalCashOutflow.minor), 0n),
    BigInt(result.totalCash.minor),
  );
});

test("zero balance and invalid terms fail closed", () => {
  assert.equal(projectCreditCardPayoff(input({ balance: usd("0") })).status, "paid-off");
  assert.throws(
    () => projectCreditCardPayoff(input({ annualAprPercent: "12.0" })),
    InvalidCreditCardProjectionInputError,
  );
  assert.throws(
    () => projectCreditCardPayoff(input({ scheduledMonthlyPayment: usd("0") })),
    InvalidCreditCardProjectionInputError,
  );
  assert.throws(
    () => projectCreditCardPayoff(input({ balance: { currency: "EUR", minor: "1" } })),
    /Expected currency EUR/,
  );
  assert.throws(
    () => projectCreditCardPayoff(input({ asOfOn: "2024-02-31" })),
    InvalidCreditCardProjectionInputError,
  );
});
