import assert from "node:assert/strict";
import test from "node:test";

import { reconcileMortgageBalance } from "../src/mortgage-reconciliation.ts";
import type { MortgageEligibilityInput } from "../src/mortgage-eligibility.ts";

const usd = (minor: string) => ({ currency: "USD", minor });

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
    originalPrincipal: usd("6000"),
    originalTermMonths: 12,
    firstContractualPaymentOn: "2026-01-01",
    annualInterestRatePercent: "0",
    monthlyPrincipalAndInterest: usd("500"),
    extraPrincipalApplication: "principal-only",
    prepaymentPenalty: "none",
    effectiveOn: "2026-01-01",
    source: "synthetic note",
    ...overrides,
  };
}

function statement(overrides: Record<string, unknown> = {}) {
  return {
    id: "mortgage-1",
    accountId: "mortgage-account",
    obligationId: "mortgage-obligation",
    planSetupRevision: 1,
    principal: usd("1500"),
    asOfOn: "2026-09-29",
    nextPaymentOn: "2026-10-01",
    annualInterestRatePercent: "0",
    monthlyPrincipalAndInterest: usd("500"),
    monthlyEscrow: usd("0"),
    monthlyMortgageInsurance: usd("0"),
    monthlyOtherCharges: usd("0"),
    totalMonthlyPayment: usd("500"),
    source: "synthetic statement",
    ...overrides,
  };
}

function input(overrides: Record<string, unknown> = {}) {
  return {
    terms: { terms: terms(), revision: 1 },
    statement: { statement: statement(), revision: 1 },
    asOfOn: "2026-09-29",
    ...overrides,
  } as MortgageEligibilityInput;
}

test("reconciles a zero-rate contractual balance exactly", () => {
  const result = reconcileMortgageBalance(input());
  assert.equal(result.status, "matches-contractual-schedule");
  if (result.status !== "matches-contractual-schedule") return;
  assert.deepEqual(result.expectedPrincipal, usd("1500"));
  assert.deepEqual(result.observedPrincipal, usd("1500"));
  assert.deepEqual(result.difference, usd("0"));
  assert.equal(result.scheduledPaymentsBeforeStatement, 9);
  assert.equal(result.statementRevision, 1);
  assert.equal(result.termsRevision, 1);
});

test("reports a signed mismatch without recasting the schedule", () => {
  const result = reconcileMortgageBalance(
    input({
      statement: {
        statement: statement({ principal: usd("1400") }),
        revision: 1,
      },
    }),
  );
  assert.equal(result.status, "differs-from-contractual-schedule");
  if (result.status !== "differs-from-contractual-schedule") return;
  assert.equal(result.difference.minor, "-100");
  assert.equal(result.assumption, "no-historical-extra-or-missed-payments");
});

test("requires the cutoff to fall after the previous scheduled payment", () => {
  const result = reconcileMortgageBalance(
    input({
      statement: {
        statement: statement({ asOfOn: "2026-08-29" }),
        revision: 1,
      },
      asOfOn: "2026-08-29",
    }),
  );
  assert.equal(result.status, "unavailable");
  if (result.status !== "unavailable") return;
  assert.deepEqual(result.reason, {
    kind: "statement-cutoff-outside-payment-period",
    previousScheduledPaymentOn: "2026-09-01",
    nextPaymentOn: "2026-10-01",
  });
});

test("allows a first-period cutoff before the first contractual payment", () => {
  const result = reconcileMortgageBalance(
    input({
      terms: { terms: terms({ effectiveOn: "2025-12-20" }), revision: 1 },
      statement: {
        statement: statement({
          principal: usd("6000"),
          asOfOn: "2025-12-20",
          nextPaymentOn: "2026-01-01",
        }),
        revision: 1,
      },
      asOfOn: "2025-12-20",
    }),
  );
  assert.equal(result.status, "matches-contractual-schedule");
});

test("uses clamped month-end contractual payment dates", () => {
  const result = reconcileMortgageBalance(
    input({
      terms: {
        terms: terms({ firstContractualPaymentOn: "2026-01-31" }),
        revision: 1,
      },
      statement: {
        statement: statement({
          principal: usd("5500"),
          asOfOn: "2026-02-27",
          nextPaymentOn: "2026-02-28",
        }),
        revision: 1,
      },
      asOfOn: "2026-02-27",
    }),
  );
  assert.equal(result.status, "matches-contractual-schedule");
});

test("rejects a next payment after a completed original schedule", () => {
  const result = reconcileMortgageBalance(
    input({
      statement: {
        statement: statement({
          asOfOn: "2027-01-01",
          nextPaymentOn: "2027-01-02",
        }),
        revision: 1,
      },
      asOfOn: "2027-01-01",
    }),
  );
  assert.equal(result.status, "unavailable");
  if (result.status !== "unavailable") return;
  assert.deepEqual(result.reason, { kind: "next-payment-outside-schedule" });
});

test("returns eligibility blockers before attempting reconciliation", () => {
  const result = reconcileMortgageBalance(
    input({
      terms: { terms: terms({ statementRevision: 2 }), revision: 1 },
    }),
  );
  assert.equal(result.status, "unavailable");
  if (result.status !== "unavailable") return;
  assert.equal(result.reason.kind, "eligibility");
  assert.deepEqual(result.eligibility.blockers, [
    "terms-statement-revision-stale",
  ]);
});

test("unusable saved schedules return reasons instead of breaking the household read", () => {
  const cases = [
    {
      terms: { originalTermMonths: 2 },
      statement: {},
      reason: {
        kind: "unsupported-original-schedule",
        scheduleStatus: "horizon-exceeded",
      },
    },
    {
      terms: {
        annualInterestRatePercent: "100",
        originalPrincipal: usd("120000"),
      },
      statement: { annualInterestRatePercent: "100" },
      reason: {
        kind: "unsupported-original-schedule",
        scheduleStatus: "non-amortizing",
      },
    },
    {
      terms: { firstContractualPaymentOn: "9999-12-01" },
      statement: {},
      reason: { kind: "schedule-calendar-out-of-range" },
    },
  ];
  for (const example of cases) {
    const result = reconcileMortgageBalance(
      input({
        terms: { terms: terms(example.terms), revision: 1 },
        statement: { statement: statement(example.statement), revision: 1 },
      }),
    );
    assert.equal(result.status, "unavailable");
    if (result.status === "unavailable")
      assert.deepEqual(result.reason, example.reason);
  }
});
