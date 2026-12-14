import assert from "node:assert/strict";
import test from "node:test";

import {
  InvalidInvestmentRequestError,
  parseAppendInvestmentQuoteRequest,
  parseSaveInvestmentLotRequest,
  parseSaveSellRuleRequest,
} from "../src/index.ts";

function lotRequest() {
  return {
    householdId: "household-a",
    requestId: "request-lot-1",
    lot: {
      id: "lot-1",
      assetId: "asset-1",
      acquiredOn: "2028-02-29",
      quantity: { atoms: "125", scale: 2 },
      costBasis: { currency: "USD", minor: "100" },
    },
  };
}

function quoteRequest() {
  return {
    householdId: "household-a",
    requestId: "request-quote-1",
    id: "quote-1",
    quote: {
      assetId: "asset-1",
      unitPrice: { currency: "USD", minorAtoms: "200", scale: 2 },
      observedAt: "2028-03-01T12:00:00Z",
      source: "synthetic-market-feed",
      delayed: false,
    },
  };
}

function ruleRequest() {
  return {
    householdId: "household-a",
    requestId: "request-rule-1",
    rule: {
      id: "rule-1",
      lotId: "lot-1",
      kind: "price-above",
      threshold: { currency: "USD", minorAtoms: "200", scale: 2 },
      sellFractionBps: 2_500,
    },
    expectedRevision: 0,
  };
}

test("strict investment request parsers preserve canonical immutable domain DTOs", () => {
  assert.deepEqual(parseSaveInvestmentLotRequest(lotRequest()), lotRequest());
  assert.deepEqual(parseAppendInvestmentQuoteRequest(quoteRequest()), quoteRequest());
  assert.deepEqual(parseSaveSellRuleRequest(ruleRequest()), ruleRequest());
  const multiple = parseSaveSellRuleRequest({
    ...ruleRequest(),
    rule: { id: "rule-multiple", lotId: "lot-1", kind: "cost-basis-multiple", multipleBps: 20_000, sellFractionBps: 10_000 },
    expectedRevision: 4,
  });
  assert.deepEqual(multiple.rule, { id: "rule-multiple", lotId: "lot-1", kind: "cost-basis-multiple", multipleBps: 20_000, sellFractionBps: 10_000 });
});

test("lot parser rejects authority injection, malformed nested facts, and non-real dates", () => {
  for (const candidate of [
    { ...lotRequest(), actor: { subject: "injected" } },
    { ...lotRequest(), lot: { ...lotRequest().lot, quantity: { atoms: "1", scale: 2, role: "owner" } } },
    { ...lotRequest(), lot: { ...lotRequest().lot, acquiredOn: "2028-02-30" } },
    { ...lotRequest(), lot: { ...lotRequest().lot, quantity: { atoms: "01", scale: 2 } } },
    { ...lotRequest(), lot: { ...lotRequest().lot, costBasis: { currency: "usd", minor: "1" } } },
  ]) {
    assert.throws(() => parseSaveInvestmentLotRequest(candidate), InvalidInvestmentRequestError);
  }
});

test("quote parser rejects supplied server times, authority fields, invalid instants, and oversized exact values", () => {
  for (const candidate of [
    { ...quoteRequest(), createdAt: "2028-03-01T12:00:00Z" },
    { ...quoteRequest(), quote: { ...quoteRequest().quote, actor: { issuer: "injected" } } },
    { ...quoteRequest(), quote: { ...quoteRequest().quote, observedAt: "2028-02-30T12:00:00Z" } },
    { ...quoteRequest(), quote: { ...quoteRequest().quote, observedAt: "2028-03-01T12:00:00+24:00" } },
    { ...quoteRequest(), quote: { ...quoteRequest().quote, unitPrice: { currency: "USD", minorAtoms: "9".repeat(31), scale: 2 } } },
  ]) {
    assert.throws(() => parseAppendInvestmentQuoteRequest(candidate), InvalidInvestmentRequestError);
  }
});

test("sell rule parser keeps revision zero as the explicit create revision and rejects invalid concurrency or injected fields", () => {
  assert.equal(parseSaveSellRuleRequest(ruleRequest()).expectedRevision, 0);
  for (const candidate of [
    { ...ruleRequest(), expectedRevision: null },
    { ...ruleRequest(), expectedRevision: -1 },
    { ...ruleRequest(), expectedRevision: 0.5 },
    { ...ruleRequest(), expectedRevision: Number.MAX_SAFE_INTEGER + 1 },
    { ...ruleRequest(), requestId: "", actor: { subject: "injected" } },
    { ...ruleRequest(), rule: { ...ruleRequest().rule, threshold: { currency: "USD", minorAtoms: "1", scale: 2 }, multipleBps: 20_000 } },
  ]) {
    assert.throws(() => parseSaveSellRuleRequest(candidate), InvalidInvestmentRequestError);
  }
});

test("request parsers reject non-plain objects before reading inherited fields", () => {
  const inherited = Object.create({ householdId: "household-a" }) as Record<string, unknown>;
  inherited.requestId = "request-lot-1";
  inherited.lot = lotRequest().lot;
  assert.throws(() => parseSaveInvestmentLotRequest(inherited), InvalidInvestmentRequestError);
});
