import assert from "node:assert/strict";
import test from "node:test";
import {
  InvalidInvestmentCoveragePolicyError,
  parseInvestmentCoveragePolicy,
  validateInvestmentCoveragePolicy,
} from "../src/investment-coverage-policy.ts";

const valid = {
  mortgageId: "mortgage-1",
  goalId: "mortgage-goal",
  selections: [
    {
      lotId: "lot-1",
      quantity: { kind: "full-lot" },
      taxAssumptionsId: "tax-2026",
      fees: { currency: "USD", minor: "0" },
    },
    {
      lotId: "lot-2",
      quantity: { kind: "sell-rule", ruleId: "rule-2" },
      taxAssumptionsId: "tax-2026",
      fees: null,
    },
  ],
} as const;

test("parses explicit full-lot and sell-rule coverage selections", () => {
  assert.deepEqual(parseInvestmentCoveragePolicy(valid), valid);
  assert.doesNotThrow(() => validateInvestmentCoveragePolicy(valid, "USD"));
});

test("rejects malformed policies, selections, and quantities", () => {
  for (const input of [
    null,
    { ...valid, mortgageId: "" },
    { ...valid, selections: [] },
    { ...valid, selections: Array.from({ length: 129 }, (_, i) => ({ ...valid.selections[0], lotId: `lot-${i}` })) },
    { ...valid, selections: [{ ...valid.selections[0], quantity: { kind: "unknown" } }] },
    { ...valid, selections: [{ ...valid.selections[0], lotId: "x".repeat(129) }] },
  ]) {
    assert.throws(() => parseInvestmentCoveragePolicy(input), InvalidInvestmentCoveragePolicyError);
  }
});

test("rejects unknown fields at every level", () => {
  assert.throws(
    () => parseInvestmentCoveragePolicy({ ...valid, extra: true }),
    InvalidInvestmentCoveragePolicyError,
  );
  assert.throws(
    () => parseInvestmentCoveragePolicy({
      ...valid,
      selections: [{ ...valid.selections[0], extra: true }],
    }),
    InvalidInvestmentCoveragePolicyError,
  );
  assert.throws(
    () => parseInvestmentCoveragePolicy({
      ...valid,
      selections: [{ ...valid.selections[0], quantity: { kind: "full-lot", ruleId: "x" } }],
    }),
    InvalidInvestmentCoveragePolicyError,
  );
});

test("rejects duplicate lot selections so a lot cannot be counted twice", () => {
  const [first] = valid.selections;
  assert.throws(
    () => parseInvestmentCoveragePolicy({ ...valid, selections: [first, { ...first, fees: null }] }),
    InvalidInvestmentCoveragePolicyError,
  );
});

test("validates household currency and permits exact zero or unknown fees", () => {
  assert.doesNotThrow(() => validateInvestmentCoveragePolicy(valid, "USD"));
  assert.throws(
    () => validateInvestmentCoveragePolicy(valid, "CAD"),
    InvalidInvestmentCoveragePolicyError,
  );
  for (const minor of ["-1", "01", "1.0", "9".repeat(31)]) {
    assert.throws(
      () => parseInvestmentCoveragePolicy({
        ...valid,
        selections: [{ ...valid.selections[0], fees: { currency: "USD", minor } }],
      }),
      InvalidInvestmentCoveragePolicyError,
    );
  }
  assert.equal(parseInvestmentCoveragePolicy({
    ...valid,
    selections: [{ ...valid.selections[0], fees: null }],
  }).selections[0]?.fees, null);
});
