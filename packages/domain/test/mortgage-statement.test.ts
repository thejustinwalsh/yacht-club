import assert from "node:assert/strict";
import test from "node:test";

import {
  InvalidMortgageStatementRequestError,
  parseSaveMortgageStatementRequest,
  projectMortgagePaymentBreakdown,
} from "../src/mortgage-statement.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

test("payment breakdown preserves unknown components, confirmed zero and exact remaining evidence", () => {
  const input = {
    monthlyPrincipalAndInterest: usd("50000"),
    monthlyEscrow: usd("15000"),
    monthlyMortgageInsurance: usd("0"),
    monthlyOtherCharges: usd("0"),
    totalMonthlyPayment: usd("65000"),
  };
  assert.equal(projectMortgagePaymentBreakdown("USD", input).status, "matched");
  const partial = projectMortgagePaymentBreakdown("USD", { ...input, monthlyEscrow: null });
  assert.equal(partial.status, "incomplete");
  assert.equal(partial.components[1].amount, null);
  assert.equal(partial.components[2].amount?.minor, "0");
  assert.equal(partial.unassigned?.minor, "15000");
  assert.equal(
    projectMortgagePaymentBreakdown("USD", {
      ...input,
      monthlyEscrow: null,
      totalMonthlyPayment: usd("50000"),
    }).status,
    "incomplete",
    "equal subtotal does not confirm unknown zero",
  );
  assert.equal(
    projectMortgagePaymentBreakdown("USD", { ...input, totalMonthlyPayment: null }).status,
    "unknown-total",
  );
  assert.equal(
    projectMortgagePaymentBreakdown("USD", { ...input, totalMonthlyPayment: usd("64000") }).status,
    "mismatch",
  );
  assert.equal(
    projectMortgagePaymentBreakdown("USD", { ...input, totalMonthlyPayment: usd("66000") }).status,
    "mismatch",
  );
  assert.equal(
    projectMortgagePaymentBreakdown("USD", { ...input, monthlyPrincipalAndInterest: usd("0") })
      .status,
    "invalid-principal",
  );
});

test("payment breakdown retains huge monetary values and rejects invalid or mixed-currency amounts", () => {
  const huge = "999999999999999999999999999";
  const input = {
    monthlyPrincipalAndInterest: usd(huge),
    monthlyEscrow: usd("1"),
    monthlyMortgageInsurance: usd("0"),
    monthlyOtherCharges: usd("0"),
    totalMonthlyPayment: usd((BigInt(huge) + 1n).toString()),
  };
  assert.equal(
    projectMortgagePaymentBreakdown("USD", input).knownTotal.minor,
    (BigInt(huge) + 1n).toString(),
  );
  for (const amount of [usd("-1"), usd("01"), usd("1.5"), { currency: "EUR", minor: "1" }])
    assert.throws(
      () => projectMortgagePaymentBreakdown("USD", { ...input, monthlyEscrow: amount }),
      InvalidMortgageStatementRequestError,
    );
});

function request() {
  return {
    householdId: "household-a",
    requestId: "mortgage-statement-1",
    expectedRevision: 0,
    statement: {
      id: "statement-1",
      accountId: "account-1",
      obligationId: "mortgage-1",
      planSetupRevision: 1,
      principal: usd("100000"),
      asOfOn: "2028-02-29",
      nextPaymentOn: "2028-03-01",
      annualInterestRatePercent: "6.125",
      monthlyPrincipalAndInterest: usd("1000"),
      monthlyEscrow: usd("100"),
      monthlyMortgageInsurance: usd("10"),
      monthlyOtherCharges: usd("5"),
      totalMonthlyPayment: usd("1115"),
      source: "authorized statement import",
    },
  } as const;
}

test("parses a dated, reconciled mortgage statement without treating it as original terms", () => {
  assert.deepEqual(parseSaveMortgageStatementRequest(request()), request());
});

test("nullable statement components remain unknown and do not require a fabricated total", () => {
  const parsed = parseSaveMortgageStatementRequest({
    ...request(),
    statement: {
      ...request().statement,
      monthlyEscrow: null,
      totalMonthlyPayment: usd("1115"),
    },
  });
  assert.equal(parsed.statement.monthlyEscrow, null);
  assert.deepEqual(parsed.statement.totalMonthlyPayment, usd("1115"));
});

test("rejects unknown keys, authority injection, invalid rate/date, and non-canonical money", () => {
  for (const candidate of [
    { ...request(), actor: { subject: "injected" } },
    { ...request(), statement: { ...request().statement, apr: "6.125" } },
    { ...request(), statement: { ...request().statement, annualInterestRatePercent: "6.1250" } },
    { ...request(), statement: { ...request().statement, nextPaymentOn: "2028-02-29" } },
    { ...request(), statement: { ...request().statement, monthlyPrincipalAndInterest: usd("0") } },
    { ...request(), statement: { ...request().statement, principal: usd("-1") } },
    {
      ...request(),
      statement: { ...request().statement, principal: { currency: "usd", minor: "1" } },
    },
    {
      ...request(),
      statement: { ...request().statement, principal: { currency: "USD", minor: "01" } },
    },
  ]) {
    assert.throws(
      () => parseSaveMortgageStatementRequest(candidate),
      InvalidMortgageStatementRequestError,
    );
  }
});

test("known payment components reconcile exactly in the principal currency", () => {
  assert.throws(
    () =>
      parseSaveMortgageStatementRequest({
        ...request(),
        statement: { ...request().statement, totalMonthlyPayment: usd("1114") },
      }),
    InvalidMortgageStatementRequestError,
  );
  assert.throws(
    () =>
      parseSaveMortgageStatementRequest({
        ...request(),
        statement: { ...request().statement, monthlyEscrow: { currency: "EUR", minor: "100" } },
      }),
    InvalidMortgageStatementRequestError,
  );
  assert.throws(
    () =>
      parseSaveMortgageStatementRequest({
        ...request(),
        statement: {
          ...request().statement,
          monthlyPrincipalAndInterest: usd("500"),
          monthlyEscrow: usd("150"),
          monthlyMortgageInsurance: null,
          totalMonthlyPayment: usd("600"),
        },
      }),
    InvalidMortgageStatementRequestError,
  );
});
