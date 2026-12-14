import assert from "node:assert/strict";
import test from "node:test";

import {
  assessMortgageScenarioReadiness,
  InvalidMortgageScenarioInputError,
} from "../src/mortgage-scenario.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

function statement(overrides: Record<string, unknown> = {}) {
  return {
    id: "mortgage-1",
    accountId: "credit-1",
    obligationId: "mortgage-payment",
    planSetupRevision: 1,
    principal: usd("20000000"),
    asOfOn: "2028-03-01",
    nextPaymentOn: "2028-03-15",
    annualInterestRatePercent: "6.125",
    monthlyPrincipalAndInterest: usd("100000"),
    monthlyEscrow: usd("30000"),
    monthlyMortgageInsurance: usd("0"),
    monthlyOtherCharges: usd("20000"),
    totalMonthlyPayment: usd("150000"),
    source: "synthetic statement",
    ...overrides,
  } as const;
}

function model(overrides: Record<string, unknown> = {}) {
  return {
    kind: "fixed-rate-note-monthly",
    confirmed: true,
    annualInterestRatePercent: "6.125",
    maxPayments: 360,
    ...overrides,
  } as const;
}

test("returns comparable fixed-rate inputs and keeps charges outside the engine explicit", () => {
  const result = assessMortgageScenarioReadiness({
    statement: statement(),
    model: model(),
  });
  assert.equal(result.status, "inputs-ready");
  if (result.status !== "inputs-ready")
    throw new Error("Expected structurally ready inputs.");
  assert.deepEqual(result.comparableInput, {
    principal: usd("20000000"),
    annualInterestRatePercent: "6.125",
    monthlyPrincipalAndInterest: usd("100000"),
    monthlyEscrow: usd("30000"),
    firstPaymentOn: "2028-03-15",
    maxPayments: 360,
  });
  assert.deepEqual(result.separateKnownCharges, {
    monthlyMortgageInsurance: usd("0"),
    monthlyOtherCharges: usd("20000"),
    statementTotalMonthlyPayment: usd("150000"),
    projectionCashFlow: "principal-and-interest-plus-escrow-only",
  });
  assert.equal(result.reconciliation, "not-assessed");
});

test("does not manufacture a model or missing statement charges", () => {
  const result = assessMortgageScenarioReadiness({
    statement: statement({
      monthlyPrincipalAndInterest: null,
      monthlyEscrow: null,
      monthlyMortgageInsurance: null,
      monthlyOtherCharges: null,
      totalMonthlyPayment: null,
    }),
    model: null,
  });
  assert.deepEqual(result, {
    status: "unavailable",
    unavailableReasons: [
      "fixed-rate-monthly-model-unconfirmed",
      "monthly-principal-and-interest-unknown",
      "monthly-escrow-unknown",
      "monthly-mortgage-insurance-unknown",
      "monthly-other-charges-unknown",
    ],
    comparableInput: null,
    separateKnownCharges: null,
  });
});

test("blocks a model whose independently confirmed note rate differs from statement evidence", () => {
  const result = assessMortgageScenarioReadiness({
    statement: statement(),
    model: model({ annualInterestRatePercent: "6" }),
  });
  assert.equal(result.status, "unavailable");
  assert.deepEqual(result.unavailableReasons, ["model-rate-mismatch"]);
});

test("rejects malformed model facts rather than treating them as unavailable evidence", () => {
  for (const invalidModel of [
    model({ maxPayments: 0 }),
    model({ annualInterestRatePercent: "6.1250" }),
  ]) {
    assert.throws(
      () =>
        assessMortgageScenarioReadiness({
          statement: statement(),
          model: invalidModel,
        }),
      InvalidMortgageScenarioInputError,
    );
  }
});
