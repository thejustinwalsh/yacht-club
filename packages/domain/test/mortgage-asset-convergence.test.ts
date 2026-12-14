import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateMortgageAssetConvergence,
  InvalidMortgageAssetConvergenceInputError,
} from "../src/mortgage-asset-convergence.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const base = {
  scenarioId: "scenario-a",
  assumptionRevision: 3,
  evidenceIds: ["mortgage:statement-3", "portfolio:tax-7"],
};

test("keeps exact signed gaps and records first observed coverage", () => {
  const result = calculateMortgageAssetConvergence({
    ...base,
    samples: [
      {
        date: "2030-01-01",
        mortgagePrincipal: usd("9007199254740993000"),
        afterTaxAssets: usd("1"),
      },
      {
        date: "2031-01-01",
        mortgagePrincipal: usd("9007199254740992000"),
        afterTaxAssets: usd("9007199254740992000"),
      },
      {
        date: "2032-01-01",
        mortgagePrincipal: usd("9007199254740991000"),
        afterTaxAssets: usd("9007199254740990000"),
      },
    ],
  });
  assert.equal(result.firstObservedCoverageOn, "2031-01-01");
  assert.equal(result.horizonStatus, "covered-within-horizon");
  assert.deepEqual(result.samples[0]?.gap, usd("9007199254740992999"));
  assert.deepEqual(result.samples[2]?.gap, usd("1000"));
});

test("preserves unknown gaps before later coverage and marks incomplete evidence", () => {
  const result = calculateMortgageAssetConvergence({
    ...base,
    samples: [
      { date: "2030-01-01", mortgagePrincipal: usd("1000"), afterTaxAssets: null },
      { date: "2031-01-01", mortgagePrincipal: usd("900"), afterTaxAssets: usd("1000") },
    ],
  });
  assert.deepEqual(result.unknownDates, ["2030-01-01"]);
  assert.equal(result.samples[0]?.gap, null);
  assert.equal(result.firstObservedCoverageOn, "2031-01-01");
  assert.equal(result.horizonStatus, "incomplete-evidence");
});

test("records later loss of coverage without claiming a durable crossing", () => {
  const result = calculateMortgageAssetConvergence({
    ...base,
    samples: [
      { date: "2030-01-01", mortgagePrincipal: usd("1000"), afterTaxAssets: usd("1000") },
      { date: "2031-01-01", mortgagePrincipal: usd("900"), afterTaxAssets: usd("800") },
    ],
  });
  assert.equal(result.firstObservedCoverageOn, "2030-01-01");
  assert.equal(result.horizonStatus, "covered-within-horizon");
  assert.deepEqual(result.samples[1]?.gap, usd("100"));
});

test("rejects duplicate or out-of-order dates, currencies, negatives, and invalid revisions", () => {
  const duplicate = [{ date: "2030-01-01", mortgagePrincipal: usd("1"), afterTaxAssets: usd("1") }];
  assert.throws(
    () => calculateMortgageAssetConvergence({ ...base, samples: [...duplicate, ...duplicate] }),
    InvalidMortgageAssetConvergenceInputError,
  );
  assert.throws(
    () =>
      calculateMortgageAssetConvergence({
        ...base,
        samples: [
          ...duplicate,
          { date: "2029-01-01", mortgagePrincipal: usd("1"), afterTaxAssets: usd("1") },
        ],
      }),
    InvalidMortgageAssetConvergenceInputError,
  );
  assert.throws(
    () =>
      calculateMortgageAssetConvergence({
        ...base,
        samples: [
          {
            date: "2030-01-01",
            mortgagePrincipal: usd("1"),
            afterTaxAssets: { currency: "EUR", minor: "1" },
          },
        ],
      }),
    InvalidMortgageAssetConvergenceInputError,
  );
  assert.throws(
    () =>
      calculateMortgageAssetConvergence({ ...base, assumptionRevision: -1, samples: duplicate }),
    InvalidMortgageAssetConvergenceInputError,
  );
  assert.throws(
    () =>
      calculateMortgageAssetConvergence({
        ...base,
        samples: [{ date: "2030-01-01", mortgagePrincipal: usd("-1"), afterTaxAssets: usd("1") }],
      }),
    InvalidMortgageAssetConvergenceInputError,
  );
});

test("distinguishes unavailable from a known horizon with no crossing", () => {
  const unavailable = calculateMortgageAssetConvergence({
    ...base,
    samples: [{ date: "2030-01-01", mortgagePrincipal: usd("1000"), afterTaxAssets: null }],
  });
  assert.equal(unavailable.horizonStatus, "unavailable");
  const noCrossing = calculateMortgageAssetConvergence({
    ...base,
    samples: [{ date: "2030-01-01", mortgagePrincipal: usd("1000"), afterTaxAssets: usd("900") }],
  });
  assert.equal(noCrossing.horizonStatus, "not-covered-within-horizon");
});

test("requires bounded unique evidence and preserves zero debt coverage", () => {
  const samples = [{ date: "2030-01-01", mortgagePrincipal: usd("0"), afterTaxAssets: usd("0") }];
  for (const evidenceIds of [[], ["same", "same"], ["bad id"], ["x".repeat(129)]]) {
    assert.throws(
      () => calculateMortgageAssetConvergence({ ...base, samples, evidenceIds }),
      InvalidMortgageAssetConvergenceInputError,
    );
  }
  const result = calculateMortgageAssetConvergence({ ...base, samples });
  assert.equal(result.firstObservedCoverageOn, "2030-01-01");
  assert.deepEqual(result.samples[0].gap, usd("0"));
});
