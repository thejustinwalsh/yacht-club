import assert from "node:assert/strict";
import test from "node:test";
import { buildAdvisoryOrderPlanSnapshot } from "../src/advisory-order-instruction.ts";
import { robinhoodUsIndividualCashEquityProfile } from "../src/broker-capability-profile.ts";
import type { GeneratedSaleComparisonDto } from "../src/generated-sale-comparison.ts";
import type { AdvisoryOrderInstructionInput } from "../src/advisory-order-instruction.ts";

const comparison: GeneratedSaleComparisonDto = {
  id: "comparison-1",
  householdId: "household-1",
  requestId: "request-1",
  calculationVersion: "test-v1",
  recordedAt: "2026-10-05T12:10:00Z",
  input: {
    householdId: "household-1",
    requestId: "request-1",
    ruleId: null,
    expectedRuleRevision: null,
    saleQuantity: { atoms: "2", scale: 0 },
    quoteId: "quote-1",
    lotId: "lot-1",
    saleOn: "2026-10-05",
    fees: { currency: "USD", minor: "0" },
  },
  evidence: {
    rule: null,
    quote: {
      assetId: "asset-1",
      unitPrice: { currency: "USD", minorAtoms: "10000", scale: 2 },
      observedAt: "2026-10-05T12:00:00Z",
      source: "synthetic",
      delayed: false,
    },
    lot: {
      id: "lot-1",
      assetId: "asset-1",
      acquiredOn: "2024-01-01",
      quantity: { atoms: "10", scale: 0 },
      costBasis: { currency: "USD", minor: "50000" },
    },
    tax: {
      id: "tax-1",
      effectiveFrom: "2026-01-01",
      effectiveThrough: null,
      status: "approved",
      assetTaxProfile: "taxable-security",
      accountIds: ["account-1"],
      sourceEvidence: [],
      components: [],
    },
    taxLotMetadata: {
      lotId: "lot-1",
      accountId: "account-1",
      assetTaxProfile: "taxable-security",
      adjustedCostBasis: { currency: "USD", minor: "50000" },
      source: "synthetic",
      holdingPeriodEvidence: null,
    },
    metadataRevision: 1,
    assumptionsRevision: 1,
    evaluatedAt: "2026-10-05T12:10:00Z",
    goal: {
      householdId: "household-1",
      revision: 1,
      asOfOn: "2026-10-05",
      goals: [],
      reserves: [],
      coverageInputs: [],
    },
    savedMortgageCoverage: {
      strategyRevision: 1,
      policy: null,
      mortgage: null,
      goalRevision: 1,
      evaluatedAt: "2026-10-05T12:10:00Z",
      saleOn: "2026-10-05",
      entries: [],
    },
  },
  result: {
    estimate: {
      kind: "estimated",
      currency: "USD",
      components: [],
      totalTax: { currency: "USD", minor: "0" },
      afterTaxProceeds: { currency: "USD", minor: "20000" },
      assumptionsId: "tax-1",
      lossBenefitExcluded: true,
    },
    economics: {
      lotId: "lot-1",
      quantity: { atoms: "2", scale: 0 },
      grossProceeds: { currency: "USD", minor: "20000" },
      allocatedBasis: { currency: "USD", minor: "10000" },
      remainingBasis: { currency: "USD", minor: "40000" },
      fees: { currency: "USD", minor: "0" },
      proceedsAfterFees: { currency: "USD", minor: "20000" },
      gainAfterFees: { currency: "USD", minor: "10000" },
      rounding: { grossProceeds: "down", allocatedBasis: "exact" },
    },
    goalComparison: null,
    savedMortgageCoverage: {
      status: "estimated",
      reason: null,
      grossProceeds: { currency: "USD", minor: "20000" },
      fees: { currency: "USD", minor: "0" },
      totalTax: { currency: "USD", minor: "0" },
      netProceeds: { currency: "USD", minor: "20000" },
      coverage: null,
    },
  },
};

function input(
  overrides: Partial<AdvisoryOrderInstructionInput> = {},
): AdvisoryOrderInstructionInput {
  return {
    comparison,
    capabilityProfile: robinhoodUsIndividualCashEquityProfile,
    scope: robinhoodUsIndividualCashEquityProfile.scope,
    order: {
      quantity: { atoms: "2", scale: 0 },
      limitPrice: { currency: "USD", minorAtoms: "10000", scale: 2 },
      lotInstruction: "specific-lots",
    },
    quoteReceipt: { quoteId: "quote-1", receivedAt: "2026-10-05T12:10:00Z" },
    coverage: null,
    asOf: "2026-10-05T12:11:00Z",
    maxAgeSeconds: 900,
    reviewDeadline: "2026-10-05T12:26:00Z",
    ...overrides,
  };
}

test("builds an immutable draft when trusted receipt and complete order coverage are absent", () => {
  const plan = buildAdvisoryOrderPlanSnapshot(input({ quoteReceipt: null }));
  assert.equal(plan.status, "draft");
  assert.equal(plan.capability.state, "unverified");
  assert.equal(plan.marketEvidence.receivedAt, null);
  assert.equal(plan.position.availableQuantity, null);
  assert.ok(plan.blockers.includes("quote-received-at-unknown"));
  assert.ok(plan.blockers.includes("coverage-unknown"));
  assert.ok(plan.blockers.includes("price-tick-unknown"));
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.comparison));
});

