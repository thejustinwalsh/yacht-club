import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluateSellRule,
  InvalidInvestmentRuleInputError,
  selectNewestEligibleInvestmentQuote,
  summarizeInvestmentLot,
  type InvestmentLotDto,
  type InvestmentQuoteDto,
} from "../src/index.ts";

function lot(overrides: Partial<InvestmentLotDto> = {}): InvestmentLotDto {
  return {
    id: "lot-1",
    assetId: "asset-1",
    acquiredOn: "2028-02-29",
    quantity: { atoms: "125", scale: 2 },
    costBasis: { currency: "USD", minor: "100" },
    ...overrides,
  };
}

function quote(overrides: Partial<InvestmentQuoteDto> = {}): InvestmentQuoteDto {
  return {
    assetId: "asset-1",
    unitPrice: { currency: "USD", minorAtoms: "200", scale: 2 },
    observedAt: "2028-03-01T12:00:00Z",
    source: "synthetic-market-feed",
    delayed: false,
    ...overrides,
  };
}

const evaluationTime = "2028-03-01T12:01:00Z";

test("a fresh at-or-above price rule creates an exact down-rounded per-lot proposal", () => {
  const result = evaluateSellRule({
    rule: {
      id: "rule-price",
      lotId: "lot-1",
      kind: "price-above",
      threshold: { currency: "USD", minorAtoms: "2", scale: 0 },
      sellFractionBps: 5_000,
    },
    lot: lot(),
    quote: quote(),
    evaluatedAt: evaluationTime,
    maxAgeSeconds: 60,
  });

  assert.equal(result.status, "met");
  assert.equal(result.freshness, "fresh");
  assert.deepEqual(result.operands.threshold, { currency: "USD", minorAtoms: "2", scale: 0 });
  assert.deepEqual(result.proposal?.quantity, { atoms: "625", scale: 3 });
  assert.equal(result.proposal?.quantityScaleLimit, 18);
  assert.equal(result.proposal?.quantityRounding, "exact");
  assert.deepEqual(result.proposal?.grossProceeds, { currency: "USD", minor: "1" });
  assert.equal(result.proposal?.grossRounding, "down");
  assert.equal(result.proposal?.taxEstimate, null);
  assert.equal(result.proposal?.netProceeds, null);
});

test("price-below equality is met, while a fresh unmet threshold remains explainable", () => {
  const shared = {
    id: "rule-below",
    lotId: "lot-1",
    kind: "price-below" as const,
    threshold: { currency: "USD", minorAtoms: "200", scale: 2 },
    sellFractionBps: 10_000,
  };
  assert.equal(evaluateSellRule({ rule: shared, lot: lot(), quote: quote(), evaluatedAt: evaluationTime, maxAgeSeconds: 60 }).status, "met");
  const notMet = evaluateSellRule({
    rule: { ...shared, threshold: { currency: "USD", minorAtoms: "199", scale: 2 } },
    lot: lot(), quote: quote(), evaluatedAt: evaluationTime, maxAgeSeconds: 60,
  });
  assert.equal(notMet.status, "not-met");
  assert.equal(notMet.reason, "not-met");
  assert.equal(notMet.proposal, null);
});

test("cost-basis multiple compares total exact value and rejects a zero-quantity basis shortcut", () => {
  const rule = { id: "rule-multiple", lotId: "lot-1", kind: "cost-basis-multiple" as const, multipleBps: 20_000, sellFractionBps: 2_500 };
  const met = evaluateSellRule({
    rule,
    lot: lot({ quantity: { atoms: "300", scale: 2 }, costBasis: { currency: "USD", minor: "2" } }),
    quote: quote(), evaluatedAt: evaluationTime, maxAgeSeconds: 60,
  });
  assert.equal(met.status, "met");
  assert.equal(met.operands.multipleBps, 20_000);
  assert.deepEqual(met.proposal?.quantity, { atoms: "75", scale: 2 });

  const zero = evaluateSellRule({ rule, lot: lot({ quantity: { atoms: "0", scale: 2 } }), quote: quote(), evaluatedAt: evaluationTime, maxAgeSeconds: 60 });
  assert.equal(zero.status, "unavailable");
  assert.equal(zero.reason, "zero-quantity");
});

test("sell fractions retain exact decimal precision through scale 18 and disclose an unavoidable down-round", () => {
  const shared = {
    id: "rule-fraction", lotId: "lot-1", kind: "price-above" as const,
    threshold: { currency: "USD", minorAtoms: "1", scale: 0 }, sellFractionBps: 2_500,
  };
  const exact = evaluateSellRule({
    rule: shared, lot: lot({ quantity: { atoms: "125", scale: 1 } }), quote: quote(), evaluatedAt: evaluationTime, maxAgeSeconds: 60,
  });
  assert.deepEqual(exact.proposal?.quantity, { atoms: "3125", scale: 3 });
  assert.equal(exact.proposal?.quantityRounding, "exact");

  const limited = evaluateSellRule({
    rule: { ...shared, sellFractionBps: 3_333 }, lot: lot({ quantity: { atoms: "10001", scale: 18 } }), quote: quote(), evaluatedAt: evaluationTime, maxAgeSeconds: 60,
  });
  assert.deepEqual(limited.proposal?.quantity, { atoms: "3333", scale: 18 });
  assert.equal(limited.proposal?.quantityRounding, "down");
});

