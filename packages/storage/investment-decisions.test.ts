import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import {
  InvestmentDecisionEvidenceConflictError,
  InvestmentRequestConflictError,
  openStorage,
} from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const anotherActor = { issuer: "https://access.example.test", subject: "editor" };

function temporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-investment-decisions-"));
  return { path: join(directory, "ledger.sqlite"), dispose: () => rmSync(directory, { recursive: true, force: true }) };
}

const lot = {
  id: "lot-gld", assetId: "GLD", acquiredOn: "2028-01-15",
  quantity: { atoms: "125000", scale: 3 }, costBasis: { currency: "USD", minor: "210000" },
} as const;

const rule = {
  id: "rule-gld", lotId: "lot-gld", kind: "price-above" as const,
  threshold: { currency: "USD", minorAtoms: "240000", scale: 2 }, sellFractionBps: 2500,
} as const;

function quote(observedAt: string, minorAtoms: string = "250000") {
  return {
    assetId: "GLD", unitPrice: { currency: "USD", minorAtoms, scale: 2 }, observedAt,
    source: "synthetic-observation", delayed: true,
  } as const;
}

function seed(storage: ReturnType<typeof openStorage>, householdId = "household-a") {
  storage.createHousehold({ id: householdId, name: householdId });
  storage.saveInvestmentLot({ householdId, lot, actor });
  storage.appendInvestmentQuote({ householdId, id: "quote-a", quote: quote("2028-03-01T12:00:00Z"), actor });
  storage.appendInvestmentQuote({ householdId, id: "quote-b", quote: quote("2028-03-01T12:01:00Z"), actor });
  return storage.saveSellRule({ householdId, rule, expectedRevision: 0, actor });
}

function decisionInput(overrides: Record<string, unknown> = {}) {
  return {
    householdId: "household-a",
    requestId: "decision-request-a",
    id: "decision-a",
    ruleId: "rule-gld",
    expectedRuleRevision: 1,
    quoteId: "quote-b",
    choice: "consider-sale" as const,
    note: "Threshold reached.",
    actor,
    maxQuoteAgeSeconds: 3_600,
    clock: () => "2028-03-01T12:05:00Z",
    ...overrides,
  };
}

