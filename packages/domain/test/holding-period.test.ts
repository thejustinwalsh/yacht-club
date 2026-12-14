import assert from "node:assert/strict";
import test from "node:test";
import { evaluateHoldingPeriod } from "../src/holding-period.ts";

const evidence = { eligibleLongTermOn: "2028-03-01", policyId: "synthetic-policy", policyRevision: 2, sourceEvidenceId: "synthetic-source" };

test("holding-period cues use explicit eligibility evidence and calendar boundaries", () => {
  const check = (asOfOn: string, noticeDays = 7) => evaluateHoldingPeriod({ asOfOn, evidence, noticeDays });
  assert.deepEqual(check("2028-02-23"), { status: "short-term", daysUntilLongTerm: 7, approaching: true, evidence });
  assert.deepEqual(check("2028-02-22"), { status: "short-term", daysUntilLongTerm: 8, approaching: false, evidence });
  assert.deepEqual(check("2028-03-01"), { status: "long-term", daysUntilLongTerm: 0, approaching: false, evidence });
  assert.deepEqual(check("2028-03-12"), check("2028-03-01"));
});

test("missing policy stays unknown and invalid evidence cannot produce a tax label", () => {
  assert.deepEqual(evaluateHoldingPeriod({ asOfOn: "2028-02-01", evidence: null, noticeDays: 30 }), { status: "unknown", reason: "missing-policy-evidence" });
  for (const bad of [{ ...evidence, eligibleLongTermOn: "2027-02-29" }, { ...evidence, policyRevision: 0 }, { ...evidence, sourceEvidenceId: "" }]) {
    assert.throws(() => evaluateHoldingPeriod({ asOfOn: "2028-02-01", evidence: bad, noticeDays: 30 }));
  }
  assert.throws(() => evaluateHoldingPeriod({ asOfOn: "bad", evidence: null, noticeDays: 30 }));
});
