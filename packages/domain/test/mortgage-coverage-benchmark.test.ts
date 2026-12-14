import assert from "node:assert/strict";
import test from "node:test";

import { createMortgageCoverageBenchmark } from "../src/mortgage-coverage-benchmark.ts";
import { projectFixedRateMortgage } from "../src/mortgage-projection.ts";
import type { MortgageCoverageBenchmarkInput } from "../src/mortgage-coverage-benchmark.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const now = "2030-01-01T12:00:00.000Z";
const projection = projectFixedRateMortgage({
  principal: usd("100000"),
  annualInterestRatePercent: "0",
  monthlyPrincipalAndInterest: usd("10000"),
  monthlyEscrow: usd("0"),
  extraMonthlyPrincipal: usd("0"),
  firstPaymentOn: "2030-02-01",
  maxPayments: 12,
});
const base: MortgageCoverageBenchmarkInput = {
  mortgageId: "mortgage-primary",
  strategyRevision: 4,
  statementRevision: 7,
  statementOn: "2030-01-01",
  openingPrincipal: usd("100000"),
  projection,
  coverage: {
    strategyRevision: 4,
    statementRevision: 7,
    evaluatedAt: "2030-01-01T11:00:00.000Z",
    expiresAt: "2030-01-02T11:00:00.000Z",
    alreadyAllocatedToGoal: usd("9007199254740993000"),
    allocatedToGoal: usd("7"),
  },
  now,
};

test("holds exact current eligible goal funds constant across mortgage samples", () => {
  const result = createMortgageCoverageBenchmark(base);
  assert.ok(result);
  assert.equal(result.assumptionRevision, 4);
  assert.deepEqual(result.evidenceIds, [
    "mortgage:mortgage-primary:statement:7",
    "coverage:4:2030-01-01T11:00:00.000Z",
  ]);
  assert.equal(result.samples.length, projection.rows.length + 1);
  assert.deepEqual(result.samples[0]?.afterTaxAssets, usd("9007199254740993007"));
  assert.deepEqual(result.samples.at(-1)?.afterTaxAssets, usd("9007199254740993007"));
  assert.deepEqual(result.samples[0]?.mortgagePrincipal, usd("100000"));
  assert.deepEqual(result.samples[1]?.mortgagePrincipal, usd("90000"));
});

test("keeps a known zero benchmark as zero and reports observed crossing", () => {
  const result = createMortgageCoverageBenchmark({
    ...base,
    coverage: {
      ...base.coverage!,
      alreadyAllocatedToGoal: usd("0"),
      allocatedToGoal: usd("0"),
    },
  });
  assert.ok(result);
  assert.deepEqual(result.samples[0]?.afterTaxAssets, usd("0"));
  assert.equal(result.horizonStatus, "covered-within-horizon");
  assert.equal(result.firstObservedCoverageOn, projection.payoffOn);
});

test("returns unknown for missing, expired, future, or revision-mismatched coverage", () => {
  assert.equal(createMortgageCoverageBenchmark({ ...base, coverage: null }), null);
  assert.equal(
    createMortgageCoverageBenchmark({
      ...base,
      coverage: { ...base.coverage!, expiresAt: now },
    }),
    null,
  );
  assert.equal(
    createMortgageCoverageBenchmark({
      ...base,
      coverage: { ...base.coverage!, evaluatedAt: "2030-01-01T12:00:01.000Z" },
    }),
    null,
  );
  assert.equal(
    createMortgageCoverageBenchmark({
      ...base,
      coverage: { ...base.coverage!, strategyRevision: 3 },
    }),
    null,
  );
  assert.equal(
    createMortgageCoverageBenchmark({
      ...base,
      coverage: { ...base.coverage!, statementRevision: 6 },
    }),
    null,
  );
});

test("returns unknown for unlike currencies or malformed amortization rows", () => {
  assert.equal(
    createMortgageCoverageBenchmark({
      ...base,
      coverage: { ...base.coverage!, allocatedToGoal: { currency: "EUR", minor: "1" } },
    }),
    null,
  );
  const firstRow = projection.rows[0];
  assert.ok(firstRow);
  assert.equal(
    createMortgageCoverageBenchmark({
      ...base,
      projection: { ...projection, rows: [{ ...firstRow, openingPrincipal: usd("99999") }] },
    }),
    null,
  );
  assert.equal(
    createMortgageCoverageBenchmark({
      ...base,
      projection: { ...projection, rows: [firstRow, firstRow] },
    }),
    null,
  );
});
