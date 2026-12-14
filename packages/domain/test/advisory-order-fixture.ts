import {
  buildAdvisoryOrderPlanSnapshot,
  type AdvisoryOrderInstructionInput,
} from "../src/advisory-order-instruction.ts";
import { robinhoodUsIndividualCashEquityProfile } from "../src/broker-capability-profile.ts";
import type { GeneratedSaleComparisonDto } from "../src/generated-sale-comparison.ts";

export const syntheticGeneratedSaleComparison: GeneratedSaleComparisonDto = {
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

export function syntheticComparisonForHousehold(householdId: string): GeneratedSaleComparisonDto {
  return {
    ...syntheticGeneratedSaleComparison,
    householdId,
    input: { ...syntheticGeneratedSaleComparison.input, householdId },
    evidence: {
      ...syntheticGeneratedSaleComparison.evidence,
      goal: { ...syntheticGeneratedSaleComparison.evidence.goal!, householdId },
    },
  };
}

export function syntheticAdvisoryOrderInstructionInput(
  householdId = "household-1",
  overrides: Partial<AdvisoryOrderInstructionInput> = {},
): AdvisoryOrderInstructionInput {
  return {
    comparison: syntheticComparisonForHousehold(householdId),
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

export function syntheticAdvisoryOrderSnapshot(householdId = "household-1") {
  return buildAdvisoryOrderPlanSnapshot(syntheticAdvisoryOrderInstructionInput(householdId));
}
