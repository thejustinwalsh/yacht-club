import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import {
  MortgageStatementPlanRevisionConflictError,
  MortgageStatementRequestConflictError,
  MortgageStatementRevisionConflictError,
  openStorage,
} from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const anotherActor = { issuer: "https://access.example.test", subject: "editor" };
const known = <T>(value: T) => ({ status: "known" as const, value });

function temporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-mortgage-statements-"));
  return { path: join(directory, "ledger.sqlite"), dispose: () => rmSync(directory, { recursive: true, force: true }) };
}

function draft(asOfOn = "2028-03-01"): SetupDraftDto {
  return {
    baseCurrency: known("USD"),
    householdTimeZone: known("America/Detroit"),
    asOfOn: known(asOfOn),
    availableFunds: known({ currency: "USD", minor: "400000" }),
    incomeSources: known([{
      id: "income", label: "Paycheck", schedule: { kind: "fortnightly", anchorOn: "2028-03-02" },
      pay: { mode: "net", takeHome: known({ currency: "USD", minor: "500000" }) },
    }]),
    obligations: known([{
      id: "mortgage-obligation", label: "Mortgage payment", amount: known({ currency: "USD", minor: "150000" }),
      schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } }, nextDueOn: "2028-03-15", essential: true,
    }]),
    emptyObligationsAcknowledged: false,
  };
}

function statement(planSetupRevision: number, overrides: Record<string, unknown> = {}) {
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
    source: "servicer statement",
    ...overrides,
  };
}

function seed(
  storage: ReturnType<typeof openStorage>,
  householdId = "household-a",
  accountKind = "credit",
  accountId = "mortgage-account",
) {
  storage.createHousehold({ id: householdId, name: householdId });
  storage.forHousehold(householdId).createAccount({
    id: accountId, name: "Mortgage", kind: accountKind, currency: "USD", actor,
  });
  const saved = storage.saveSetupDraft({ householdId, expectedRevision: 0, draft: draft(), actor });
  return storage.completeSetup({ householdId, expectedRevision: saved.revision, actor });
}

