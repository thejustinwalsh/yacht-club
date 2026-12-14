import assert from "node:assert/strict";
import test from "node:test";

import {
  assessMortgageEligibility,
  InvalidMortgageEligibilityInputError,
} from "../src/mortgage-eligibility.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

function statement(overrides: Record<string, unknown> = {}) {
  return {
    id: "mortgage-1",
    accountId: "mortgage-account",
    obligationId: "mortgage-obligation",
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
    source: "synthetic servicer statement",
    ...overrides,
  };
}

function terms(overrides: Record<string, unknown> = {}) {
  return {
    mortgageId: "mortgage-1",
    statementRevision: 1,
    accountId: "mortgage-account",
    currency: "USD",
    rateType: "fixed",
    amortization: "fully-amortizing",
    paymentFrequency: "monthly",
    interestConvention: "monthly-note-rate",
    servicingStatus: "current",
    originalPrincipal: usd("25000000"),
    originalTermMonths: 360,
    firstContractualPaymentOn: "2027-04-15",
    annualInterestRatePercent: "6.125",
    monthlyPrincipalAndInterest: usd("100000"),
    extraPrincipalApplication: "principal-only",
    prepaymentPenalty: "none",
    effectiveOn: "2028-03-01",
    source: "synthetic note",
    ...overrides,
  };
}

function input(overrides: Record<string, unknown> = {}) {
  return {
    terms: { terms: terms(), revision: 1 },
    statement: { statement: statement(), revision: 1 },
    asOfOn: "2028-03-01",
    ...overrides,
  };
}

test("adequate fixed-rate evidence only requires a later reconciliation", () => {
  assert.deepEqual(assessMortgageEligibility(input()), {
    status: "requires-reconciliation",
    blockers: [],
  });
});

test("reports a deterministic table of saved-evidence blockers without producing a forecast", () => {
  const cases = [
    ["missing terms", input({ terms: null }), ["terms-missing"]],
    [
      "stale pin",
      input({ terms: { terms: terms({ statementRevision: 2 }), revision: 1 } }),
      ["terms-statement-revision-stale"],
    ],
    [
      "identity and account mismatch",
      input({
        terms: {
          terms: terms({ mortgageId: "other", accountId: "other-account" }),
          revision: 1,
        },
      }),
      ["terms-statement-mortgage-mismatch", "terms-statement-account-mismatch"],
    ],
    [
      "currency mismatch",
      input({
        terms: {
          terms: terms({
            currency: "EUR",
            originalPrincipal: { currency: "EUR", minor: "25000000" },
            monthlyPrincipalAndInterest: { currency: "EUR", minor: "100000" },
          }),
          revision: 1,
        },
      }),
      [
        "terms-statement-currency-mismatch",
        "monthly-principal-and-interest-mismatch",
      ],
    ],
    [
      "future evidence",
      input({
        asOfOn: "2028-02-29",
        terms: { terms: terms({ effectiveOn: "2028-03-01" }), revision: 1 },
      }),
      [
        "statement-after-household-as-of",
        "terms-effective-after-household-as-of",
      ],
    ],
    [
      "unsupported facts",
      input({
        terms: {
          terms: terms({
            rateType: "adjustable",
            amortization: "balloon",
            paymentFrequency: "other",
            interestConvention: "other",
            servicingStatus: "modified",
          }),
          revision: 1,
        },
      }),
      [
        "rate-type-not-fixed",
        "amortization-not-fully-amortizing",
        "payment-frequency-not-monthly",
        "interest-convention-not-monthly-note-rate",
        "servicing-status-not-current",
      ],
    ],
    [
      "unknown schedule and payment facts",
      input({
        terms: {
          terms: terms({
            originalPrincipal: null,
            originalTermMonths: null,
            firstContractualPaymentOn: null,
            annualInterestRatePercent: null,
            monthlyPrincipalAndInterest: null,
            prepaymentPenalty: "unknown",
            extraPrincipalApplication: "unknown",
          }),
          revision: 1,
        },
        statement: {
          statement: statement({ monthlyPrincipalAndInterest: null }),
          revision: 1,
        },
      }),
      [
        "original-principal-unknown",
        "original-term-months-unknown",
        "first-contractual-payment-date-unknown",
        "terms-note-rate-unknown",
        "terms-monthly-principal-and-interest-unknown",
        "statement-monthly-principal-and-interest-unknown",
        "prepayment-penalty-unknown",
        "extra-principal-application-unknown",
      ],
    ],
    [
      "known but unsupported penalty",
      input({
        terms: {
          terms: terms({ prepaymentPenalty: "known-not-modeled" }),
          revision: 1,
        },
      }),
      ["prepayment-penalty-known-not-modeled"],
    ],
    [
      "exact mismatches",
      input({
        terms: {
          terms: terms({
            annualInterestRatePercent: "6",
            monthlyPrincipalAndInterest: usd("99999"),
          }),
          revision: 1,
        },
      }),
      ["note-rate-mismatch", "monthly-principal-and-interest-mismatch"],
    ],
  ] as const;

  for (const [name, value, blockers] of cases) {
    const result = assessMortgageEligibility(value);
    assert.equal(result.status, "unavailable", name);
    assert.deepEqual(result.blockers, blockers, name);
    assert.equal("comparableInput" in result, false, name);
  }
});

test("accepts terms effective after the statement when both are within household as-of", () => {
  const result = assessMortgageEligibility(
    input({
      asOfOn: "2028-03-10",
      terms: { terms: terms({ effectiveOn: "2028-03-05" }), revision: 1 },
    }),
  );
  assert.equal(result.status, "requires-reconciliation");
});

test("rejects malformed wrapper and embedded evidence instead of treating it as unavailable", () => {
  assert.throws(
    () => assessMortgageEligibility({ ...input(), asOfOn: "2028-02-30" }),
    InvalidMortgageEligibilityInputError,
  );
  assert.throws(() =>
    assessMortgageEligibility({
      ...input(),
      statement: {
        statement: statement({ annualInterestRatePercent: "6.1250" }),
        revision: 1,
      },
    }),
  );
  assert.throws(
    () =>
      assessMortgageEligibility({
        ...input(),
        terms: { terms: terms(), revision: 0 },
      }),
    InvalidMortgageEligibilityInputError,
  );
});
