import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { basename } from "node:path";

import { openStorage, type Account } from "../../packages/storage/index.ts";
import { createPaycheckReviewService } from "../../packages/server/paycheck-review-service.ts";

const householdId = process.env.YACHT_DEMO_HOUSEHOLD_ID ?? "synthetic-household";
const databasePath = process.env.YACHT_DATABASE_PATH ?? process.argv[2];
const issuer = process.env.YACHT_ACCESS_ISSUER;
const confirmation = process.env.YACHT_DEMO_SEED_CONFIRM;

assert.equal(
  householdId,
  "synthetic-household",
  "This seed only permits the dedicated synthetic household.",
);
assert.equal(
  confirmation,
  "synthetic-household",
  "Set YACHT_DEMO_SEED_CONFIRM=synthetic-household to authorize the synthetic seed.",
);
assert.ok(databasePath, "Set YACHT_DATABASE_PATH or pass the SQLite path as argv[2].");
const resolvedDatabasePath = realpathSync(databasePath);
assert.ok(
  basename(resolvedDatabasePath) === "household.sqlite",
  "The seed requires a household.sqlite database path.",
);
assert.ok(issuer, "YACHT_ACCESS_ISSUER is required for the audit actor.");
const actor = { issuer, subject: "synthetic-owner" } as const;
assert.equal(new URL(issuer).protocol, "https:");
assert.ok(new URL(issuer).hostname.endsWith(".localhost"));

const known = <T>(value: T) => ({ status: "known" as const, value });
const storage = openStorage({ path: resolvedDatabasePath });

function account(
  id: string,
  name: string,
  kind: string,
  currency = "USD",
): Account {
  const existing = storage.getHousehold(householdId);
  assert.ok(existing, "The synthetic household must already exist; refusing to create a household.");
  const found = storage.forHousehold(householdId).getAccount(id);
  if (found) {
    assert.deepEqual(
      { name: found.name, kind: found.kind, currency: found.currency },
      { name, kind, currency },
      `Stable demo account ${id} has an unexpected immutable payload.`,
    );
    return found;
  }
  return storage.forHousehold(householdId).createAccount({
    id,
    name,
    kind,
    currency,
    actor,
  });
}