test("persists latest immutable mortgage statement revisions, replay receipts, and no duplicate budget reservation", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    const plan = seed(storage);
    const before = storage.getHouseholdPlan("household-a")?.payPeriodPreview;
    const changedEscrowStatement = statement(plan.setupRevision, {
      monthlyEscrow: { currency: "USD", minor: "31000" },
      totalMonthlyPayment: { currency: "USD", minor: "151000" },
    });
    const first = storage.saveMortgageStatement({
      householdId: "household-a", requestId: "mortgage-request-1", expectedRevision: 0,
      statement: changedEscrowStatement, actor,
    });
    assert.equal(first.revision, 1);
    assert.equal(first.replayed, false);
    assert.equal(first.statement.totalMonthlyPayment?.minor, "151000");
    assert.equal(storage.saveMortgageStatement({
      householdId: "household-a", requestId: "mortgage-request-1", expectedRevision: 0,
      statement: changedEscrowStatement, actor,
    }).replayed, true);

    const corrected = storage.saveMortgageStatement({
      householdId: "household-a", requestId: "mortgage-request-2", expectedRevision: 1,
      statement: statement(plan.setupRevision, { source: "corrected servicer statement" }), actor,
    });
    assert.equal(corrected.revision, 2);
    assert.equal(storage.listMortgageStatements("household-a").length, 1);
    assert.equal(storage.listMortgageStatements("household-a")[0]?.statement.source, "corrected servicer statement");
    assert.deepEqual(storage.getHouseholdPlan("household-a")?.payPeriodPreview, before);
    assert.equal(
      storage.forHousehold("household-a").listAuditEvents().filter(event => event.action === "mortgage-statement.saved").length,
      2,
    );

    storage.close();
    const reopened = openStorage({ path: temporary.path });
    assert.equal(reopened.listMortgageStatements("household-a")[0]?.revision, 2);
    assert.equal(reopened.listMortgageStatements("household-a")[0]?.statement.annualInterestRatePercent, "6.125");
    reopened.close();
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("requires a credit or retained liability account for a mortgage statement link", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    const plan = seed(storage);
    assert.equal(
      storage.saveMortgageStatement({
        householdId: "household-a",
        requestId: "credit-link",
        expectedRevision: 0,
        statement: statement(plan.setupRevision),
        actor,
      }).statement.accountId,
      "mortgage-account",
    );

    const liabilityAccountId = "mortgage-account-liability";
    const liabilityPlan = seed(
      storage,
      "household-liability",
      "liability",
      liabilityAccountId,
    );
    assert.equal(
      storage.saveMortgageStatement({
        householdId: "household-liability",
        requestId: "liability-link",
        expectedRevision: 0,
        statement: statement(liabilityPlan.setupRevision, {
          accountId: liabilityAccountId,
        }),
        actor,
      }).statement.accountId,
      liabilityAccountId,
    );

    const checkingAccountId = "mortgage-account-checking";
    const checkingPlan = seed(
      storage,
      "household-checking",
      "checking",
      checkingAccountId,
    );
    assert.throws(
      () => storage.saveMortgageStatement({
        householdId: "household-checking",
        requestId: "checking-link",
        expectedRevision: 0,
        statement: statement(checkingPlan.setupRevision, {
          accountId: checkingAccountId,
        }),
        actor,
      }),
      /credit or liability account/,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("rejects stale, foreign, conflicting, and incompatible statement links while valid replay survives a newer plan", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    const plan = seed(storage);
    storage.saveMortgageStatement({
      householdId: "household-a", requestId: "mortgage-request-1", expectedRevision: 0,
      statement: statement(plan.setupRevision), actor,
    });
    assert.throws(
      () => storage.saveMortgageStatement({
        householdId: "household-a", requestId: "mortgage-request-stale", expectedRevision: 0,
        statement: statement(plan.setupRevision, { source: "new source" }), actor,
      }),
      MortgageStatementRevisionConflictError,
    );
    assert.throws(
      () => storage.saveMortgageStatement({
        householdId: "household-a", requestId: "mortgage-request-1", expectedRevision: 0,
        statement: statement(plan.setupRevision), actor: anotherActor,
      }),
      MortgageStatementRequestConflictError,
    );
    assert.throws(
      () => storage.saveMortgageStatement({
        householdId: "household-a", requestId: "mortgage-request-conflict-link", expectedRevision: 0,
        statement: statement(plan.setupRevision, { id: "mortgage-2" }), actor,
      }),
      /already linked/,
    );

    storage.createHousehold({ id: "household-b", name: "B" });
    storage.forHousehold("household-b").createAccount({
      id: "foreign-account", name: "Foreign", kind: "liability", currency: "USD", actor,
    });
    assert.throws(
      () => storage.saveMortgageStatement({
        householdId: "household-a", requestId: "mortgage-request-foreign", expectedRevision: 1,
        statement: statement(plan.setupRevision, { accountId: "foreign-account" }), actor,
      }),
      /account does not belong/,
    );
    const euro = (amount: { currency: string; minor: string }) => ({ ...amount, currency: "EUR" });
    const usdStatement = statement(plan.setupRevision);
    assert.throws(
      () => storage.saveMortgageStatement({
        householdId: "household-a", requestId: "mortgage-request-currency", expectedRevision: 1,
        statement: {
          ...usdStatement,
          principal: euro(usdStatement.principal),
          monthlyPrincipalAndInterest: euro(usdStatement.monthlyPrincipalAndInterest),
          monthlyEscrow: euro(usdStatement.monthlyEscrow),
          monthlyMortgageInsurance: euro(usdStatement.monthlyMortgageInsurance),
          monthlyOtherCharges: euro(usdStatement.monthlyOtherCharges),
          totalMonthlyPayment: euro(usdStatement.totalMonthlyPayment),
        },
        actor,
      }),
      /principal currency must match/,
    );

    const secondDraft = storage.saveSetupDraft({
      householdId: "household-a", expectedRevision: plan.setupRevision, draft: draft("2028-03-02"), actor,
    });
    const secondPlan = storage.completeSetup({ householdId: "household-a", expectedRevision: secondDraft.revision, actor });
    assert.notEqual(secondPlan.setupRevision, plan.setupRevision);
    assert.throws(
      () => storage.saveMortgageStatement({
        householdId: "household-a", requestId: "mortgage-request-old-plan", expectedRevision: 1,
        statement: statement(plan.setupRevision, { source: "old plan source" }), actor,
      }),
      MortgageStatementPlanRevisionConflictError,
    );
    assert.equal(storage.saveMortgageStatement({
      householdId: "household-a", requestId: "mortgage-request-1", expectedRevision: 0,
      statement: statement(plan.setupRevision), actor,
    }).replayed, true);

    storage.createHousehold({ id: "household-c", name: "C" });
    storage.forHousehold("household-c").createAccount({
      id: "mortgage-account-c", name: "Mortgage", kind: "liability", currency: "USD", actor,
    });
    const nonMonthlyDraft: SetupDraftDto = {
      ...draft(),
      obligations: known([{
        id: "mortgage-obligation", label: "Mortgage payment", amount: known({ currency: "USD", minor: "150000" }),
        schedule: { kind: "fortnightly", anchorOn: "2028-03-01" }, nextDueOn: "2028-03-15", essential: true,
      }]),
    };
    const saved = storage.saveSetupDraft({ householdId: "household-c", expectedRevision: 0, draft: nonMonthlyDraft, actor });
    const nonMonthlyPlan = storage.completeSetup({ householdId: "household-c", expectedRevision: saved.revision, actor });
    assert.throws(
      () => storage.saveMortgageStatement({
        householdId: "household-c", requestId: "mortgage-request-nonmonthly", expectedRevision: 0,
        statement: statement(nonMonthlyPlan.setupRevision, { accountId: "mortgage-account-c" }), actor,
      }),
      /requires a monthly linked obligation/,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});
