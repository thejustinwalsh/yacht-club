import assert from "node:assert/strict";
import test from "node:test";
import { prepareSaleEstimate } from "./sale-estimate-context.ts";
import type { HouseholdInvestmentBook } from "./investment-service.ts";
import type { StoredTaxAssumptions } from "../storage/index.ts";

const actor = { issuer: "test", subject: "owner" };
const metadata = (overrides: Record<string, unknown> = {}) => ({
  metadata: {
    lotId: "lot-1",
    accountId: "acct-1",
    assetTaxProfile: "taxable-security",
    adjustedCostBasis: { currency: "USD", minor: "7000" },
    source: "statement",
    holdingPeriodEvidence: {
      eligibleLongTermOn: "2028-01-01",
      policyId: "tax-policy",
      policyRevision: 1,
      sourceEvidenceId: "evidence-1",
    },
    ...overrides,
  },
  revision: 3,
  createdAt: "2028-01-01T00:00:00Z",
  createdBy: actor,
});

const assumptions = (overrides: Record<string, unknown> = {}): StoredTaxAssumptions => ({
  householdId: "household-1",
  revision: 1,
  recordedAt: "2028-01-01T00:00:00Z",
  recordedBy: actor,
  assumptions: {
    id: "tax-policy",
    effectiveFrom: "2027-01-01",
    effectiveThrough: null,
    status: "approved",
    assetTaxProfile: "taxable-security",
    accountIds: ["acct-1"],
    sourceEvidence: [
      {
        id: "evidence-1",
        title: "Policy",
        url: "https://example.test/policy",
        retrievedOn: "2027-01-01",
        effectiveFrom: "2027-01-01",
        effectiveThrough: null,
      },
    ],
    components: [],
    ...overrides,
  },
});

function book(overrides: Record<string, unknown> = {}): HouseholdInvestmentBook {
  const lot = {
    lot: {
      id: "lot-1",
      assetId: "asset-1",
      acquiredOn: "2027-01-01",
      quantity: { atoms: "10", scale: 0 },
      costBasis: { currency: "USD", minor: "7000" },
    },
    createdAt: "2027-01-01T00:00:00Z",
    createdBy: actor,
  };
  const proposal = {
    kind: "sell-proposal" as const,
    ruleId: "rule-1",
    lotId: "lot-1",
    assetId: "asset-1",
    asOf: "2028-01-01T00:00:00Z",
    source: "quote",
    observedAt: "2028-01-01T00:00:00Z",
    delayed: false,
    sellFractionBps: 5000,
    quantity: { atoms: "5", scale: 0 },
    quantityScaleLimit: 18,
    quantityRounding: "exact" as const,
    unitPrice: { currency: "USD", minorAtoms: "200000", scale: 2 },
    grossProceeds: { currency: "USD", minor: "10000" },
    grossRounding: "down" as const,
    taxEstimate: null,
    netProceeds: null,
  };
  return {
    householdId: "household-1",
    role: "owner",
    evaluatedAt: "2028-01-01T00:00:00Z",
    maxQuoteAgeSeconds: 900,
    book: {
      lots: [lot],
      quotes: [],
      rules: [
        {
          rule: {
            id: "rule-1",
            lotId: "lot-1",
            kind: "price-above",
            sellFractionBps: 5000,
            threshold: { currency: "USD", minorAtoms: "1000", scale: 2 },
          },
          revision: 2,
          createdAt: "2028-01-01T00:00:00Z",
          createdBy: actor,
          updatedAt: "2028-01-01T00:00:00Z",
          updatedBy: actor,
        },
      ],
      taxLotMetadata: [metadata()],
    },
    decisions: [],
    pendingRuleReview: null,
    lotSummaries: [],
    ruleEvaluations: [
      {
        rule: {
          rule: {
            id: "rule-1",
            lotId: "lot-1",
            kind: "price-above",
            sellFractionBps: 5000,
            threshold: { currency: "USD", minorAtoms: "1000", scale: 2 },
          },
          revision: 2,
          createdAt: "2028-01-01T00:00:00Z",
          createdBy: actor,
          updatedAt: "2028-01-01T00:00:00Z",
          updatedBy: actor,
        },
        quoteId: "quote-1",
        quoteMaxAgeSeconds: 900,
        evaluation: {
          ruleId: "rule-1",
          lotId: "lot-1",
          assetId: "asset-1",
          evaluatedAt: "2028-01-01T00:00:00Z",
          status: "met",
          freshness: "fresh",
          operands: {
            lotId: "lot-1",
            assetId: "asset-1",
            quantity: lot.lot.quantity,
            costBasis: lot.lot.costBasis,
            quote: null,
            threshold: null,
            multipleBps: null,
          },
          proposal,
          reason: null,
        },
        saleEconomics: null,
        basisEvidence: null,
      },
    ],
    ...overrides,
  } as HouseholdInvestmentBook;
}

