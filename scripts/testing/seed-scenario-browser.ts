import { nextScheduledDateAfter } from "../../packages/domain/src/schedules.ts";
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { basename, join } from "node:path";

import { openStorage } from "../../packages/storage/index.ts";

const fixtureDirectory = process.env.YACHT_TEST_FIXTURE_DIR;
const issuer = process.env.YACHT_ACCESS_ISSUER ?? process.env.YACHT_TEST_ACCESS_ISSUER;
const subject = process.env.YACHT_TEST_OWNER_SUBJECT;
const householdId = "synthetic-household";
assert.ok(fixtureDirectory, "YACHT_TEST_FIXTURE_DIR is required.");
assert.ok(issuer, "YACHT_ACCESS_ISSUER is required.");
assert.ok(subject, "YACHT_TEST_OWNER_SUBJECT is required.");
const root = realpathSync(fixtureDirectory);
assert.match(basename(root), /^yacht-club-auth-test\.[A-Za-z0-9]+$/);
const issuerUrl = new URL(issuer);
assert.equal(issuerUrl.protocol, "https:");
assert.ok(issuerUrl.hostname.endsWith(".localhost"));

const actor = { issuer, subject } as const;
const storage = openStorage({ path: join(root, "household.sqlite") });
const usd = (minor: string) => ({ currency: "USD", minor });

function ensureAccount(id: string, name: string, kind: string) {
  const existing = storage.forHousehold(householdId).getAccount(id);
  if (existing) {
    assert.deepEqual(
      { name: existing.name, kind: existing.kind, currency: existing.currency },
      { name, kind, currency: "USD" },
      `Existing synthetic account ${id} has an unexpected immutable payload.`,
    );
    return existing;
  }
  return storage.forHousehold(householdId).createAccount({
    id,
    name,
    kind,
    currency: "USD",
    actor,
  });
}

