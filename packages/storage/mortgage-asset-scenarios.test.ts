import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { SetupDraftDto } from "../domain/src/setup.ts";
import {
  MortgageAssetScenarioRequestConflictError,
  MortgageAssetScenarioRevisionConflictError,
  openStorage,
} from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const editor = { issuer: "https://access.example.test", subject: "editor" };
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
        label: "Pay",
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
        label: "Mortgage",
        amount: known({ currency: "USD", minor: "150000" }),
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
        nextDueOn: "2028-03-15",
        essential: true,
      },
    ]),
    emptyObligationsAcknowledged: false,
  };
}
function statement(planSetupRevision: number) {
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
    source: "servicer",
  };
}
function terms() {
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
    originalPrincipal: { currency: "USD", minor: "25000000" },
    originalTermMonths: 360,
    firstContractualPaymentOn: "2027-04-15",
    annualInterestRatePercent: "6.125",
    monthlyPrincipalAndInterest: { currency: "USD", minor: "100000" },
    extraPrincipalApplication: "principal-only",
    prepaymentPenalty: "none",
    effectiveOn: "2028-03-01",
    source: "closing",
  } as const;
}
function setup() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-mortgage-asset-scenarios-"));
  const storage = openStorage({ path: join(directory, "facts.sqlite") });
  storage.createHousehold({ id: "home", name: "Synthetic" });
  storage.forHousehold("home").createAccount({
    id: "mortgage-account",
    name: "Mortgage",
    kind: "liability",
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
  storage.saveMortgageStatement({
    householdId: "home",
    requestId: "statement",
    expectedRevision: 0,
    statement: statement(plan.setupRevision),
    actor,
  });
  storage.saveMortgageTerms({
    householdId: "home",
    requestId: "terms",
    expectedRevision: 0,
    terms: terms(),
    actor,
  });
  storage.saveInvestmentLot({
    householdId: "home",
    requestId: "lot",
    lot: {
      id: "lot-1",
      assetId: "GLD",
      acquiredOn: "2028-01-15",
      quantity: { atoms: "125000", scale: 3 },
      costBasis: { currency: "USD", minor: "210000" },
    },
    actor,
  });
  storage.appendInvestmentQuote({
    householdId: "home",
    requestId: "quote",
    id: "quote-1",
    quote: {
      assetId: "GLD",
      unitPrice: { currency: "USD", minorAtoms: "250000", scale: 2 },
      observedAt: "2028-03-01T12:00:00Z",
      source: "synthetic",
      delayed: true,
    },
    actor,
  });
  return {
    storage,
    dispose: () => {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
function input(expectedRevision = 0, requestId = "scenario-1") {
  return {
    householdId: "home",
    requestId,
    expectedRevision,
    scenario: {
      id: "bridge",
      name: "Bridge",
      mortgageId: "mortgage-1",
      statementRevision: 1,
      termsRevision: 1,
      extraMonthlyPrincipal: { currency: "USD", minor: "10000" },
      startsOn: "2028-01-01",
      endsOn: "2029-01-01",
      selectedLots: [
        {
          lotId: "lot-1",
          quoteId: "quote-1",
          fees: { currency: "USD", minor: "25" },
          taxAssumptionId: null,
          taxAssumptionRevision: null,
        },
      ],
      contributions: [
        {
          id: "contribution-1",
          date: "2028-06-01",
          amount: { currency: "USD", minor: "10000" },
        },
      ],
    },
  };
}

test("persists revisions, reopens, and replays before current revision checks", () => {
  const fixture = setup();
  try {
    const store = fixture.storage.mortgageAssetScenarios();
    const first = store.saveMortgageAssetScenario({ ...input(), actor });
    assert.equal(first.record.revision, 1);
    const second = store.saveMortgageAssetScenario({
      ...input(1, "scenario-2"),
      scenario: { ...input().scenario, name: "Bridge updated" },
      actor,
    });
    assert.equal(second.record.revision, 2);
    assert.equal(store.saveMortgageAssetScenario({ ...input(0), actor }).replayed, true);
    assert.throws(
      () => store.saveMortgageAssetScenario({ ...input(0, "stale"), actor }),
      MortgageAssetScenarioRevisionConflictError,
    );
    assert.throws(
      () => store.saveMortgageAssetScenario({ ...input(), actor: editor }),
      MortgageAssetScenarioRequestConflictError,
    );
    assert.equal(store.listMortgageAssetScenarioRevisions("home", "bridge").length, 2);
    fixture.storage.close();
    const reopened = openStorage({ path: fixture.storage.path });
    assert.equal(
      reopened.mortgageAssetScenarios().listMortgageAssetScenarios("home")[0]?.revision,
      2,
    );
    reopened.close();
  } finally {
    try {
      fixture.storage.close();
    } catch {}
    fixture.dispose();
  }
});

test("rejects references from another household", () => {
  const fixture = setup();
  try {
    fixture.storage.createHousehold({ id: "other", name: "Other" });
    fixture.storage.forHousehold("other").createAccount({
      id: "other-mortgage",
      name: "Other",
      kind: "liability",
      currency: "USD",
      actor,
    });

    fixture.storage.saveInvestmentLot({
      householdId: "other",
      requestId: "foreign-lot-request",
      lot: {
        id: "foreign-lot",
        assetId: "GLD",
        acquiredOn: "2028-01-15",
        quantity: { atoms: "125000", scale: 3 },
        costBasis: { currency: "USD", minor: "210000" },
      },
      actor,
    });
    fixture.storage.appendInvestmentQuote({
      householdId: "other",
      requestId: "foreign-quote-request",
      id: "foreign-quote",
      quote: {
        assetId: "GLD",
        unitPrice: { currency: "USD", minorAtoms: "250000", scale: 2 },
        observedAt: "2028-03-01T12:00:00Z",
        source: "synthetic",
        delayed: true,
      },
      actor,
    });

    assert.throws(
      () =>
        fixture.storage.mortgageAssetScenarios().saveMortgageAssetScenario({
          ...input(),
          scenario: {
            ...input().scenario,
            selectedLots: [{ ...input().scenario.selectedLots[0]!, lotId: "foreign-lot" }],
          },
          actor,
        }),
      /lot/,
    );
    assert.throws(
      () =>
        fixture.storage.mortgageAssetScenarios().saveMortgageAssetScenario({
          ...input(),
          requestId: "foreign-quote-scenario",
          scenario: {
            ...input().scenario,
            selectedLots: [
              {
                ...input().scenario.selectedLots[0]!,
                quoteId: "foreign-quote",
              },
            ],
          },
          actor,
        }),
      /quote/,
    );
  } finally {
    fixture.dispose();
  }
});

test("rolls back the revision and request receipt when audit validation fails", () => {
  const fixture = setup();
  try {
    const store = fixture.storage.mortgageAssetScenarios();
    assert.throws(
      () =>
        store.saveMortgageAssetScenario({
          ...input(),
          actor: { issuer: "", subject: "owner" },
        }),
      /Audit actor issuer is required/,
    );
    assert.deepEqual(store.listMortgageAssetScenarios("home"), []);
    assert.deepEqual(store.listMortgageAssetScenarioRevisions("home", "bridge"), []);

    const saved = store.saveMortgageAssetScenario({ ...input(), actor });
    assert.equal(saved.record.revision, 1);
    assert.equal(saved.replayed, false);
  } finally {
    fixture.dispose();
  }
});

test("replays legacy receipts with omitted metadata pins as explicit unknown", () => {
  const fixture = setup();
  try {
    const store = fixture.storage.mortgageAssetScenarios();
    store.saveMortgageAssetScenario({ ...input(), actor });
    const db = new DatabaseSync(fixture.storage.path);
    try {
      db.exec(`UPDATE mortgage_asset_scenario_requests
        SET payload_json = json_remove(payload_json, '$.scenario.selectedLots[0].metadataRevision');
        UPDATE mortgage_asset_scenario_revisions
        SET scenario_json = json_remove(scenario_json, '$.selectedLots[0].metadataRevision');`);
    } finally {
      db.close();
    }
    const replay = store.saveMortgageAssetScenario({ ...input(), actor });
    assert.equal(replay.replayed, true);
    assert.equal(replay.record.scenario.selectedLots[0]?.metadataRevision, null);
    assert.equal(store.listMortgageAssetScenarioRevisions("home", "bridge").length, 1);
  } finally {
    fixture.dispose();
  }
});