function manualBook(overrides: Record<string, unknown> = {}): HouseholdInvestmentBook {
  const base = book();
  const quote = {
    assetId: "asset-1",
    unitPrice: { currency: "USD", minorAtoms: "200000", scale: 2 },
    observedAt: "2028-01-01T00:00:00Z",
    source: "synthetic quote",
    delayed: true,
  };
  return {
    ...base,
    book: {
      ...base.book,
      quotes: [{ id: "quote-1", quote, createdAt: quote.observedAt, createdBy: actor }],
    },
    lotSummaries: [
      {
        lot: base.book.lots[0]!,
        quoteId: "quote-1",
        summary: { freshness: "fresh", quote },
      } as HouseholdInvestmentBook["lotSummaries"][number],
    ],
    // The manual path must be independent of rule count and evaluation status.
    ruleEvaluations: [],
    ...overrides,
  };
}

test("selects the scoped approved assumptions and recomputes economics", () => {
  const result = prepareSaleEstimate({
    book: book(),
    assumptions: [assumptions()],
    ruleId: "rule-1",
    saleOn: "2027-06-01",
    fees: { currency: "USD", minor: "100" },
  });
  assert.equal(result.status, "ready");
  if (result.status !== "ready") return;
  assert.equal(result.accountId, "acct-1");
  assert.equal(result.economics.proceedsAfterFees?.minor, "9900");
  assert.equal(result.holdingPeriod, "short-term");
  assert.equal(result.provenance.saleOn, "2027-06-01");
  assert.equal(result.provenance.ruleRevision, 2);
});

test("sale dates cannot precede the acquired lot, while same-day scenarios remain valid", () => {
  const input = { book: book(), assumptions: [assumptions()], ruleId: "rule-1", fees: null };
  assert.deepEqual(prepareSaleEstimate({ ...input, saleOn: "2026-12-31" }), {
    status: "blocked",
    reason: "sale-before-acquisition",
  });
  assert.equal(prepareSaleEstimate({ ...input, saleOn: "2027-01-01" }).status, "ready");
});

test("blocks ambiguous assumptions and mismatched holding policy evidence", () => {
  const ambiguous = prepareSaleEstimate({
    book: book(),
    assumptions: [assumptions(), assumptions({ id: "other-policy" })],
    ruleId: "rule-1",
    saleOn: "2028-02-01",
    fees: null,
  });
  assert.deepEqual(ambiguous, { status: "blocked", reason: "assumptions-ambiguous" });
  const mismatched = prepareSaleEstimate({
    book: book({
      book: {
        ...book().book,
        taxLotMetadata: [
          metadata({
            holdingPeriodEvidence: {
              eligibleLongTermOn: "2028-01-01",
              policyId: "other",
              policyRevision: 1,
              sourceEvidenceId: "evidence-1",
            },
          }),
        ],
      },
    }),
    assumptions: [assumptions()],
    ruleId: "rule-1",
    saleOn: "2028-02-01",
    fees: null,
  });
  assert.equal(mismatched.status, "ready");
  if (mismatched.status === "ready") assert.equal(mismatched.holdingPeriod, "unknown");
});

test("blocks missing basis metadata and unknown asset profile", () => {
  const missing = prepareSaleEstimate({
    book: book({ book: { ...book().book, taxLotMetadata: [] } }),
    assumptions: [assumptions()],
    ruleId: "rule-1",
    saleOn: "2028-02-01",
    fees: null,
  });
  assert.deepEqual(missing, { status: "blocked", reason: "metadata-missing" });
  const unknown = prepareSaleEstimate({
    book: book({
      book: { ...book().book, taxLotMetadata: [metadata({ assetTaxProfile: "unknown" })] },
    }),
    assumptions: [assumptions()],
    ruleId: "rule-1",
    saleOn: "2028-02-01",
    fees: null,
  });
  assert.deepEqual(unknown, { status: "blocked", reason: "unknown-asset-tax-profile" });
});

