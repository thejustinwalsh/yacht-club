import assert from "node:assert/strict";
import test from "node:test";

import {
  calculatePortfolioSaleCoverage,
  InvalidPortfolioSaleCoverageInputError,
} from "../src/portfolio-sale-coverage.ts";
import type { TaxAssumptionSetDto } from "../src/tax-assumptions.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const assumptions: TaxAssumptionSetDto = {
  id: "tax-2028",
  effectiveFrom: "2028-01-01",
  effectiveThrough: null,
  status: "approved",
  assetTaxProfile: "taxable-security",
  accountIds: ["brokerage"],
  sourceEvidence: [
    {
      id: "rule-2028",
      title: "Synthetic tax rule",
      url: "https://example.com/rule-2028",
      retrievedOn: "2028-01-01",
      effectiveFrom: "2028-01-01",
      effectiveThrough: null,
    },
  ],
  components: [
    {
      id: "federal",
      jurisdiction: "US",
      treatment: "supported",
      sourceEvidenceId: "rule-2028",
      shortTermRateBps: 1000,
      longTermRateBps: 500,
    },
  ],
};

function lot(id: string, overrides: Record<string, unknown> = {}) {
  return {
    lot: {
      id,
      assetId: `asset-${id}`,
      acquiredOn: "2027-01-01",
      quantity: { atoms: "10", scale: 0 },
      costBasis: usd("10000"),
    },
    accountId: "brokerage",
    quote: {
      id: `quote-${id}`,
      quote: {
        assetId: `asset-${id}`,
        unitPrice: { currency: "USD", minorAtoms: "1500", scale: 0 },
        observedAt: "2028-06-01T12:00:00Z",
        source: "Synthetic quote",
        delayed: false,
      },
      createdAt: "2028-06-01T12:00:01Z",
    },
    fees: usd("100"),
    assetTaxProfile: "taxable-security" as const,
    holdingPeriod: "long-term" as const,
    assumptions,
    ...overrides,
  };
}

test("aggregates exact full-lot gross, fees, tax, and net proceeds", () => {
  const result = calculatePortfolioSaleCoverage({
    saleOn: "2028-06-01",
    lots: [lot("one"), lot("two")],
    evaluatedAt: "2028-06-01T13:00:00Z",
    maxQuoteAgeSeconds: 86400,
  });
  assert.equal(result.kind, "estimated");
  if (result.kind !== "estimated") return;
  assert.deepEqual(result.grossProceeds, usd("30000"));
  assert.deepEqual(result.fees, usd("200"));
  assert.deepEqual(result.totalTax, usd("490"));
  assert.deepEqual(result.netProceeds, usd("29310"));
  assert.deepEqual(result.provenance.quoteIds, ["quote-one", "quote-two"]);
});

test("blocks the whole aggregate when one lot lacks usable evidence", () => {
  const result = calculatePortfolioSaleCoverage({
    saleOn: "2028-06-01",
    lots: [
      lot("one"),
      lot("two", {
        quote: {
          ...lot("two").quote,
          quote: { ...lot("two").quote.quote, observedAt: "2028-05-01T12:00:00Z" },
        },
      }),
    ],
    evaluatedAt: "2028-06-01T13:00:00Z",
    maxQuoteAgeSeconds: 86400,
  });
  assert.equal(result.kind, "blocked");
  if (result.kind !== "blocked") return;
  assert.deepEqual(result.lots, [{ lotId: "two", reasons: ["quote-stale"] }]);
  assert.equal("netProceeds" in result, false);
});

