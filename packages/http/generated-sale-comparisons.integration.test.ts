import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openStorage } from "../storage/index.ts";
import { createInvestmentService } from "../server/investment-service.ts";
import { createTaxAssumptionsService } from "../server/tax-assumptions-service.ts";
import { createGoalPolicyService } from "../server/goal-policy-service.ts";
import { createMortgageService } from "../server/mortgage-service.ts";
import { createSavedInvestmentCoverageService } from "../server/saved-investment-coverage-service.ts";
import { createGeneratedSaleComparisonApplication } from "../server/generated-sale-comparison-application.ts";
import { createGeneratedComparisonHandler } from "./generated-sale-comparisons.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const reader = { issuer, subject: "reader" };
const other = { issuer, subject: "other" };
const origin = "https://yacht.test";

function request(token: string, method: "GET" | "POST", body?: unknown) {
  return new Request(`${origin}/api/investments/comparisons`, {
    method,
    headers: {
      origin,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      cookie: `CF_Authorization=${token}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function json(response: Response): Promise<Record<string, any>> {
  return (await response.json()) as Record<string, any>;
}

function fixture(options: Readonly<{ ruleMet?: boolean }> = {}) {
  const directory = mkdtempSync(join(tmpdir(), "yacht-http-comparison-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  const now = new Date();
  const observedAt = new Date(now.getTime() - 60_000).toISOString();
  const saleOn = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
  storage.createHousehold({ id: "household-a", name: "Synthetic household" });
  storage.bootstrapMembership({
    householdId: "household-a",
    ...owner,
    role: "owner",
    actor: owner,
  });
  storage.bootstrapMembership({
    householdId: "household-a",
    ...reader,
    role: "read-only",
    actor: owner,
  });
  storage.forHousehold("household-a").createAccount({
    id: "account-a",
    name: "Synthetic brokerage",
    kind: "investment",
    currency: "USD",
    actor: owner,
  });
  storage.saveInvestmentLot({
    householdId: "household-a",
    lot: {
      id: "lot-a",
      assetId: "GLD",
      acquiredOn: "2026-01-01",
      quantity: { atoms: "1000", scale: 2 },
      costBasis: { currency: "USD", minor: "1000" },
    },
    actor: owner,
  });
  storage.appendInvestmentQuote({
    householdId: "household-a",
    id: "quote-a",
    quote: {
      assetId: "GLD",
      unitPrice: { currency: "USD", minorAtoms: "20000", scale: 2 },
      observedAt,
      source: "synthetic-market-feed",
      delayed: false,
    },
    actor: owner,
  });
  storage.saveSellRule({
    householdId: "household-a",
    expectedRevision: 0,
    rule: {
      id: "rule-a",
      lotId: "lot-a",
      kind: "price-above",
      threshold: {
        currency: "USD",
        minorAtoms: options.ruleMet === false ? "30000" : "10000",
        scale: 2,
      },
      sellFractionBps: 10_000,
    },
    actor: owner,
  });
  storage.saveTaxLotMetadata({
    householdId: "household-a",
    requestId: "metadata-a",
    expectedRevision: 0,
    metadata: {
      lotId: "lot-a",
      accountId: "account-a",
      source: "Synthetic metadata",
      assetTaxProfile: "taxable-security",
      adjustedCostBasis: { currency: "USD", minor: "1000" },
      holdingPeriodEvidence: {
        eligibleLongTermOn: "2027-01-01",
        policyId: "tax-a",
        policyRevision: 1,
        sourceEvidenceId: "source-a",
      },
    },
    actor: owner,
  });
  storage.saveTaxAssumptions({
    householdId: "household-a",
    requestId: "tax-a",
    expectedRevision: 0,
    assumptions: {
      id: "tax-a",
      effectiveFrom: "2026-01-01",
      effectiveThrough: null,
      status: "approved",
      assetTaxProfile: "taxable-security",
      accountIds: ["account-a"],
      sourceEvidence: [
        {
          id: "source-a",
          title: "Synthetic tax source",
          url: "https://example.test/source",
          retrievedOn: "2026-01-01",
          effectiveFrom: "2026-01-01",
          effectiveThrough: null,
        },
      ],
      components: [
        {
          id: "component-a",
          jurisdiction: "US",
          treatment: "supported",
          sourceEvidenceId: "source-a",
          shortTermRateBps: 1500,
          longTermRateBps: 1000,
        },
      ],
    },
    actor: owner,
  });
  storage.goalPolicies().saveSnapshot({
    householdId: "household-a",
    expectedRevision: 0,
    requestId: "goal-a",
    asOfOn: now.toISOString().slice(0, 10),
    goals: [
      {
        id: "goal-a",
        label: "Synthetic goal",
        target: { currency: "USD", minor: "10000" },
        targetOn: null,
        priority: 1,
        source: "Synthetic",
      },
    ],
    reserves: [],
    coverageInputs: [
      {
        goalId: "goal-a",
        alreadyAllocatedToGoal: { currency: "USD", minor: "0" },
        protectedReserveShortfall: { currency: "USD", minor: "0" },
        allocationSource: "Synthetic",
        reserveSource: "Synthetic",
      },
    ],
    actor: { ...owner, role: "owner" },
  });
  storage.householdStrategy().saveSnapshot({
    householdId: "household-a",
    currency: "USD",
    allocations: [],
    investmentCoverage: {
      mortgageId: "mortgage-a",
      goalId: "goal-a",
      selections: [
        {
          lotId: "lot-a",
          quantity: { kind: "sell-rule", ruleId: "rule-a" },
          taxAssumptionsId: "tax-a",
          fees: { currency: "USD", minor: "0" },
        },
      ],
    },
    expectedRevision: 0,
    requestId: "strategy-coverage",
    actor: { ...owner, role: "owner" },
  });
  const verifier = {
    async authenticate(token: string) {
      if (token === "owner") return owner;
      if (token === "reader") return reader;
      if (token === "other") return other;
      throw new Error("unverified");
    },
  };
  const investments = createInvestmentService({
    verifier,
    store: storage,
    clock: () => new Date().toISOString(),
    maxQuoteAgeSeconds: 900,
  });
  const taxes = createTaxAssumptionsService({ verifier, store: storage });
  const goals = createGoalPolicyService({ verifier, store: storage.goalPolicies() });
  const mortgages = createMortgageService({ verifier, store: storage });
  const coverage = createSavedInvestmentCoverageService({
    verifier,
    storage,
    investments,
    mortgages,
  });
  const application = createGeneratedSaleComparisonApplication({
    verifier,
    storage,
    investments,
    taxes,
    goals,
    coverage,
  });
  const handler = createGeneratedComparisonHandler({
    applicationOrigin: origin,
    householdId: "household-a",
    service: application,
  });
  return { directory, storage, handler, saleOn };
}

test("explicit quantity comparison works when no sell rule fires and readers calculate without saving", async () => {
  const fixtureData = fixture({ ruleMet: false });
  try {
    const input = {
      requestId: "http-explicit-quantity",
      ruleId: null,
      expectedRuleRevision: null,
      saleQuantity: { atoms: "250", scale: 2 },
      quoteId: "quote-a",
      lotId: "lot-a",
      saleOn: fixtureData.saleOn,
      fees: { currency: "USD", minor: "10" },
    };
    const ownerResponse = await fixtureData.handler(request("owner", "POST", input));
    const ownerBody = await json(ownerResponse);
    assert.equal(ownerResponse.status, 200, JSON.stringify(ownerBody));
    assert.equal(ownerBody.comparison.input.ruleId, null);
    assert.deepEqual(ownerBody.comparison.input.saleQuantity, { atoms: "250", scale: 2 });
    assert.equal(ownerBody.comparison.evidence.rule, null);
    assert.deepEqual(ownerBody.result.economics.quantity, { atoms: "250", scale: 2 });
    assert.deepEqual(ownerBody.result.economics.grossProceeds, { currency: "USD", minor: "500" });
    assert.equal(ownerBody.result.savedPolicyParticipation.ruleMatches, null);

    const readerInput = { ...input, requestId: "http-explicit-reader" };
    const readerBody = await json(
      await fixtureData.handler(request("reader", "POST", readerInput)),
    );
    assert.equal(readerBody.comparison, null);
    assert.equal(readerBody.result.estimate.kind, "estimated");
    assert.deepEqual(readerBody.result, ownerBody.result);
    assert.equal(
      (await json(await fixtureData.handler(request("owner", "GET")))).comparisons.length,
      1,
    );
  } finally {
    fixtureData.storage.close();
    rmSync(fixtureData.directory, { recursive: true, force: true });
  }
});

test("HTTP comparison application calculates and persists for owners, replays, and keeps reader evaluations transient", async () => {
  const fixtureData = fixture();
  try {
    const input = {
      requestId: "http-comparison-1",
      ruleId: "rule-a",
      expectedRuleRevision: 1,
      quoteId: "quote-a",
      lotId: "lot-a",
      saleOn: fixtureData.saleOn,
      fees: { currency: "USD", minor: "0" },
    };
    const ownerResponse = await fixtureData.handler(request("owner", "POST", input));
    const ownerBody = await json(ownerResponse);
    assert.equal(ownerResponse.status, 200, JSON.stringify(ownerBody));
    assert.equal(ownerBody.replayed, false);
    assert.equal(ownerBody.comparison.householdId, "household-a");
    assert.equal(ownerBody.result.estimate.kind, "estimated");
    assert.equal(ownerBody.result.savedMortgageCoverage.status, "unavailable");
    assert.equal(ownerBody.result.savedMortgageCoverage.reason, "mortgage-statement-unavailable");
    assert.equal(ownerBody.result.savedMortgageCoverage.netProceeds, null);
    assert.equal(ownerBody.result.savedPolicyParticipation.status, "selected-lot");
    assert.equal(ownerBody.result.savedPolicyParticipation.ruleMatches, true);
    assert.deepEqual(ownerBody.result.savedPolicyParticipation.quantity, {
      kind: "sell-rule",
      ruleId: "rule-a",
    });
    assert.deepEqual(ownerBody.result.economics.grossProceeds, { currency: "USD", minor: "2000" });
    assert.deepEqual(ownerBody.result.economics.allocatedBasis, { currency: "USD", minor: "1000" });
    assert.deepEqual(ownerBody.result.economics.gainAfterFees, { currency: "USD", minor: "1000" });
    assert.deepEqual(ownerBody.result.estimate.totalTax, { currency: "USD", minor: "150" });
    assert.deepEqual(ownerBody.result.estimate.afterTaxProceeds, {
      currency: "USD",
      minor: "1850",
    });
    assert.deepEqual(ownerBody.result.goalComparison.alternatives[0].result, {
      status: "unavailable",
      reason: "mortgage-statement-unavailable",
    });

    const listed = await fixtureData.handler(request("owner", "GET"));
    assert.equal(listed.status, 200);
    assert.equal((await json(listed)).comparisons.length, 1);

    const replayResponse = await fixtureData.handler(request("owner", "POST", input));
    const replayBody = await json(replayResponse);
    assert.equal(replayResponse.status, 200);
    assert.equal(replayBody.replayed, true);
    assert.deepEqual(replayBody.comparison, ownerBody.comparison);

    const readerResponse = await fixtureData.handler(
      request("reader", "POST", { ...input, requestId: "reader-transient" }),
    );
    const readerBody = await json(readerResponse);
    assert.equal(readerResponse.status, 200);
    assert.equal(readerBody.comparison, null);
    assert.equal(readerBody.replayed, false);
    assert.equal(readerBody.result.estimate.kind, "estimated");
    assert.deepEqual(readerBody.result, ownerBody.result);
    const afterReader = await json(await fixtureData.handler(request("owner", "GET")));
    assert.equal(afterReader.comparisons.length, 1);

    assert.equal((await fixtureData.handler(request("other", "GET"))).status, 403);
    assert.equal(
      (await fixtureData.handler(request("other", "POST", { ...input, requestId: "denied" })))
        .status,
      403,
    );
  } finally {
    fixtureData.storage.close();
    rmSync(fixtureData.directory, { recursive: true, force: true });
  }
});
