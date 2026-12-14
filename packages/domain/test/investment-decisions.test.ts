import assert from "node:assert/strict";
import test from "node:test";

import {
  createInvestmentDecision,
  InvalidInvestmentDecisionError,
  InvalidInvestmentDecisionRequestError,
  parseRecordInvestmentDecisionRequest,
  type InvestmentLotDto,
  type InvestmentQuoteDto,
} from "../src/index.ts";

const recordedAt = "2028-03-01T12:01:00Z";

function lot(overrides: Partial<InvestmentLotDto> = {}): InvestmentLotDto {
  return {
    id: "lot-1", assetId: "asset-1", acquiredOn: "2028-02-29",
    quantity: { atoms: "125", scale: 2 }, costBasis: { currency: "USD", minor: "100" },
    ...overrides,
  };
}

function quote(overrides: Partial<InvestmentQuoteDto> = {}): InvestmentQuoteDto {
  return {
    assetId: "asset-1", unitPrice: { currency: "USD", minorAtoms: "200", scale: 2 },
    observedAt: "2028-03-01T12:00:00Z", source: "synthetic-market-feed", delayed: false,
    ...overrides,
  };
}

function rule() {
  return {
    id: "rule-1", lotId: "lot-1", kind: "price-above" as const,
    threshold: { currency: "USD", minorAtoms: "2", scale: 0 }, sellFractionBps: 5_000,
  };
}

function request() {
  return {
    householdId: "household-a", requestId: "decision-request-1", id: "decision-1", ruleId: "rule-1",
    expectedRuleRevision: 1, quoteId: "quote-1", choice: "consider-sale" as const, note: "Review at the next household check-in.",
  };
}

test("strict public decision parser preserves only the decision and revision guard", () => {
  assert.deepEqual(parseRecordInvestmentDecisionRequest(request()), request());
  assert.equal(parseRecordInvestmentDecisionRequest({ ...request(), quoteId: null, choice: "keep" }).quoteId, null);
});

test("public decision parser rejects authority, timestamps, evaluation injection, and malformed bounds", () => {
  for (const candidate of [
    { ...request(), actor: { subject: "injected" } },
    { ...request(), recordedAt },
    { ...request(), evaluation: { status: "met" } },
    { ...request(), expectedRuleRevision: 0 },
    { ...request(), quoteId: "" },
    { ...request(), choice: "sell-now" },
    { ...request(), note: "x".repeat(1_001) },
  ]) {
    assert.throws(() => parseRecordInvestmentDecisionRequest(candidate), InvalidInvestmentDecisionRequestError);
  }
});

test("consider-sale records immutable server-derived met evidence without creating an order", () => {
  const decision = createInvestmentDecision({
    id: "decision-1", ruleRevision: 2, quoteId: "quote-1", choice: "consider-sale", note: "Review at the next household check-in.",
    recordedAt, lot: lot(), rule: rule(), quote: quote(), maxQuoteAgeSeconds: 60,
  });
  assert.equal(decision.ruleId, "rule-1");
  assert.equal(decision.maxQuoteAgeSeconds, 60);
  assert.equal(decision.evaluation.status, "met");
  assert.deepEqual(decision.evaluation.proposal?.quantity, { atoms: "625", scale: 3 });
  assert.equal(Object.hasOwn(decision, "order"), false);
  assert.equal(Object.isFrozen(decision), true);
  assert.equal(Object.isFrozen(decision.evaluation), true);
  assert.throws(() => { (decision.lot.quantity as { atoms: string }).atoms = "1"; }, TypeError);
});

test("keep and revisit retain stale or unavailable evidence, while consider-sale requires a met proposal", () => {
  const stale = createInvestmentDecision({
    id: "decision-stale", ruleRevision: 1, quoteId: "quote-stale", choice: "revisit", note: "Wait for a current observation.",
    recordedAt, lot: lot(), rule: rule(), quote: quote({ observedAt: "2028-03-01T11:00:00Z", delayed: true }), maxQuoteAgeSeconds: 60,
  });
  assert.equal(stale.evaluation.status, "stale");
  const unavailable = createInvestmentDecision({
    id: "decision-unavailable", ruleRevision: 1, quoteId: null, choice: "keep", note: "No current quote.",
    recordedAt, lot: lot(), rule: rule(), maxQuoteAgeSeconds: 60,
  });
  assert.equal(unavailable.evaluation.status, "unavailable");
  assert.throws(
    () => createInvestmentDecision({
      id: "decision-invalid", ruleRevision: 1, quoteId: "quote-stale", choice: "consider-sale", note: "", 
      recordedAt, lot: lot(), rule: rule(), quote: quote({ observedAt: "2028-03-01T11:00:00Z" }), maxQuoteAgeSeconds: 60,
    }),
    InvalidInvestmentDecisionError,
  );
});

test("decision evidence requires matching quote identity and rule-scoped lot facts", () => {
  assert.throws(
    () => createInvestmentDecision({
      id: "decision-quote", ruleRevision: 1, quoteId: null, choice: "keep", note: "",
      recordedAt, lot: lot(), rule: rule(), quote: quote(), maxQuoteAgeSeconds: 60,
    }),
    InvalidInvestmentDecisionError,
  );
  assert.throws(
    () => createInvestmentDecision({
      id: "decision-lot", ruleRevision: 1, quoteId: "quote-1", choice: "keep", note: "",
      recordedAt, lot: lot({ id: "other-lot" }), rule: rule(), quote: quote(), maxQuoteAgeSeconds: 60,
    }),
    InvalidInvestmentDecisionError,
  );
});
