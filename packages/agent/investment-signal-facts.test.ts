import assert from "node:assert/strict";
import test from "node:test";
import type { HouseholdInvestmentBook } from "../server/investment-service.ts";
import { answerInvestmentSignalFact } from "./investment-signal-facts.ts";

const evaluatedAt = "2026-10-01T12:00:00.000Z";
const quote = {
  assetId: "asset-fund",
  unitPrice: { currency: "USD", minorAtoms: "12500", scale: 2 },
  observedAt: "2026-10-01T11:58:00.000Z",
  source: "synthetic-test",
  delayed: false,
};

function snapshot(
  statuses: readonly ("met" | "not-met" | "stale" | "unavailable")[],
  price = quote.unitPrice,
  threshold = { currency: "USD", minorAtoms: "12000", scale: 2 },
): HouseholdInvestmentBook {
  const rules = statuses.map((_, index) => ({
    rule: {
      id: `rule-${index}`,
      lotId: `lot-${index}`,
      kind: "price-above" as const,
      threshold,
      sellFractionBps: 2_500,
    },
    revision: index + 1,
    createdAt: evaluatedAt,
    createdBy: { kind: "user", id: "synthetic" },
    updatedAt: evaluatedAt,
    updatedBy: { kind: "user", id: "synthetic" },
  }));
  const lots = rules.map((entry, index) => ({
    lot: {
      id: entry.rule.lotId,
      assetId: "asset-fund",
      acquiredOn: "2025-01-01",
      quantity: { atoms: "200", scale: 0 },
      costBasis: { currency: "USD", minor: "200000" },
    },
    createdAt: evaluatedAt,
    createdBy: { kind: "user", id: "synthetic" },
  }));
  const ruleEvaluations = rules.map((entry, index) => {
    const status = statuses[index]!;
    const evaluation = {
      ruleId: entry.rule.id,
      lotId: entry.rule.lotId,
      assetId: "asset-fund",
      evaluatedAt,
      status,
      freshness: status === "stale" ? "stale" : status === "unavailable" ? "unavailable" : "fresh",
      operands: {
        lotId: entry.rule.lotId,
        assetId: "asset-fund",
        quantity: { atoms: "200", scale: 0 },
        costBasis: { currency: "USD", minor: "200000" },
        quote: status === "unavailable" ? null : { ...quote, unitPrice: price },
        threshold: entry.rule.threshold,
        multipleBps: null,
      },
      proposal: status === "met" ? { kind: "sell-proposal" } : null,
      reason:
        status === "met"
          ? null
          : status === "not-met"
            ? "not-met"
            : status === "stale"
              ? "quote-stale"
              : "quote-unavailable",
    } as const;
    return {
      rule: entry,
      quoteId: status === "unavailable" ? null : `quote-${index}`,
      evaluation,
      saleEconomics: null,
      basisEvidence: null,
    };
  });
  return {
    householdId: "synthetic-household",
    role: "read-only",
    evaluatedAt,
    maxQuoteAgeSeconds: 900,
    book: { lots, quotes: [], rules, taxLotMetadata: [] },
    decisions: [],
    lotSummaries: [],
    ruleEvaluations,
  } as unknown as HouseholdInvestmentBook;
}

test("fresh met trigger explains observed comparison and the Investments next step", () => {
  const answer = answerInvestmentSignalFact(snapshot(["met"]));
  assert.match(answer.text, /1 met, 0 not met, 0 stale, and 0 unavailable/);
  assert.match(answer.text, /observed USD 1\.25.*requires a price at or above USD 1\.2/);
  assert.match(answer.text, /Review the named holding in Investments/);
  assert.equal(answer.source.rules[0]?.ruleRevision, 1);
  assert.equal(answer.source.rules[0]?.quoteId, "quote-0");
});

test("stale signals never claim a trigger is currently met", () => {
  const answer = answerInvestmentSignalFact(snapshot(["stale"]));
  assert.match(answer.text, /1 stale/);
  assert.match(answer.text, /does not establish whether the trigger is met now/);
  assert.doesNotMatch(answer.text, /is met:/);
});

test("mixed outcomes include concise details for no more than three rules", () => {
  const answer = answerInvestmentSignalFact(snapshot(["not-met", "stale", "unavailable", "met"]));
  assert.match(answer.text, /1 met, 1 not met, 1 stale, and 1 unavailable/);
  assert.match(answer.text, /1 more saved trigger is included/);
  assert.equal(answer.source.rules.length, 4);
  assert.deepEqual(
    answer.source.rules.map((entry) => entry.ruleId),
    ["rule-0", "rule-1", "rule-2", "rule-3"],
  );
  assert.match(answer.text, /Price-above trigger for asset-fund is met/);
});

test("unit prices respect currency minor digits and retained fractional precision", () => {
  const usd = answerInvestmentSignalFact(
    snapshot(
      ["met"],
      { currency: "USD", minorAtoms: "20000", scale: 0 },
      { currency: "USD", minorAtoms: "19000", scale: 0 },
    ),
  );
  assert.match(usd.text, /observed USD 200.*requires a price at or above USD 190/);

  const fractional = answerInvestmentSignalFact(
    snapshot(
      ["met"],
      { currency: "USD", minorAtoms: "12345", scale: 2 },
      { currency: "USD", minorAtoms: "12000", scale: 2 },
    ),
  );
  assert.match(fractional.text, /observed USD 1\.2345.*requires a price at or above USD 1\.2/);

  const jpy = answerInvestmentSignalFact(
    snapshot(
      ["met"],
      { currency: "JPY", minorAtoms: "200", scale: 0 },
      { currency: "JPY", minorAtoms: "190", scale: 0 },
    ),
  );
  assert.match(jpy.text, /observed JPY 200.*requires a price at or above JPY 190/);

  const kwd = answerInvestmentSignalFact(
    snapshot(
      ["met"],
      { currency: "KWD", minorAtoms: "2000", scale: 0 },
      { currency: "KWD", minorAtoms: "1900", scale: 0 },
    ),
  );
  assert.match(kwd.text, /observed KWD 2.*requires a price at or above KWD 1\.9/);
});

test("missing snapshot and empty configured rule set are distinct", () => {
  const missing = answerInvestmentSignalFact(null);
  assert.match(missing.text, /unavailable because no investment snapshot/);
  assert.equal(missing.source.evaluatedAt, null);
  const empty = answerInvestmentSignalFact(snapshot([]));
  assert.match(empty.text, /No investment signals are configured/);
});
