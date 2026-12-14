import assert from "node:assert/strict";
import test from "node:test";
import { calculateSaleTaxEstimate } from "../src/sale-tax-estimate.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const assumptions = (overrides = {}) => ({
  id: "tax-1", effectiveFrom: "2026-01-01", effectiveThrough: "2026-12-31", status: "approved" as const,
  assetTaxProfile: "taxable-security" as const, accountIds: ["account-1"], sourceEvidence: [{ id: "e", title: "e", url: "https://example.com/e", retrievedOn: "2026-01-01", effectiveFrom: "2026-01-01", effectiveThrough: "2026-12-31" }],
  components: [{ id: "federal", jurisdiction: "US", treatment: "supported" as const, sourceEvidenceId: "e", shortTermRateBps: 3333, longTermRateBps: 0 }], ...overrides,
});
const economics = (overrides = {}) => ({ lotId: "lot-1", quantity: { atoms: "1", scale: 0 }, grossProceeds: usd("100"), allocatedBasis: usd("0"), remainingBasis: usd("0"), fees: usd("0"), proceedsAfterFees: usd("100"), gainAfterFees: usd("100"), rounding: { grossProceeds: "down" as const, allocatedBasis: "exact" as const }, ...overrides });

test("rounds each component tax upward in minor units", () => {
  const result = calculateSaleTaxEstimate({ economics: economics(), assumptions: assumptions(), accountId: "account-1", assetTaxProfile: "taxable-security", saleOn: "2026-06-01", holdingPeriod: "short-term" });
  assert.equal(result.kind, "estimated");
  if (result.kind === "estimated") assert.deepEqual(result.components[0]!.tax, usd("34"));
});

test("blocks when fees or basis are unknown", () => {
  const result = calculateSaleTaxEstimate({ economics: economics({ fees: null, proceedsAfterFees: null, gainAfterFees: null }), assumptions: assumptions(), accountId: "account-1", assetTaxProfile: "taxable-security", saleOn: "2026-06-01", holdingPeriod: "short-term" });
  assert.equal(result.kind, "blocked");
  if (result.kind === "blocked") assert.deepEqual(result.reasons, ["fees-unknown", "gain-unknown"]);
});

test("blocks draft, expired, and wrong scope assumptions", () => {
  const result = calculateSaleTaxEstimate({ economics: economics(), assumptions: assumptions({ status: "draft", effectiveThrough: "2026-05-31", accountIds: ["other"], assetTaxProfile: "digital-asset" }), accountId: "account-1", assetTaxProfile: "taxable-security", saleOn: "2026-06-01", holdingPeriod: "short-term" });
  assert.equal(result.kind, "blocked");
  if (result.kind === "blocked") assert.deepEqual(result.reasons, ["assumptions-not-approved", "assumptions-account-mismatch", "assumptions-profile-mismatch", "assumptions-not-effective"]);
});

test("reports a loss without a tax credit", () => {
  const result = calculateSaleTaxEstimate({ economics: economics({ allocatedBasis: usd("100"), fees: usd("10"), proceedsAfterFees: usd("90"), gainAfterFees: usd("-10") }), assumptions: assumptions(), accountId: "account-1", assetTaxProfile: "taxable-security", saleOn: "2026-06-01", holdingPeriod: "short-term" });
  assert.equal(result.kind, "estimated");
  if (result.kind === "estimated") { assert.equal(result.lossBenefitExcluded, true); assert.deepEqual(result.totalTax, usd("0")); assert.deepEqual(result.afterTaxProceeds, usd("90")); }
});

test("does not require a holding term to report an uncredited loss", () => {
  const result = calculateSaleTaxEstimate({ economics: economics({ allocatedBasis: usd("100"), fees: usd("10"), proceedsAfterFees: usd("90"), gainAfterFees: usd("-10") }), assumptions: assumptions(), accountId: "account-1", assetTaxProfile: "taxable-security", saleOn: "2026-06-01", holdingPeriod: "unknown" });
  assert.equal(result.kind, "estimated");
  if (result.kind === "estimated") assert.equal(result.components[0]!.rateBps, null);
});

test("rejects inconsistent forged economics instead of calculating from it", () => {
  const result = calculateSaleTaxEstimate({ economics: economics({ fees: usd("1"), proceedsAfterFees: usd("100") }), assumptions: assumptions(), accountId: "account-1", assetTaxProfile: "taxable-security", saleOn: "2026-06-01", holdingPeriod: "short-term" });
  assert.deepEqual(result, { kind: "blocked", reasons: ["invalid-economics"] });
});
