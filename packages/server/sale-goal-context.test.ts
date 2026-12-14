import assert from "node:assert/strict";
import test from "node:test";
import { prepareSaleGoalComparison } from "./sale-goal-context.ts";
import type { GoalPolicySnapshotDto } from "../domain/src/goal-policy.ts";
import type { SaleTaxEstimate } from "../domain/src/sale-tax-estimate.ts";
const usd = (minor: string) => ({ currency: "USD", minor });
const policy: GoalPolicySnapshotDto = {
  householdId: "synthetic",
  revision: 2,
  asOfOn: "2026-09-30",
  goals: [
    {
      id: "debt",
      label: "Debt",
      target: usd("10000"),
      targetOn: null,
      priority: 2,
      source: "synthetic",
    },
    {
      id: "mortgage",
      label: "Mortgage",
      target: usd("20000"),
      targetOn: null,
      priority: 1,
      source: "synthetic",
    },
  ],
  reserves: [],
  coverageInputs: ["debt", "mortgage"].map((goalId) => ({
    goalId,
    alreadyAllocatedToGoal: usd("1000"),
    protectedReserveShortfall: usd("2000"),
    allocationSource: "synthetic",
    reserveSource: "synthetic",
  })),
};
const estimate: SaleTaxEstimate = {
  kind: "estimated",
  currency: "USD",
  components: [],
  totalTax: usd("1000"),
  afterTaxProceeds: usd("15000"),
  assumptionsId: "synthetic",
  lossBenefitExcluded: false,
};
test("sale goal alternatives each protect reserves and preserve their source snapshot without double allocation", () => {
  const result = prepareSaleGoalComparison(policy, estimate)!;
  assert.equal(result.revision, 2);
  assert.equal(result.asOfOn, policy.asOfOn);
  assert.deepEqual(
    result.alternatives.map((entry) => entry.id),
    ["mortgage", "debt"],
  );
  const [mortgage, debt] = result.alternatives.map((entry) => entry.result);
  assert.equal(mortgage.status, "ready");
  assert.equal(debt.status, "ready");
  if (mortgage.status !== "ready" || debt.status !== "ready")
    throw Error("Expected ready alternatives");
  assert.equal(mortgage.coverage.allocatedToReserve?.minor, "2000");
  assert.equal(mortgage.coverage.allocatedToGoal?.minor, "13000");
  assert.equal(debt.coverage.allocatedToGoal?.minor, "9000");
  assert.equal(debt.coverage.remainder?.minor, "4000");
  assert.equal(policy.coverageInputs[0].alreadyAllocatedToGoal?.minor, "1000");
});
test("missing tax, missing evidence, unlike currency and negative proceeds stay explicit", () => {
  assert.equal(prepareSaleGoalComparison(null, estimate), null);
  const unknownTax = prepareSaleGoalComparison(policy, {
    kind: "blocked",
    reasons: ["holding-period-unknown"],
  })!.alternatives[0].result;
  assert.equal(unknownTax.status, "ready");
  if (unknownTax.status === "ready") assert.equal(unknownTax.coverage.allocatedToGoal, null);
  const noFacts = prepareSaleGoalComparison({ ...policy, coverageInputs: [] }, estimate)!
    .alternatives[0].result;
  assert.equal(noFacts.status, "unknown");
  for (const [net, reason] of [
    [{ currency: "EUR", minor: "100" }, "currency-mismatch"],
    [usd("-1"), "negative-proceeds"],
  ] as const) {
    const result = prepareSaleGoalComparison(policy, { ...estimate, afterTaxProceeds: net })!
      .alternatives[0].result;
    assert.deepEqual(result, { status: "unavailable", reason });
  }
});

test("the linked mortgage alternative uses its dated statement principal and stays unavailable without that statement", () => {
  const generic = prepareSaleGoalComparison(policy, estimate)!;
  const linked = prepareSaleGoalComparison(policy, estimate, {
    goalId: "mortgage",
    mortgagePrincipal: usd("30000"),
  })!;
  const genericMortgage = generic.alternatives.find((entry) => entry.id === "mortgage")!.result;
  const linkedMortgage = linked.alternatives.find((entry) => entry.id === "mortgage")!.result;
  assert.equal(genericMortgage.status, "ready");
  assert.equal(linkedMortgage.status, "ready");
  if (genericMortgage.status !== "ready" || linkedMortgage.status !== "ready")
    throw Error("Expected ready mortgage alternatives");
  assert.equal(genericMortgage.coverage.goalTarget.minor, "20000");
  assert.equal(linkedMortgage.coverage.goalTarget.minor, "30000");
  assert.equal(linkedMortgage.coverage.allocatedToReserve?.minor, "2000");
  assert.equal(linkedMortgage.coverage.allocatedToGoal?.minor, "13000");

  const missing = prepareSaleGoalComparison(policy, estimate, {
    goalId: "mortgage",
    mortgagePrincipal: null,
  })!.alternatives.find((entry) => entry.id === "mortgage")!.result;
  assert.deepEqual(missing, {
    status: "unavailable",
    reason: "mortgage-statement-unavailable",
  });
});
