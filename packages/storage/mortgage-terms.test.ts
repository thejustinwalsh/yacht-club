import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import {
  MortgageTermsRequestConflictError,
  MortgageTermsRevisionConflictError,
  MortgageTermsStatementConflictError,
  openStorage,
} from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const anotherActor = {
  issuer: "https://access.example.test",
  subject: "editor",
};
const known = <T>(value: T) => ({ status: "known" as const, value });

function draft(): SetupDraftDto {
  return {
    baseCurrency: known("USD"),
    householdTimeZone: known("America/Detroit"),
    asOfOn: known("2028-03-01"),
    availableFunds: known({ currency: "USD", minor: "400000" }),
    incomeSources: known([
      {
        id: "income",
        label: "Paycheck",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-02" },
        pay: {
          mode: "net",
          takeHome: known({ currency: "USD", minor: "500000" }),
        },
      },
    ]),
    obligations: known([
      {
        id: "mortgage-obligation",
        label: "Mortgage payment",
        amount: known({ currency: "USD", minor: "150000" }),
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
        nextDueOn: "2028-03-15",
        essential: true,
      },
    ]),
    emptyObligationsAcknowledged: false,
  };
}

function statement(planSetupRevision: number, source = "servicer statement") {
  return {
    id: "mortgage-1",
    accountId: "mortgage-account",
    obligationId: "mortgage-obligation",
    planSetupRevision,
    principal: { currency: "USD", minor: "20000000" },
    asOfOn: "2028-03-01",
    nextPaymentOn: "2028-03-15",
    annualInterestRatePercent: "6.125",
    monthlyPrincipalAndInterest: { currency: "USD", minor: "100000" },
    monthlyEscrow: { currency: "USD", minor: "30000" },
    monthlyMortgageInsurance: { currency: "USD", minor: "0" },
    monthlyOtherCharges: { currency: "USD", minor: "20000" },
    totalMonthlyPayment: { currency: "USD", minor: "150000" },
    source,
  };
}

function terms(statementRevision: number, source = "closing disclosure") {
  return {
    mortgageId: "mortgage-1",
    statementRevision,
    accountId: "mortgage-account",
    currency: "USD",
    rateType: "fixed",
    amortization: "fully-amortizing",
    paymentFrequency: "monthly",
    interestConvention: "monthly-note-rate",
    servicingStatus: "current",
    originalPrincipal: { currency: "USD", minor: "25000000" },
    originalTermMonths: 360,
    firstContractualPaymentOn: "2027-04-15",
    annualInterestRatePercent: "6.125",
    monthlyPrincipalAndInterest: { currency: "USD", minor: "100000" },
    extraPrincipalApplication: "principal-only",
    prepaymentPenalty: "none",
    effectiveOn: "2028-03-01",
    source,
  } as const;
}

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-mortgage-terms-"));
  const storage = openStorage({ path: join(directory, "facts.sqlite") });
  storage.createHousehold({ id: "home", name: "Synthetic" });
  storage
    .forHousehold("home")
    .createAccount({
      id: "mortgage-account",
      name: "Mortgage",
      kind: "credit",
      currency: "USD",
      actor,
    });
  const saved = storage.saveSetupDraft({
    householdId: "home",
    expectedRevision: 0,
    draft: draft(),
    actor,
  });
  const plan = storage.completeSetup({
    householdId: "home",
    expectedRevision: saved.revision,
    actor,
  });
  return { directory, storage, plan };
}

test("persists revisioned mortgage terms pinned to the current statement without changing the plan", () => {
  const { directory, storage, plan } = fixture();
  try {
    const before = storage.getHouseholdPlan("home")?.payPeriodPreview;
    storage.saveMortgageStatement({
      householdId: "home",
      requestId: "statement-1",
      expectedRevision: 0,
      statement: statement(plan.setupRevision),
      actor,
    });
    const input = {
      householdId: "home",
      requestId: "terms-1",
      expectedRevision: 0,
      terms: terms(1),
    };
    const first = storage.saveMortgageTerms({ ...input, actor });
    assert.equal(first.revision, 1);
    assert.equal(first.replayed, false);
    assert.equal(storage.saveMortgageTerms({ ...input, actor }).replayed, true);
    assert.equal(storage.listMortgageTerms("home").length, 1);
    assert.deepEqual(
      storage.getHouseholdPlan("home")?.payPeriodPreview,
      before,
    );
    assert.equal(
      storage
        .forHousehold("home")
        .listAuditEvents()
        .filter((event) => event.action === "mortgage-terms.saved").length,
      1,
    );
    storage.saveMortgageStatement({
      householdId: "home",
      requestId: "statement-2",
      expectedRevision: 1,
      statement: statement(plan.setupRevision, "corrected statement"),
      actor,
    });
    assert.equal(storage.saveMortgageTerms({ ...input, actor }).replayed, true);
    assert.throws(
      () =>
        storage.saveMortgageTerms({
          householdId: "home",
          requestId: "terms-stale",
          expectedRevision: 1,
          terms: terms(1, "stale linkage"),
          actor,
        }),
      MortgageTermsStatementConflictError,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("rejects stale term revisions and conflicting receipt actors or payloads", () => {
  const { directory, storage, plan } = fixture();
  try {
    storage.saveMortgageStatement({
      householdId: "home",
      requestId: "statement-1",
      expectedRevision: 0,
      statement: statement(plan.setupRevision),
      actor,
    });
    storage.saveMortgageTerms({
      householdId: "home",
      requestId: "terms-1",
      expectedRevision: 0,
      terms: terms(1),
      actor,
    });
    assert.throws(
      () =>
        storage.saveMortgageTerms({
          householdId: "home",
          requestId: "terms-stale",
          expectedRevision: 0,
          terms: terms(1, "revised source"),
          actor,
        }),
      MortgageTermsRevisionConflictError,
    );
    assert.throws(
      () =>
        storage.saveMortgageTerms({
          householdId: "home",
          requestId: "terms-1",
          expectedRevision: 0,
          terms: terms(1),
          actor: anotherActor,
        }),
      MortgageTermsRequestConflictError,
    );
    assert.throws(
      () =>
        storage.saveMortgageTerms({
          householdId: "home",
          requestId: "terms-1",
          expectedRevision: 0,
          terms: terms(1, "different payload"),
          actor,
        }),
      MortgageTermsRequestConflictError,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