test("manual exact-quantity estimate needs a fresh lot quote, not a fired sell rule", () => {
  const selectedBook = manualBook();
  const result = prepareSaleEstimate({
    book: selectedBook,
    assumptions: [assumptions()],
    ruleId: null,
    expectedRuleRevision: null,
    lotId: "lot-1",
    quoteId: "quote-1",
    saleQuantity: { atoms: "250", scale: 2 },
    saleOn: "2028-02-01",
    fees: { currency: "USD", minor: "100" },
  });
  assert.equal(result.status, "ready");
  if (result.status !== "ready") return;
  assert.deepEqual(result.economics.quantity, { atoms: "250", scale: 2 });
  assert.deepEqual(result.economics.grossProceeds, { currency: "USD", minor: "5000" });
  assert.deepEqual(result.economics.allocatedBasis, { currency: "USD", minor: "1750" });
  assert.deepEqual(result.economics.remainingBasis, { currency: "USD", minor: "5250" });
  assert.equal(result.provenance.ruleId, null);
  assert.equal(result.provenance.ruleRevision, null);
  assert.equal(result.provenance.quoteId, "quote-1");

  assert.deepEqual(
    prepareSaleEstimate({
      book: manualBook({
        lotSummaries: [
          {
            lot: selectedBook.book.lots[0]!,
            quoteId: "quote-1",
            summary: { freshness: "stale", quote: selectedBook.book.quotes[0]!.quote },
          } as HouseholdInvestmentBook["lotSummaries"][number],
        ],
      }),
      assumptions: [assumptions()],
      ruleId: null,
      expectedRuleRevision: null,
      lotId: "lot-1",
      quoteId: "quote-1",
      saleQuantity: { atoms: "250", scale: 2 },
      saleOn: "2028-02-01",
      fees: null,
    }),
    { status: "blocked", reason: "quote-stale" },
  );
  assert.deepEqual(
    prepareSaleEstimate({
      book: selectedBook,
      assumptions: [assumptions()],
      ruleId: null,
      expectedRuleRevision: null,
      lotId: "lot-1",
      quoteId: "wrong-quote",
      saleQuantity: { atoms: "250", scale: 2 },
      saleOn: "2028-02-01",
      fees: null,
    }),
    { status: "blocked", reason: "quote-unavailable" },
  );
  assert.deepEqual(
    prepareSaleEstimate({
      book: selectedBook,
      assumptions: [assumptions()],
      ruleId: null,
      expectedRuleRevision: null,
      lotId: "lot-1",
      quoteId: "quote-1",
      saleQuantity: { atoms: "1001", scale: 2 },
      saleOn: "2028-02-01",
      fees: null,
    }),
    { status: "blocked", reason: "quantity-exceeds-available" },
  );
});

test("manual quantity estimate blocks currency mismatches instead of inferring conversion", () => {
  const input = {
    assumptions: [assumptions()],
    ruleId: null,
    expectedRuleRevision: null,
    lotId: "lot-1",
    quoteId: "quote-1",
    saleQuantity: { atoms: "250", scale: 2 },
    saleOn: "2028-02-01",
  } as const;
  const base = manualBook();
  const changedQuote = {
    ...base.book.quotes[0]!,
    quote: {
      ...base.book.quotes[0]!.quote,
      unitPrice: { currency: "EUR", minorAtoms: "200000", scale: 2 },
    },
  };
  const changedSummary = {
    ...base.lotSummaries[0]!,
    summary: { freshness: "fresh", quote: changedQuote.quote },
  } as HouseholdInvestmentBook["lotSummaries"][number];
  assert.deepEqual(
    prepareSaleEstimate({
      ...input,
      book: {
        ...base,
        book: { ...base.book, quotes: [changedQuote] },
        lotSummaries: [changedSummary],
      },
      fees: null,
    }),
    { status: "blocked", reason: "currency-mismatch" },
  );
  assert.deepEqual(
    prepareSaleEstimate({
      ...input,
      book: base,
      fees: { currency: "EUR", minor: "0" },
    }),
    { status: "blocked", reason: "currency-mismatch" },
  );
});