test("a recent receipt cannot refresh an old observed quote", () => {
  const plan = buildAdvisoryOrderPlanSnapshot(
    input({
      comparison: {
        ...comparison,
        evidence: {
          ...comparison.evidence,
          quote: { ...comparison.evidence.quote, observedAt: "2026-10-05T11:00:00Z" },
        },
      },
    }),
  );
  assert.equal(plan.marketEvidence.freshness, "stale");
  assert.ok(plan.blockers.includes("quote-stale"));
});

test("negative exact quantities block before BigInt comparison", () => {
  const plan = buildAdvisoryOrderPlanSnapshot(
    input({
      order: {
        quantity: { atoms: "-1", scale: 0 },
        limitPrice: { currency: "USD", minorAtoms: "10000", scale: 2 },
        lotInstruction: "specific-lots",
      },
    }),
  );
  assert.equal(plan.status, "draft");
  assert.ok(plan.blockers.includes("invalid-parameters"));
});

test("account-level external sells block per-lot allocation rather than being assigned to the selected lot", () => {
  const plan = buildAdvisoryOrderPlanSnapshot(
    input({
      coverage: {
        state: "complete",
        source: "read-only-import",
        importId: "import-1",
        importedAt: "2026-10-05T12:10:00Z",
        asOf: "2026-10-05T12:10:00Z",
        accountId: "account-1",
        assetId: "asset-1",
        complete: true,
        openSellOrders: [{ orderId: "order-1", remainingQuantity: { atoms: "1", scale: 0 } }],
        activeReservations: [],
      },
    }),
  );
  assert.equal(plan.position.availableQuantity, null);
  assert.ok(plan.blockers.includes("external-order-lot-allocation-unknown"));
});

test("a recently imported open-order snapshot is still blocked when its broker as-of is stale", () => {
  const plan = buildAdvisoryOrderPlanSnapshot(
    input({
      coverage: {
        state: "complete",
        source: "read-only-import",
        importId: "import-stale-asof",
        importedAt: "2026-10-05T12:10:00Z",
        asOf: "2026-10-05T11:50:00Z",
        accountId: "account-1",
        assetId: "asset-1",
        complete: true,
        openSellOrders: [],
        activeReservations: [],
      },
    }),
  );
  assert.equal(plan.position.availableQuantity, null);
  assert.ok(plan.blockers.includes("coverage-import-stale"));
});

test("an open-order snapshot cannot claim a broker as-of later than its import receipt", () => {
  const plan = buildAdvisoryOrderPlanSnapshot(
    input({
      coverage: {
        state: "complete",
        source: "read-only-import",
        importId: "import-future-asof",
        importedAt: "2026-10-05T12:10:00Z",
        asOf: "2026-10-05T12:10:01Z",
        accountId: "account-1",
        assetId: "asset-1",
        complete: true,
        openSellOrders: [],
        activeReservations: [],
      },
    }),
  );
  assert.ok(plan.blockers.includes("coverage-import-stale"));
});

test("a comparison cannot bridge a future sale date or mismatched tax/goal revisions", () => {
  const futureSale = buildAdvisoryOrderPlanSnapshot(
    input({
      comparison: {
        ...comparison,
        input: { ...comparison.input, saleOn: "2026-10-06" },
      },
    }),
  );
  assert.ok(futureSale.blockers.includes("sale-date-not-current"));

  const mismatchedRevisions = buildAdvisoryOrderPlanSnapshot(
    input({
      comparison: {
        ...comparison,
        evidence: {
          ...comparison.evidence,
          savedMortgageCoverage: {
            ...comparison.evidence.savedMortgageCoverage!,
            goalRevision: 2,
          },
        },
      },
    }),
  );
  assert.ok(mismatchedRevisions.blockers.includes("household-coverage-unavailable"));
});

test("comparison identity must agree across household, lot, quote asset and capture time", () => {
  const plan = buildAdvisoryOrderPlanSnapshot(
    input({
      comparison: {
        ...comparison,
        input: { ...comparison.input, householdId: "other-household" },
        evidence: {
          ...comparison.evidence,
          quote: { ...comparison.evidence.quote, assetId: "other-asset" },
        },
        recordedAt: "2026-10-05T12:12:00Z",
      },
    }),
  );
  assert.ok(plan.blockers.includes("comparison-snapshot-invalid"));
});

test("a tax estimate must reference the captured approved assumption revision", () => {
  const mismatchedEstimate = buildAdvisoryOrderPlanSnapshot(
    input({
      comparison: {
        ...comparison,
        result: {
          ...comparison.result,
          estimate: {
            kind: "estimated",
            currency: "USD",
            components: [],
            totalTax: { currency: "USD", minor: "0" },
            afterTaxProceeds: { currency: "USD", minor: "20000" },
            assumptionsId: "another-tax-set",
            lossBenefitExcluded: true,
          },
        },
      },
    }),
  );
  assert.ok(mismatchedEstimate.blockers.includes("tax-snapshot-unapproved"));
});