try {
  assert.equal(
    storage.getMembership({ householdId, ...actor })?.role,
    "owner",
    "The synthetic owner must own synthetic-household.",
  );
  const plan = storage.getHouseholdPlan(householdId);
  assert.ok(plan, "The synthetic household must have an existing completed plan.");
  assert.equal(plan.sourceDraft.asOfOn.status, "known");
  assert.equal(plan.sourceDraft.obligations.status, "known");
  const asOfOn = plan.sourceDraft.asOfOn.value;
  const obligation = plan.sourceDraft.obligations.value.find(
    (candidate) => candidate.amount.status === "known" && candidate.schedule.kind === "monthly",
  );
  assert.ok(
    obligation && obligation.amount.status === "known",
    "A known monthly obligation is required.",
  );
  assert.equal(obligation.schedule.kind, "monthly");
  const monthlyPayment = BigInt(obligation.amount.value.minor);
  assert.ok(monthlyPayment > 0n, "The synthetic obligation must be positive.");
  const firstPaymentOn = nextScheduledDateAfter(obligation.schedule, asOfOn);
  assert.ok(firstPaymentOn, "The linked monthly obligation must have a next payment date.");
  const originalPrincipal = (monthlyPayment * 120n).toString();
  const openingAssets = ((BigInt(originalPrincipal) * 3n) / 5n).toString();
  const existingStatements = storage.listMortgageStatements(householdId);
  const existingTermsForHousehold = storage.listMortgageTerms(householdId);
  const linkedStatement =
    existingStatements.find(
      (entry) =>
        entry.statement.obligationId === obligation.id &&
        existingTermsForHousehold.some((terms) => terms.terms.mortgageId === entry.statement.id),
    ) ?? existingStatements.find((entry) => entry.statement.obligationId === obligation.id);
  const mortgageId = linkedStatement?.statement.id ?? "scenario-mortgage";
  const mortgageAccount = linkedStatement
    ? storage.forHousehold(householdId).getAccount(linkedStatement.statement.accountId)
    : ensureAccount("scenario-mortgage-account", "Scenario mortgage", "credit");
  assert.ok(mortgageAccount, "The linked mortgage account must exist.");
  const statement = {
    id: mortgageId,
    accountId: mortgageAccount.id,
    obligationId: obligation.id,
    planSetupRevision: plan.setupRevision,
    principal: usd(originalPrincipal),
    asOfOn,
    nextPaymentOn: firstPaymentOn,
    annualInterestRatePercent: "0",
    monthlyPrincipalAndInterest: usd(monthlyPayment.toString()),
    monthlyEscrow: usd("0"),
    monthlyMortgageInsurance: usd("0"),
    monthlyOtherCharges: usd("0"),
    totalMonthlyPayment: usd(monthlyPayment.toString()),
    source: "Synthetic scenario browser fixture",
  } as const;
  let existingStatement = existingStatements.find((entry) => entry.statement.id === mortgageId);
  if (!existingStatement) {
    storage.saveMortgageStatement({
      householdId,
      requestId: "scenario-mortgage-statement-v1",
      expectedRevision: 0,
      statement,
      actor,
    });
    existingStatement = storage
      .listMortgageStatements(householdId)
      .find((entry) => entry.statement.id === mortgageId);
  } else if (JSON.stringify(existingStatement.statement) !== JSON.stringify(statement)) {
    storage.saveMortgageStatement({
      householdId,
      requestId: `scenario-mortgage-statement-v${existingStatement.revision + 1}`,
      expectedRevision: existingStatement.revision,
      statement,
      actor,
    });
    existingStatement = storage
      .listMortgageStatements(householdId)
      .find((entry) => entry.statement.id === mortgageId);
  }
  assert.ok(existingStatement, "The synthetic mortgage statement must persist.");

  const terms = {
    mortgageId,
    statementRevision: existingStatement.revision,
    accountId: mortgageAccount.id,
    currency: "USD",
    rateType: "fixed" as const,
    amortization: "fully-amortizing" as const,
    paymentFrequency: "monthly" as const,
    interestConvention: "monthly-note-rate" as const,
    servicingStatus: "current" as const,
    originalPrincipal: usd(originalPrincipal),
    originalTermMonths: 120,
    firstContractualPaymentOn: firstPaymentOn,
    annualInterestRatePercent: "0",
    monthlyPrincipalAndInterest: usd(monthlyPayment.toString()),
    extraPrincipalApplication: "principal-only" as const,
    prepaymentPenalty: "none" as const,
    effectiveOn: asOfOn,
    source: "Synthetic scenario browser fixture",
  } as const;
  let existingTerms = storage
    .listMortgageTerms(householdId)
    .find((entry) => entry.terms.mortgageId === mortgageId);
  if (!existingTerms) {
    storage.saveMortgageTerms({
      householdId,
      requestId: "scenario-mortgage-terms-v1",
      expectedRevision: 0,
      terms,
      actor,
    });
    existingTerms = storage
      .listMortgageTerms(householdId)
      .find((entry) => entry.terms.mortgageId === mortgageId);
  } else if (JSON.stringify(existingTerms.terms) !== JSON.stringify(terms)) {
    storage.saveMortgageTerms({
      householdId,
      requestId: `scenario-mortgage-terms-v${existingTerms.revision + 1}`,
      expectedRevision: existingTerms.revision,
      terms,
      actor,
    });
    existingTerms = storage
      .listMortgageTerms(householdId)
      .find((entry) => entry.terms.mortgageId === mortgageId);
  }
  assert.ok(existingTerms, "The synthetic mortgage terms must persist.");

  const investmentAccount = ensureAccount(
    "scenario-investment-account",
    "Scenario investments",
    "investment",
  );
  const lotId = "scenario-asset-lot";
  if (!storage.getInvestmentBook(householdId).lots.some(({ lot }) => lot.id === lotId)) {
    storage.saveInvestmentLot({
      householdId,
      requestId: "scenario-asset-lot-v1",
      actor,
      lot: {
        id: lotId,
        assetId: "SCENARIO-FUND",
        acquiredOn: asOfOn,
        quantity: { atoms: "100", scale: 0 },
        costBasis: usd(openingAssets),
      },
    });
  }
  const observedAt = new Date().toISOString();
  const book = storage.getInvestmentBook(householdId);
  const recentQuote = book.quotes
    .filter((entry) => entry.quote.assetId === "SCENARIO-FUND")
    .sort((a, b) => b.quote.observedAt.localeCompare(a.quote.observedAt))[0];
  const quoteFresh =
    recentQuote && Date.parse(observedAt) - Date.parse(recentQuote.quote.observedAt) < 5 * 60_000;
  const quoteId = quoteFresh ? recentQuote.id : `scenario-asset-quote-${Date.now()}`;
  // Append observations; saved scenarios keep their original, possibly stale pin.
  if (!quoteFresh) {
    storage.appendInvestmentQuote({
      householdId,
      id: quoteId,
      requestId: quoteId,
      actor,
      quote: {
        assetId: "SCENARIO-FUND",
        unitPrice: { currency: "USD", minorAtoms: openingAssets, scale: 2 },
        observedAt,
        source: "Synthetic scenario browser observation",
        delayed: false,
      },
    });
  }

  const taxId = "scenario-tax-policy";
  const metadata = {
    lotId,
    accountId: investmentAccount.id,
    assetTaxProfile: "taxable-security" as const,
    adjustedCostBasis: usd(openingAssets),
    source: "Synthetic scenario browser fixture",
    holdingPeriodEvidence: {
      eligibleLongTermOn: asOfOn,
      policyId: taxId,
      policyRevision: 1,
      sourceEvidenceId: "scenario-tax-source",
    },
  } as const;
  const existingMetadata = storage
    .listTaxLotMetadata(householdId)
    .find((entry) => entry.metadata.lotId === lotId);
  if (existingMetadata) assert.deepEqual(existingMetadata.metadata, metadata);
  else
    storage.saveTaxLotMetadata({
      householdId,
      requestId: "scenario-tax-metadata-v1",
      expectedRevision: 0,
      metadata,
      actor,
    });

  const assumptions = {
    id: taxId,
    effectiveFrom: asOfOn,
    effectiveThrough: null,
    status: "approved" as const,
    assetTaxProfile: "taxable-security" as const,
    accountIds: [investmentAccount.id],
    sourceEvidence: [
      {
        id: "scenario-tax-source",
        title: "Synthetic scenario tax policy",
        url: "https://example.com/synthetic-scenario-tax-policy",
        retrievedOn: asOfOn,
        effectiveFrom: asOfOn,
        effectiveThrough: null,
      },
    ],
    components: [
      {
        id: "synthetic-zero-rate",
        jurisdiction: "Synthetic",
        treatment: "supported" as const,
        sourceEvidenceId: "scenario-tax-source",
        shortTermRateBps: 0,
        longTermRateBps: 0,
      },
    ],
  } as const;
  const existingAssumptions = storage
    .listTaxAssumptions(householdId)
    .find(({ assumptions: value }) => value.id === taxId);
  if (existingAssumptions) assert.deepEqual(existingAssumptions.assumptions, assumptions);
  else
    storage.saveTaxAssumptions({
      householdId,
      requestId: "scenario-tax-policy-v1",
      expectedRevision: 0,
      assumptions,
      actor,
    });

  console.log(JSON.stringify({ householdId, mortgageId, lotId, quoteId, taxId }));
} finally {
  storage.close();
}
