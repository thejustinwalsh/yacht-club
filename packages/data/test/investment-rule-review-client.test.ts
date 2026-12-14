import assert from "node:assert/strict";
import test from "node:test";
import { getSelectionPlan } from "@nkzw/fate";
import { investmentRuleReviewView, investmentsView } from "../src/investment-client.ts";

test("prepared rule review query selects only stage metadata and candidates", () => {
  const paths = getSelectionPlan(investmentRuleReviewView, null).paths;
  assert.deepEqual([...paths].sort(), [
    "__typename",
    "householdId",
    "id",
    "pendingRuleReview.candidates",
    "pendingRuleReview.id",
    "role",
  ]);
  assert.equal(
    [...paths].some((path) => path.startsWith("book.")),
    false,
  );
  assert.ok(getSelectionPlan(investmentsView, null).paths.has("pendingRuleReview.candidates"));
});