test("rejects duplicate lots and mixed quote currencies", () => {
  assert.throws(
    () =>
      calculatePortfolioSaleCoverage({
        saleOn: "2028-06-01",
        lots: [lot("one"), lot("one")],
        evaluatedAt: "2028-06-01T13:00:00Z",
        maxQuoteAgeSeconds: 86400,
      }),
    InvalidPortfolioSaleCoverageInputError,
  );
  assert.throws(
    () =>
      calculatePortfolioSaleCoverage({
        saleOn: "2028-06-01",
        lots: [
          lot("one"),
          lot("two", {
            quote: {
              ...lot("two").quote,
              quote: {
                ...lot("two").quote.quote,
                unitPrice: { currency: "EUR", minorAtoms: "1500", scale: 0 },
              },
            },
          }),
        ],
        evaluatedAt: "2028-06-01T13:00:00Z",
        maxQuoteAgeSeconds: 86400,
      }),
    InvalidPortfolioSaleCoverageInputError,
  );
});

test("losses receive no fabricated tax credit", () => {
  const result = calculatePortfolioSaleCoverage({
    saleOn: "2028-06-01",
    lots: [lot("loss", { lot: { ...lot("loss").lot, costBasis: usd("20000") } })],
    evaluatedAt: "2028-06-01T13:00:00Z",
    maxQuoteAgeSeconds: 86400,
  });
  assert.equal(result.kind, "estimated");
  if (result.kind !== "estimated") return;
  assert.deepEqual(result.grossProceeds, usd("15000"));
  assert.deepEqual(result.totalTax, usd("0"));
  assert.deepEqual(result.netProceeds, usd("14900"));
  assert.equal(result.lots[0]?.tax.lossBenefitExcluded, true);
});

test("blocks missing assumptions, fees, stale dates, and mismatched quote assets per lot", () => {
  const missingAssumptions = calculatePortfolioSaleCoverage({
    saleOn: "2028-06-01",
    lots: [lot("missing", { assumptions: null })],
    evaluatedAt: "2028-06-01T13:00:00Z",
    maxQuoteAgeSeconds: 86400,
  });
  assert.deepEqual(missingAssumptions.kind, "blocked");
  if (missingAssumptions.kind === "blocked") {
    assert.deepEqual(missingAssumptions.lots[0]?.reasons, ["missing-assumptions"]);
  }

  const unknownFees = calculatePortfolioSaleCoverage({
    saleOn: "2028-06-01",
    lots: [lot("fees", { fees: null })],
    evaluatedAt: "2028-06-01T13:00:00Z",
    maxQuoteAgeSeconds: 86400,
  });
  assert.deepEqual(unknownFees.kind, "blocked");
  if (unknownFees.kind === "blocked")
    assert.deepEqual(unknownFees.lots[0]?.reasons, ["fees-unknown", "gain-unknown"]);

  const invalidDate = calculatePortfolioSaleCoverage({
    saleOn: "not-a-date",
    lots: [lot("date")],
    evaluatedAt: "2028-06-01T13:00:00Z",
    maxQuoteAgeSeconds: 86400,
  });
  assert.deepEqual(invalidDate.kind, "blocked");
  if (invalidDate.kind === "blocked")
    assert.deepEqual(invalidDate.lots[0]?.reasons, ["invalid-sale-date"]);

  const mismatchedAsset = calculatePortfolioSaleCoverage({
    saleOn: "2028-06-01",
    lots: [
      lot("asset", {
        quote: {
          ...lot("asset").quote,
          quote: { ...lot("asset").quote.quote, assetId: "different-asset" },
        },
      }),
    ],
    evaluatedAt: "2028-06-01T13:00:00Z",
    maxQuoteAgeSeconds: 86400,
  });
  assert.deepEqual(mismatchedAsset.kind, "blocked");
  if (mismatchedAsset.kind === "blocked")
    assert.deepEqual(mismatchedAsset.lots[0]?.reasons, ["quote-invalid"]);

  const missingQuote = calculatePortfolioSaleCoverage({
    saleOn: "2028-06-01",
    lots: [lot("unquoted", { quote: null })],
    evaluatedAt: "2028-06-01T13:00:00Z",
    maxQuoteAgeSeconds: 86400,
  });
  assert.deepEqual(missingQuote.kind, "blocked");
  if (missingQuote.kind === "blocked")
    assert.deepEqual(missingQuote.lots[0]?.reasons, ["quote-unavailable"]);
});
