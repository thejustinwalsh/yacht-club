import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { calculateLotSaleEconomics } from "../domain/src/lot-sale-economics.ts";
import type {
  GeneratedSaleComparisonEvidence,
  GeneratedSaleComparisonResult,
} from "../domain/src/generated-sale-comparison.ts";
import { openStorage } from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const lot = {
  id: "lot-a",
  assetId: "GLD",
  acquiredOn: "2026-01-01",
  quantity: { atoms: "1000", scale: 2 },
  costBasis: { currency: "USD", minor: "50000" },
} as const;
const rule = {
  id: "rule-a",
  lotId: "lot-a",
  kind: "price-above" as const,
  threshold: { currency: "USD", minorAtoms: "10000", scale: 2 },
  sellFractionBps: 10000,
} as const;
const quote = {
  assetId: "GLD",
  unitPrice: { currency: "USD", minorAtoms: "20000", scale: 2 },
  observedAt: new Date(Date.now() - 1000).toISOString(),
  source: "synthetic",
  delayed: true,
} as const;

test("facade fences source evidence, replays after edits, rolls back audit failure, and reopens history", () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-comparison-integration-"));
  const path = join(dir, "ledger.sqlite");
  const storage = openStorage({ path });
  try {
    storage.createHousehold({ id: "household-a", name: "Synthetic" });
    storage.forHousehold("household-a").createAccount({
      id: "account-a",
      name: "Synthetic brokerage",
      kind: "investment",
      currency: "USD",
      actor,
    });
    storage.saveInvestmentLot({ householdId: "household-a", lot, actor });
    storage.appendInvestmentQuote({ householdId: "household-a", id: "quote-a", quote, actor });
    storage.saveSellRule({ householdId: "household-a", rule, expectedRevision: 0, actor });
    storage.saveTaxLotMetadata({
      householdId: "household-a",
      requestId: "metadata-a",
      expectedRevision: 0,
      metadata: {
        lotId: "lot-a",
        accountId: "account-a",
        source: "Synthetic metadata",
        assetTaxProfile: "taxable-security",
        adjustedCostBasis: { currency: "USD", minor: "50000" },
        holdingPeriodEvidence: null,
      },
      actor,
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
            title: "Synthetic",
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
            treatment: "not-applicable",
            sourceEvidenceId: "source-a",
            shortTermRateBps: null,
            longTermRateBps: null,
          },
        ],
      },
      actor,
    });
    const goal = {
      householdId: "household-a",
      revision: 1,
      asOfOn: "2026-09-30",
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
    } as const;
    const policy = storage.goalPolicies();
    policy.saveSnapshot({
      householdId: "household-a",
      expectedRevision: 0,
      requestId: "goal-a",
      asOfOn: goal.asOfOn,
      goals: goal.goals,
      reserves: goal.reserves,
      coverageInputs: goal.coverageInputs,
      actor: { ...actor, role: "owner" },
    });
    const savedCoveragePolicy = {
      mortgageId: "mortgage-a",
      goalId: "goal-a",
      selections: [
        {
          lotId: "lot-a",
          quantity: { kind: "sell-rule" as const, ruleId: "rule-a" },
          taxAssumptionsId: "tax-a",
          fees: { currency: "USD", minor: "0" },
        },
      ],
    };
    storage.householdStrategy().saveSnapshot({
      householdId: "household-a",
      currency: "USD",
      allocations: [],
      investmentCoverage: savedCoveragePolicy,
      expectedRevision: 0,
      requestId: "strategy-a",
      actor: { ...actor, role: "owner" },
      createdAt: "2026-09-30T12:00:00.000Z",
    });
    const coverageEvidenceEntry = {
      lotId: "lot-a",
      status: "unavailable" as const,
      reason: "tax-assumptions-mismatch",
      quantity: null,
      economics: null,
      tax: null,
      provenance: {
        quoteId: "quote-a",
        quoteObservedAt: quote.observedAt,
        metadataRevision: 1,
        taxAssumptionsId: "tax-a",
        taxAssumptionsRevision: 1,
        ruleId: null,
        ruleRevision: null,
      },
    };
    const evidence: GeneratedSaleComparisonEvidence = {
      rule,
      quote,
      lot,
      tax: {
        id: "tax-a",
        effectiveFrom: "2026-01-01",
        effectiveThrough: null,
        status: "approved",
        assetTaxProfile: "taxable-security",
        accountIds: ["account-a"],
        sourceEvidence: [
          {
            id: "source-a",
            title: "Synthetic",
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
            treatment: "not-applicable",
            sourceEvidenceId: "source-a",
            shortTermRateBps: null,
            longTermRateBps: null,
          },
        ],
      },
      taxLotMetadata: {
        lotId: "lot-a",
        accountId: "account-a",
        source: "Synthetic metadata",
        assetTaxProfile: "taxable-security",
        adjustedCostBasis: { currency: "USD", minor: "50000" },
        holdingPeriodEvidence: null,
      },
      metadataRevision: 1,
      assumptionsRevision: 1,
      evaluatedAt: "2026-09-30T12:00:00.000Z",
      goal,
      savedMortgageCoverage: {
        strategyRevision: 1,
        policy: savedCoveragePolicy,
        mortgage: null,
        goalRevision: 1,
        evaluatedAt: new Date(Date.now() + 10_000).toISOString(),
        saleOn: "2026-09-30",
        entries: [coverageEvidenceEntry],
      },
    };
    const economics = calculateLotSaleEconomics({
      lotId: "lot-a",
      lotQuantity: lot.quantity,
      saleQuantity: lot.quantity,
      basis: lot.costBasis,
      unitPrice: quote.unitPrice,
      fees: { currency: "USD", minor: "0" },
    });
    const result = {
      estimate: { kind: "blocked", reasons: ["missing-assumptions"] },
      economics,
      goalComparison: null,
      savedMortgageCoverage: {
        status: "unavailable",
        reason: "mortgage-statement-unavailable",
        grossProceeds: null,
        fees: null,
        totalTax: null,
        netProceeds: null,
        coverage: null,
      },
      savedPolicyParticipation: {
        status: "selected-lot",
        quantity: { kind: "sell-rule", ruleId: "rule-a" },
        ruleMatches: true,
      },
    } as GeneratedSaleComparisonResult;
    const input = {
      householdId: "household-a",
      requestId: "comparison-a",
      ruleId: "rule-a",
      expectedRuleRevision: 1,
      quoteId: "quote-a",
      lotId: "lot-a",
      saleOn: "2026-09-30",
      fees: { currency: "USD", minor: "0" },
    } as const;
    const store = storage.generatedSaleComparisons();
    const first = store.record({
      input,
      actor,
      evidence,
      result,
      recordedAt: "2026-09-30T12:00:00.000Z",
      calculationVersion: "sale-v1",
    });
    const explicitInput = {
      householdId: "household-a",
      requestId: "comparison-explicit",
      ruleId: null,
      expectedRuleRevision: null,
      saleQuantity: { atoms: "250", scale: 2 },
      quoteId: "quote-a",
      lotId: "lot-a",
      saleOn: "2026-09-30",
      fees: { currency: "USD", minor: "0" },
    } as const;
    const explicitEvidence = { ...evidence, rule: null };
    const explicitEconomics = calculateLotSaleEconomics({
      lotId: "lot-a",
      lotQuantity: lot.quantity,
      saleQuantity: explicitInput.saleQuantity,
      basis: lot.costBasis,
      unitPrice: quote.unitPrice,
      fees: explicitInput.fees,
    });
    const explicit = store.record({
      input: explicitInput,
      actor,
      evidence: explicitEvidence,
      result: {
        ...result,
        economics: explicitEconomics,
        savedPolicyParticipation: {
          status: "selected-lot",
          quantity: null,
          ruleMatches: null,
        },
      },
      recordedAt: "2026-09-30T12:00:30.000Z",
      calculationVersion: "sale-v1",
    });
    assert.equal(explicit.replayed, false);
    assert.equal(explicit.comparison.input.ruleId, null);
    assert.deepEqual(explicit.comparison.input.saleQuantity, { atoms: "250", scale: 2 });
    assert.deepEqual(explicit.comparison.result.economics.grossProceeds, {
      currency: "USD",
      minor: "500",
    });
    assert.throws(
      () =>
        store.record({
          input: {
            ...explicitInput,
            requestId: "comparison-too-many",
            saleQuantity: { atoms: "1001", scale: 2 },
          },
          actor,
          evidence: explicitEvidence,
          result: { ...result, economics: explicitEconomics },
          recordedAt: "2026-09-30T12:00:45.000Z",
          calculationVersion: "sale-v1",
        }),
      /evidence/,
    );
    storage.saveSellRule({
      householdId: "household-a",
      rule: { ...rule, threshold: { ...rule.threshold, minorAtoms: "30000" } },
      expectedRevision: 1,
      actor,
    });
    const replay = store.record({
      input,
      actor,
      evidence,
      result,
      recordedAt: "2026-09-30T12:01:00.000Z",
      calculationVersion: "sale-v1",
    });
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.comparison, first.comparison);
    storage.householdStrategy().saveSnapshot({
      householdId: "household-a",
      currency: "USD",
      allocations: [],
      investmentCoverage: null,
      expectedRevision: 1,
      requestId: "strategy-b",
      actor: { ...actor, role: "owner" },
      createdAt: "2026-09-30T12:01:00.000Z",
    });
    assert.throws(
      () =>
        store.record({
          input: { ...input, requestId: "comparison-policy-conflict" },
          actor,
          evidence,
          result,
          recordedAt: "2026-09-30T12:02:00.000Z",
          calculationVersion: "sale-v1",
        }),
      /evidence/,
    );
    assert.throws(
      () =>
        store.record({
          input: { ...input, requestId: "comparison-b" },
          actor,
          evidence,
          result,
          recordedAt: "2026-09-30T12:02:00.000Z",
          calculationVersion: "sale-v1",
        }),
      /evidence/,
    );
    const updatedRule = { ...rule, threshold: { ...rule.threshold, minorAtoms: "30000" } };
    const retryInput = { ...input, requestId: "comparison-c", expectedRuleRevision: 2 };
    const retryEvidence = {
      ...evidence,
      rule: updatedRule,
      savedMortgageCoverage: {
        ...evidence.savedMortgageCoverage!,
        strategyRevision: 2,
        policy: null,
      },
    };
    const raw = new DatabaseSync(path);
    raw.exec(
      `CREATE TRIGGER fail_generated_comparison_audit BEFORE INSERT ON audit_events WHEN NEW.action='investment.comparison-generated' BEGIN SELECT RAISE(ABORT, 'synthetic comparison audit failure'); END;`,
    );
    assert.throws(
      () =>
        store.record({
          input: retryInput,
          actor,
          evidence: retryEvidence,
          result,
          recordedAt: "2026-09-30T12:03:00.000Z",
          calculationVersion: "sale-v1",
        }),
      /synthetic comparison audit failure/,
    );
    assert.equal(store.list("household-a").length, 2);
    raw.exec("DROP TRIGGER fail_generated_comparison_audit");
    const afterAuditRetry = store.record({
      input: retryInput,
      actor,
      evidence: retryEvidence,
      result,
      recordedAt: "2026-09-30T12:04:00.000Z",
      calculationVersion: "sale-v1",
    });
    assert.equal(afterAuditRetry.replayed, false);
    storage.appendInvestmentQuote({
      householdId: "household-a",
      id: "quote-b",
      quote: {
        ...quote,
        observedAt: new Date().toISOString(),
        unitPrice: { ...quote.unitPrice, minorAtoms: "21000" },
      },
      actor,
    });
    assert.throws(
      () =>
        store.record({
          input: { ...explicitInput, requestId: "comparison-explicit-stale-quote" },
          actor,
          evidence: explicitEvidence,
          result: { ...result, economics: explicitEconomics },
          recordedAt: "2026-09-30T12:05:00.000Z",
          calculationVersion: "sale-v1",
        }),
      /evidence/,
    );
    assert.equal(store.list("household-a").length, 3);
    raw.close();
    storage.close();
    const reopened = openStorage({ path });
    assert.equal(reopened.generatedSaleComparisons().list("household-a").length, 3);
    reopened.close();
  } finally {
    try {
      storage.close();
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
