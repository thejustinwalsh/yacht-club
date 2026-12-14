import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalGeneratedComparisonInput,
  validateGeneratedSaleComparisonInput,
  type GeneratedSaleComparisonInput,
} from "../src/generated-sale-comparison.ts";

const input: GeneratedSaleComparisonInput = {
  householdId: "household-1",
  requestId: "request-1",
  ruleId: "rule-1",
  expectedRuleRevision: 2,
  quoteId: "quote-1",
  lotId: "lot-1",
  saleOn: "2026-09-30",
  fees: { currency: "USD", minor: "0" },
};
const explicitInput: GeneratedSaleComparisonInput = {
  householdId: "household-1",
  requestId: "manual-request-1",
  ruleId: null,
  expectedRuleRevision: null,
  saleQuantity: { atoms: "125", scale: 2 },
  quoteId: "quote-1",
  lotId: "lot-1",
  saleOn: "2026-09-30",
  fees: { currency: "USD", minor: "0" },
};

test("generated comparison identity is canonical and deterministic", () => {
  validateGeneratedSaleComparisonInput(input);
  assert.match(canonicalGeneratedComparisonInput(input), /"householdId":"household-1"/);
  assert.throws(
    () =>
      validateGeneratedSaleComparisonInput({ ...input, fees: { currency: "USD", minor: "1.2" } }),
    /Fees/,
  );
  validateGeneratedSaleComparisonInput(explicitInput);
  assert.match(
    canonicalGeneratedComparisonInput(explicitInput),
    /"saleQuantity":\{"atoms":"125","scale":2\}/,
  );
  assert.notEqual(
    canonicalGeneratedComparisonInput(explicitInput),
    canonicalGeneratedComparisonInput({
      ...explicitInput,
      saleQuantity: { atoms: "126", scale: 2 },
    }),
  );
  for (const saleQuantity of [
    { atoms: "0", scale: 2 },
    { atoms: "-1", scale: 2 },
    { atoms: "01", scale: 2 },
    { atoms: "1", scale: 19 },
  ]) {
    assert.throws(() => validateGeneratedSaleComparisonInput({ ...explicitInput, saleQuantity }));
  }
  assert.throws(() =>
    validateGeneratedSaleComparisonInput({ ...explicitInput, expectedRuleRevision: 1 }),
  );
});
