import assert from "node:assert/strict";
import test from "node:test";

import {
  InvalidMortgageTermsRequestError,
  parseSaveMortgageTermsRequest,
} from "../src/mortgage-terms.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

function request() {
  return {
    householdId: "household-a",
    requestId: "mortgage-terms-1",
    expectedRevision: 0,
    terms: {
      mortgageId: "mortgage-1",
      statementRevision: 1,
      accountId: "credit-1",
      currency: "USD",
      rateType: "fixed",
      amortization: "fully-amortizing",
      paymentFrequency: "monthly",
      interestConvention: "monthly-note-rate",
      servicingStatus: "current",
      originalPrincipal: usd("25000000"),
      originalTermMonths: 360,
      firstContractualPaymentOn: "2028-03-15",
      annualInterestRatePercent: "6.125",
      monthlyPrincipalAndInterest: usd("150000"),
      extraPrincipalApplication: "principal-only",
      prepaymentPenalty: "none",
      effectiveOn: "2028-03-01",
      source: "synthetic servicer terms",
    },
  } as const;
}

test("parses canonical fixed-rate terms pinned to an existing statement revision", () => {
  assert.deepEqual(parseSaveMortgageTermsRequest(request()), request());
});

test("preserves unknown and unsupported terms without claiming projection eligibility", () => {
  const parsed = parseSaveMortgageTermsRequest({
    ...request(),
    terms: {
      ...request().terms,
      rateType: "adjustable",
      amortization: "balloon",
      paymentFrequency: "other",
      interestConvention: "other",
      servicingStatus: "forbearance",
      originalPrincipal: null,
      originalTermMonths: null,
      firstContractualPaymentOn: null,
      annualInterestRatePercent: null,
      monthlyPrincipalAndInterest: null,
      extraPrincipalApplication: "unknown",
      prepaymentPenalty: "known-not-modeled",
    },
  });
  assert.equal(parsed.terms.amortization, "balloon");
  assert.equal(parsed.terms.monthlyPrincipalAndInterest, null);
  assert.equal(parsed.terms.prepaymentPenalty, "known-not-modeled");
});

test("rejects authority injection, unknown fields, invalid dates, rates, and term facts", () => {
  for (const candidate of [
    { ...request(), actor: { subject: "injected" } },
    { ...request(), terms: { ...request().terms, ignored: true } },
    { ...request(), terms: { ...request().terms, statementRevision: 0 } },
    { ...request(), terms: { ...request().terms, effectiveOn: "2028-02-30" } },
    {
      ...request(),
      terms: { ...request().terms, annualInterestRatePercent: "6.1250" },
    },
    { ...request(), terms: { ...request().terms, originalTermMonths: 0 } },
    { ...request(), terms: { ...request().terms, rateType: "variable" } },
  ]) {
    assert.throws(
      () => parseSaveMortgageTermsRequest(candidate),
      InvalidMortgageTermsRequestError,
    );
  }
});

test("requires positive same-currency known principal and principal-and-interest", () => {
  for (const candidate of [
    {
      ...request(),
      terms: { ...request().terms, originalPrincipal: usd("0") },
    },
    {
      ...request(),
      terms: {
        ...request().terms,
        monthlyPrincipalAndInterest: { currency: "EUR", minor: "150000" },
      },
    },
    {
      ...request(),
      terms: {
        ...request().terms,
        originalPrincipal: { currency: "USD", minor: "01" },
      },
    },
  ]) {
    assert.throws(
      () => parseSaveMortgageTermsRequest(candidate),
      InvalidMortgageTermsRequestError,
    );
  }
});