try {
  assert.equal(
    storage.getMembership({ householdId, issuer: actor.issuer, subject: actor.subject })?.role,
    "owner",
    "The synthetic seed requires the synthetic owner membership.",
  );
  const checking = account("demo-checking", "Demo checking", "checking");
  const savings = account("demo-savings", "Demo savings", "savings");
  const mortgage = account("demo-mortgage", "Demo mortgage", "credit");
  account("demo-investments", "Demo investments", "investment");

  let plan = storage.getHouseholdPlan(householdId);
  if (!plan) {
    const saved = storage.saveSetupDraft({
      householdId,
      expectedRevision: 0,
      actor,
      requestId: "demo-setup-v1",
      draft: {
        baseCurrency: known("USD"),
        householdTimeZone: known("America/Detroit"),
        asOfOn: known("2026-09-30"),
        availableFunds: known({ currency: "USD", minor: "325000" }),
        incomeSources: known([
          {
            id: "demo-paycheck",
            label: "Demo paycheck",
            schedule: { kind: "fortnightly", anchorOn: "2026-09-25" },
            pay: { mode: "net", takeHome: known({ currency: "USD", minor: "358000" }) },
          },
        ]),
        obligations: known([
          {
            id: "demo-mortgage-obligation",
            label: "Demo mortgage",
            amount: known({ currency: "USD", minor: "194000" }),
            essential: true,
            schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
            nextDueOn: "2026-10-01",
          },
        ]),
        emptyObligationsAcknowledged: false,
      },
    });
    plan = storage.completeSetup({ householdId, expectedRevision: saved.revision, actor });
  }

  const imported = storage.importLedger({
    householdId,
    actor,
    requestId: "demo-ledger-v1",
    transactions: [
      {
        sourceId: "demo-paycheck-2026-09-25",
        accountId: checking.id,
        postedAt: "2026-09-25T13:00:00Z",
        amount: { currency: "USD", minor: "358000" },
        status: "posted",
        classification: "paycheck",
      },
      {
        sourceId: "demo-groceries-2026-09-26",
        accountId: checking.id,
        postedAt: "2026-09-26T17:30:00Z",
        amount: { currency: "USD", minor: "-8600" },
        status: "posted",
        classification: "purchase",
      },
      {
        sourceId: "demo-savings-transfer-out-2026-09-27",
        accountId: checking.id,
        postedAt: "2026-09-27T15:00:00Z",
        amount: { currency: "USD", minor: "-50000" },
        status: "posted",
        classification: "transfer",
      },
      {
        sourceId: "demo-savings-transfer-in-2026-09-27",
        accountId: savings.id,
        postedAt: "2026-09-27T15:00:00Z",
        amount: { currency: "USD", minor: "50000" },
        status: "posted",
        classification: "transfer",
      },
    ],
    pairs: [
      {
        id: "demo-savings-transfer-2026-09-27",
        kind: "transfer",
        debitSourceId: "demo-savings-transfer-out-2026-09-27",
        creditSourceId: "demo-savings-transfer-in-2026-09-27",
      },
    ],
  });

  const paycheckSourceId = "demo-paycheck-2026-09-25";
  const planIncome = plan.sourceDraft.incomeSources.status === "known"
    ? plan.sourceDraft.incomeSources.value[0]
    : undefined;
  const existingReview = storage
    .listPaycheckReviews(householdId)
    .find((item) => item.sourceId === paycheckSourceId);
  if (planIncome && existingReview?.review.status !== "completed") {
    const paycheckService = createPaycheckReviewService({
      verifier: { authenticate: async (token) => {
        assert.equal(token, "demo-owner");
        return actor;
      } },
      store: storage,
    });
    const pending = storage.listPendingPaycheckReviewInbox(householdId)
      .find((item) => item.sourceId === paycheckSourceId);
    const configured = await paycheckService.configure({
      accessToken: "demo-owner",
      householdId,
      sourceId: paycheckSourceId,
      sourceIncomeId: planIncome.id,
      savingsAllocation: known({ currency: "USD", minor: "50000" }),
      expectedPlanRevision: plan.setupRevision,
      expectedInboxRevision: pending?.revision ?? existingReview?.inboxRevision ?? 1,
      expectedReviewRevision: existingReview?.review.revision ?? null,
      requestId: "demo-paycheck-review-v1",
    });
    const review = configured.reviews.find((item) => item.sourceId === paycheckSourceId);
    if (review && review.review.status !== "completed") {
      await paycheckService.complete({
        accessToken: "demo-owner",
        householdId,
        reviewId: review.review.id,
        expectedPlanRevision: plan.setupRevision,
        expectedReviewRevision: review.review.revision,
        proposalId: "demo-paycheck-proposal-v1",
        proposalVersion: 1,
        requestId: "demo-paycheck-completion-v1",
      });
    }
  }

  const existingMortgages = storage.listMortgageStatements(householdId);
  if (existingMortgages.length === 0) {
    const obligationId = plan.sourceDraft.obligations.status === "known"
      ? plan.sourceDraft.obligations.value.find(
          (obligation) => obligation.amount.status === "known" && obligation.amount.value.minor === "194000",
        )?.id
      : undefined;
    if (obligationId) {
      storage.saveMortgageStatement({
        householdId,
        requestId: "demo-mortgage-statement-v1",
        expectedRevision: 0,
        actor,
        statement: {
          id: "demo-mortgage-statement",
          accountId: mortgage.id,
          obligationId,
          planSetupRevision: plan.setupRevision,
          principal: { currency: "USD", minor: "18650000" },
          asOfOn: "2026-09-30",
          nextPaymentOn: "2026-10-01",
          annualInterestRatePercent: "6.125",
          monthlyPrincipalAndInterest: { currency: "USD", minor: "145000" },
          monthlyEscrow: { currency: "USD", minor: "39000" },
          monthlyMortgageInsurance: { currency: "USD", minor: "0" },
          monthlyOtherCharges: { currency: "USD", minor: "10000" },
          totalMonthlyPayment: { currency: "USD", minor: "194000" },
          source: "Synthetic demo servicer statement",
        },
      });
    }
  }

  if (!storage.getInvestmentBook(householdId).lots.some(({ lot }) => lot.id === "demo-investment-lot")) {
    storage.saveInvestmentLot({
      householdId,
      requestId: "demo-investment-lot-v1",
      actor,
      lot: {
        id: "demo-investment-lot",
        assetId: "DEMO-FUND",
        acquiredOn: "2026-01-15",
        quantity: { atoms: "12", scale: 0 },
        costBasis: { currency: "USD", minor: "120000" },
      },
    });
  }
  const demoQuotes = storage
    .getInvestmentBook(householdId)
    .quotes.filter(({ quote }) => quote.assetId === "DEMO-FUND");
  if (!demoQuotes.some(({ quote }) => quote.unitPrice.minorAtoms === "1500000" && quote.unitPrice.scale === 2)) {
    storage.appendInvestmentQuote({
      householdId,
      id: "demo-investment-quote-2026-09-29-corrected",
      requestId: "demo-investment-quote-v2",
      actor,
      quote: {
        assetId: "DEMO-FUND",
        unitPrice: { currency: "USD", minorAtoms: "1500000", scale: 2 },
        observedAt: "2026-09-29T14:00:00Z",
        source: "Synthetic manual observation (corrected scale)",
        delayed: true,
      },
    });
  }
  const investmentBook = storage.getInvestmentBook(householdId);
  const demoRules = investmentBook.rules.filter(({ rule }) => rule.lotId === "demo-investment-lot");
  if (demoRules.length === 0) {
    storage.saveSellRule({
      householdId,
      requestId: "demo-investment-rule-v1",
      expectedRevision: 0,
      actor,
      rule: {
        id: "demo-investment-rule",
        lotId: "demo-investment-lot",
        kind: "cost-basis-multiple",
        multipleBps: 20_000,
        sellFractionBps: 2_500,
      },
    });
  }

  console.log(JSON.stringify({ householdId, setupRevision: plan.setupRevision, imported }, null, 2));
} finally {
  storage.close();
}