test("records server-derived evidence once and replays it after later rule and quote changes", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    seed(storage);
    const created = storage.recordInvestmentDecision(decisionInput());
    assert.equal(created.replayed, false);
    assert.equal(created.decision.evaluation.status, "met");
    assert.equal(created.decision.evaluation.proposal?.kind, "sell-proposal");
    assert.equal(created.decision.quoteId, "quote-b");

    storage.saveSellRule({
      householdId: "household-a",
      rule: { ...rule, threshold: { currency: "USD", minorAtoms: "260000", scale: 2 } },
      expectedRevision: 1,
      actor,
    });
    storage.appendInvestmentQuote({
      householdId: "household-a", id: "quote-c", quote: quote("2028-03-01T12:04:00Z", "270000"), actor,
    });
    const replay = storage.recordInvestmentDecision(decisionInput());
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.decision, created.decision);
    assert.equal(storage.listInvestmentDecisions("household-a").length, 1);
    assert.equal(
      storage.forHousehold("household-a").listAuditEvents().filter((event) => event.action === "investment-decision.recorded").length,
      1,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("rejects stale rule and quote evidence atomically, including deterministic newer-quote ties", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    seed(storage);
    storage.appendInvestmentQuote({
      householdId: "household-a", id: "quote-0", quote: quote("2028-03-01T12:01:00Z"), actor,
    });
    assert.throws(
      () => storage.recordInvestmentDecision(decisionInput()),
      InvestmentDecisionEvidenceConflictError,
    );
    assert.throws(
      () => storage.recordInvestmentDecision(decisionInput({ id: "decision-missing-quote", requestId: "decision-request-missing-quote", quoteId: null, choice: "keep" })),
      InvestmentDecisionEvidenceConflictError,
    );
    assert.equal(storage.listInvestmentDecisions("household-a").length, 0);
    const tied = storage.recordInvestmentDecision(decisionInput({ quoteId: "quote-0", id: "decision-tied", requestId: "decision-request-tied" }));
    assert.equal(tied.decision.quoteId, "quote-0");

    storage.saveSellRule({
      householdId: "household-a",
      rule: { ...rule, threshold: { currency: "USD", minorAtoms: "245000", scale: 2 } },
      expectedRevision: 1,
      actor,
    });
    assert.throws(
      () => storage.recordInvestmentDecision(decisionInput({ id: "decision-stale", requestId: "decision-request-stale", quoteId: "quote-0" })),
      InvestmentDecisionEvidenceConflictError,
    );
    assert.equal(storage.listInvestmentDecisions("household-a").length, 1);

    storage.createHousehold({ id: "household-no-quote", name: "household-no-quote" });
    const noQuoteLot = { ...lot, id: "lot-no-quote", assetId: "SLV" };
    const noQuoteRule = { ...rule, id: "rule-no-quote", lotId: "lot-no-quote" };
    storage.saveInvestmentLot({ householdId: "household-no-quote", lot: noQuoteLot, actor });
    storage.saveSellRule({ householdId: "household-no-quote", rule: noQuoteRule, expectedRevision: 0, actor });
    const unavailable = storage.recordInvestmentDecision(decisionInput({
      householdId: "household-no-quote", id: "decision-no-quote", requestId: "decision-request-no-quote",
      ruleId: "rule-no-quote", quoteId: null, choice: "keep",
    }));
    assert.equal(unavailable.decision.evaluation.status, "unavailable");
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("preserves freshness policy and refuses cross-household evidence or actor-bound request conflicts", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    seed(storage);
    assert.throws(
      () => storage.recordInvestmentDecision(decisionInput({ maxQuoteAgeSeconds: 30 })),
      /Consider-sale requires a fresh met rule evaluation/,
    );
    const staleKeep = storage.recordInvestmentDecision(decisionInput({
      id: "decision-stale-keep", requestId: "decision-request-stale-keep", choice: "keep", maxQuoteAgeSeconds: 30,
    }));
    assert.equal(staleKeep.decision.evaluation.status, "stale");

    storage.createHousehold({ id: "household-b", name: "household-b" });
    storage.saveInvestmentLot({ householdId: "household-b", lot: { ...lot, id: "lot-gld-b" }, actor });
    storage.appendInvestmentQuote({ householdId: "household-b", id: "foreign-quote", quote: quote("2028-03-01T12:03:00Z"), actor });
    assert.throws(
      () => storage.recordInvestmentDecision(decisionInput({ id: "decision-foreign", requestId: "decision-request-foreign", quoteId: "foreign-quote" })),
      InvestmentDecisionEvidenceConflictError,
    );
    assert.throws(
      () => storage.recordInvestmentDecision(decisionInput({
        id: "decision-stale-keep", requestId: "decision-request-stale-keep", choice: "keep", maxQuoteAgeSeconds: 30, actor: anotherActor,
      })),
      InvestmentRequestConflictError,
    );
    assert.throws(
      () => storage.recordInvestmentDecision(decisionInput({ householdId: "unknown-household", id: "decision-unknown", requestId: "decision-request-unknown" })),
      /Unknown household/,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("rejects a rendered quote when a same-observed-second correction has a later server receipt", () => {
  const temporary = temporaryDatabase();
  const first = openStorage({ path: temporary.path });
  try {
    seed(first);
    first.appendInvestmentQuote({
      householdId: "household-a", id: "quote-correction", quote: quote("2028-03-01T12:01:00Z", "255000"), actor,
    });
    first.close();
    const database = new DatabaseSync(temporary.path);
    try {
      database.prepare("UPDATE investment_quotes SET created_at = ? WHERE household_id = ? AND id = ?")
        .run("2028-03-01T12:02:00Z", "household-a", "quote-correction");
    } finally {
      database.close();
    }

    const reopened = openStorage({ path: temporary.path });
    try {
      assert.throws(
        () => reopened.recordInvestmentDecision(decisionInput()),
        InvestmentDecisionEvidenceConflictError,
      );
      const correction = reopened.recordInvestmentDecision(decisionInput({
        id: "decision-correction", requestId: "decision-request-correction", quoteId: "quote-correction",
      }));
      assert.equal(correction.decision.quoteId, "quote-correction");
      assert.equal(correction.decision.evaluation.operands.quote?.unitPrice.minorAtoms, "255000");
    } finally {
      reopened.close();
    }
  } finally {
    first.close();
    temporary.dispose();
  }
});
