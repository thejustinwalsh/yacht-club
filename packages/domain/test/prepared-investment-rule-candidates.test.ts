import assert from "node:assert/strict";
import test from "node:test";
import {
  parsePreparedInvestmentRuleCandidates,
  prepareInvestmentRuleCandidates,
} from "../src/prepared-investment-rule-candidates.ts";

const evidence = {
  sourceSection: "proposedSellRules",
  certainty: "confirmed",
  currentEvidenceConfirmed: true,
};
const group = (overrides: Record<string, unknown> = {}) => ({
  basis: "Employer equity cost basis",
  triggers: [{ gainBasisPoints: 2500, saleBasisPoints: 2000 }],
  retainedBasisPoints: 5000,
  evidence,
  unresolved: [],
  ...overrides,
});

test("prepares exact multiple triggers and preserves unresolved scope and source identity", () => {
  const source = {
    btc: group({
      triggers: [
        { gainBasisPoints: 2500, saleBasisPoints: 1250 },
        { basisMultiple: "1.375", saleBasisPoints: 2500 },
        { event: "vesting-window", saleBasisPoints: 1000 },
      ],
      unresolved: ["Whether the fraction applies to original or remaining shares"],
    }),
    employerEquity: group({ basis: "Independent tax lots" }),
  };
  const prepared = prepareInvestmentRuleCandidates(source);
  assert.deepEqual(prepared.missing, []);
  assert.deepEqual(prepared.candidates[0], {
    sourceKey: "btc",
    basis: "Employer equity cost basis",
    source: "Prepared household plan: sell rules",
    triggers: [
      { kind: "cost-basis-multiple", multipleBasisPoints: 12500, saleBasisPoints: 1250 },
      { kind: "cost-basis-multiple", multipleBasisPoints: 13750, saleBasisPoints: 2500 },
      { kind: "unsupported-event", event: "vesting-window", saleBasisPoints: 1000 },
    ],
    retainedBasisPoints: 5000,
    salePercentageScope: null,
    unresolved: ["Whether the fraction applies to original or remaining shares"],
  });
  assert.deepEqual(parsePreparedInvestmentRuleCandidates(prepared.candidates), prepared.candidates);
  assert.equal("assetId" in prepared.candidates[0]!, false);
  assert.equal("lotId" in prepared.candidates[0]!, false);
});

test("preserves exact percentages without inferring a summed ladder", () => {
  const prepared = prepareInvestmentRuleCandidates({
    rules: group({
      triggers: [
        { gainBasisPoints: 500, saleBasisPoints: 7000 },
        { gainBasisPoints: 1000, saleBasisPoints: 7000 },
      ],
      retainedBasisPoints: 3000,
    }),
  });
  assert.deepEqual(prepared.missing, []);
  assert.equal(prepared.candidates[0]?.triggers[0]?.saleBasisPoints, 7000);
  assert.equal(prepared.candidates[0]?.triggers[1]?.saleBasisPoints, 7000);
  assert.equal(prepared.candidates[0]?.retainedBasisPoints, 3000);
  assert.equal(prepared.candidates[0]?.salePercentageScope, null);
});

test("reports invalid groups with structural codes and bounds all input collections", () => {
  const prepared = prepareInvestmentRuleCandidates({
    btc: group({ triggers: [{ basisMultiple: "1.00001", saleBasisPoints: 500 }] }),
    "private group name": group(),
  });
  assert.deepEqual(prepared.candidates, []);
  assert.deepEqual(prepared.missing, [
    "investments.sell-rule.0.invalid-or-unsupported",
    "investments.sell-rule.1.invalid-or-unsupported",
  ]);
  assert.deepEqual(
    prepareInvestmentRuleCandidates(
      Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`g${i}`, group()])),
    ).missing,
    ["investments.sell-rules.limit-exceeded"],
  );
  assert.deepEqual(
    prepareInvestmentRuleCandidates({
      rules: group({ triggers: Array(33).fill({ gainBasisPoints: 1, saleBasisPoints: 1 }) }),
    }).missing,
    ["investments.sell-rule.0.invalid-or-unsupported"],
  );
  assert.deepEqual(
    prepareInvestmentRuleCandidates({ rules: group({ unresolved: Array(33).fill("unresolved") }) })
      .missing,
    ["investments.sell-rule.0.invalid-or-unsupported"],
  );
  assert.deepEqual(
    prepareInvestmentRuleCandidates({ rules: group({ retainedBasisPoints: 10001 }) }).missing,
    ["investments.sell-rule.0.invalid-or-unsupported"],
  );
});

test("strict parser rejects duplicate keys, unsupported active rules and oversized fields", () => {
  const candidate = prepareInvestmentRuleCandidates({ rule: group() }).candidates[0]!;
  assert.throws(() => parsePreparedInvestmentRuleCandidates([candidate, candidate]));
  assert.throws(() =>
    parsePreparedInvestmentRuleCandidates([{ ...candidate, assetId: "guessed" }]),
  );
  assert.throws(() =>
    parsePreparedInvestmentRuleCandidates([{ ...candidate, salePercentageScope: "remaining" }]),
  );
  assert.throws(() =>
    parsePreparedInvestmentRuleCandidates([{ ...candidate, source: "x".repeat(300) }]),
  );
  assert.throws(() =>
    parsePreparedInvestmentRuleCandidates([
      { ...candidate, triggers: [{ kind: "event", event: "vesting", saleBasisPoints: 100 }] },
    ]),
  );
  assert.throws(() =>
    parsePreparedInvestmentRuleCandidates([candidate, ...Array(32).fill(candidate)]),
  );
});