test("unavailable, stale, and future quote states never produce a proposal", () => {
  const rule = { id: "rule-price", lotId: "lot-1", kind: "price-above" as const, threshold: { currency: "USD", minorAtoms: "1", scale: 0 }, sellFractionBps: 5_000 };
  const unavailable = evaluateSellRule({ rule, lot: lot(), evaluatedAt: evaluationTime, maxAgeSeconds: 60 });
  assert.deepEqual({ status: unavailable.status, freshness: unavailable.freshness, reason: unavailable.reason }, {
    status: "unavailable", freshness: "unavailable", reason: "quote-unavailable",
  });
  const stale = evaluateSellRule({
    rule, lot: lot(), quote: quote({ observedAt: "2028-03-01T11:59:59Z", delayed: true }), evaluatedAt: evaluationTime, maxAgeSeconds: 60,
  });
  assert.deepEqual({ status: stale.status, freshness: stale.freshness, proposal: stale.proposal }, { status: "stale", freshness: "stale", proposal: null });
  assert.throws(
    () => evaluateSellRule({ rule, lot: lot(), quote: quote({ observedAt: "2028-03-01T12:01:01Z" }), evaluatedAt: evaluationTime, maxAgeSeconds: 60 }),
    InvalidInvestmentRuleInputError,
  );
});

test("summary retains stale observed values but never labels them current or invents tax", () => {
  const summary = summarizeInvestmentLot({
    lot: lot(), quote: quote({ observedAt: "2028-03-01T11:59:00Z", delayed: true }), evaluatedAt: evaluationTime, maxAgeSeconds: 30,
  });
  assert.equal(summary.freshness, "stale");
  assert.deepEqual(summary.observedMarketValue, { currency: "USD", minor: "2" });
  assert.equal(summary.currentMarketValue, null);
  assert.equal(summary.currentUnrealizedGain, null);
  assert.deepEqual(summary.observedUnrealizedGain, { currency: "USD", minor: "-98" });
  assert.equal(summary.rounding, "down");
});

test("quote selection uses observation time, then trusted receipt time, then a stable exact-tie id", () => {
  const observedAt = "2028-03-01T12:00:00Z";
  const selected = selectNewestEligibleInvestmentQuote([
    { id: "quote-150", quote: quote({ observedAt, unitPrice: { currency: "USD", minorAtoms: "150", scale: 2 } }), createdAt: "2028-03-01T12:00:01Z" },
    { id: "quote-200", quote: quote({ observedAt, unitPrice: { currency: "USD", minorAtoms: "200", scale: 2 } }), createdAt: "2028-03-01T12:00:02Z" },
    { id: "future-observed", quote: quote({ observedAt: "2028-03-01T12:02:00Z" }), createdAt: "2028-03-01T12:00:03Z" },
    { id: "future-receipt", quote: quote({ observedAt }), createdAt: "2028-03-01T12:02:00Z" },
  ], evaluationTime);
  assert.equal(selected?.id, "quote-200");

  const stableTie = selectNewestEligibleInvestmentQuote([
    { id: "quote-b", quote: quote({ observedAt }), createdAt: "2028-03-01T12:00:02Z" },
    { id: "quote-a", quote: quote({ observedAt }), createdAt: "2028-03-01T12:00:02Z" },
  ], evaluationTime);
  assert.equal(stableTie?.id, "quote-a");
});

test("lot scope, asset identity, currency, scales, and RFC 3339 calendar facts fail closed", () => {
  const rule = { id: "rule-price", lotId: "other-lot", kind: "price-above" as const, threshold: { currency: "EUR", minorAtoms: "1", scale: 0 }, sellFractionBps: 5_000 };
  assert.throws(() => evaluateSellRule({ rule, lot: lot(), quote: quote(), evaluatedAt: evaluationTime, maxAgeSeconds: 60 }), InvalidInvestmentRuleInputError);
  assert.throws(() => evaluateSellRule({ ...({ rule: { ...rule, lotId: "lot-1", threshold: { currency: "USD", minorAtoms: "1", scale: 19 } }, lot: lot(), quote: quote(), evaluatedAt: evaluationTime, maxAgeSeconds: 60 }) }), InvalidInvestmentRuleInputError);
  assert.throws(() => summarizeInvestmentLot({ lot: lot(), quote: quote({ assetId: "other-asset" }), evaluatedAt: evaluationTime, maxAgeSeconds: 60 }), InvalidInvestmentRuleInputError);
  assert.throws(() => summarizeInvestmentLot({ lot: lot(), quote: quote({ unitPrice: { currency: "EUR", minorAtoms: "200", scale: 2 } }), evaluatedAt: evaluationTime, maxAgeSeconds: 60 }), InvalidInvestmentRuleInputError);
  assert.throws(() => summarizeInvestmentLot({ lot: lot(), quote: quote({ observedAt: "2028-02-30T12:00:00Z" }), evaluatedAt: evaluationTime, maxAgeSeconds: 60 }), InvalidInvestmentRuleInputError);
});
