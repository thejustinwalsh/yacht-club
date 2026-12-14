import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  InvestmentImmutableConflictError,
  InvestmentRuleRevisionConflictError,
  openStorage,
} from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };

function temporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-investment-book-"));
  return { path: join(directory, "ledger.sqlite"), dispose: () => rmSync(directory, { recursive: true, force: true }) };
}

const lot = (id = "lot-gld") => ({
  id, assetId: "GLD", acquiredOn: "2028-01-15",
  quantity: { atoms: "125000", scale: 3 },
  costBasis: { currency: "USD", minor: "210000" },
} as const);

const quote = (assetId = "GLD", currency = "USD") => ({
  assetId, unitPrice: { currency, minorAtoms: "250000", scale: 2 },
  observedAt: "2028-03-01T12:00:00Z", source: "manual-observation", delayed: true,
} as const);

test("investment book persists immutable lots/quotes and actor-bound request replays", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    storage.createHousehold({ id: "household-a", name: "A" });
    storage.createHousehold({ id: "household-b", name: "B" });
    const savedLot = storage.saveInvestmentLot({ householdId: "household-a", lot: lot(), actor, requestId: "lot-1" });
    assert.equal(savedLot.replayed, false);
    assert.equal(storage.saveInvestmentLot({ householdId: "household-a", lot: lot(), actor, requestId: "lot-1" }).replayed, true);
    assert.throws(
      () => storage.saveInvestmentLot({ householdId: "household-a", lot: { ...lot(), acquiredOn: "2028-01-16" }, actor }),
      InvestmentImmutableConflictError,
    );
    const savedQuote = storage.appendInvestmentQuote({ householdId: "household-a", id: "quote-1", quote: quote(), actor, requestId: "quote-1" });
    assert.equal(savedQuote.replayed, false);
    assert.equal(storage.appendInvestmentQuote({ householdId: "household-a", id: "quote-1", quote: quote(), actor, requestId: "quote-1" }).replayed, true);
    const book = storage.getInvestmentBook("household-a");
    assert.equal(book.lots[0]?.lot.id, "lot-gld");
    assert.equal(book.quotes[0]?.quote.delayed, true);
    assert.deepEqual(storage.getInvestmentBook("household-b"), { lots: [], quotes: [], rules: [] });
    assert.throws(
      () => storage.appendInvestmentQuote({ householdId: "household-a", id: "quote-wrong-asset", quote: quote("SLV"), actor }),
      /no household-scoped immutable lot/,
    );
    assert.throws(
      () => storage.appendInvestmentQuote({ householdId: "household-a", id: "quote-wrong-currency", quote: quote("GLD", "EUR"), actor }),
      /currency/i,
    );
    assert.equal(storage.getInvestmentBook("household-a").quotes.length, 1);
    storage.close();
    const reopened = openStorage({ path: temporary.path });
    assert.equal(reopened.getInvestmentBook("household-a").lots[0]?.lot.quantity.atoms, "125000");
    assert.equal(reopened.getInvestmentBook("household-a").quotes[0]?.id, "quote-1");
    reopened.close();
  } finally {
    temporary.dispose();
  }
});

test("lot currency consistency includes existing quotes and stays household-scoped", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    storage.createHousehold({ id: "household-a", name: "A" });
    storage.createHousehold({ id: "household-b", name: "B" });
    storage.saveInvestmentLot({ householdId: "household-a", lot: lot(), actor });
    storage.appendInvestmentQuote({
      householdId: "household-a",
      id: "quote-usd",
      quote: quote(),
      actor,
    });

    const before = storage.getInvestmentBook("household-a");
    const auditBefore = storage.forHousehold("household-a").listAuditEvents().length;
    const euroLot = {
      ...lot("lot-eur"),
      costBasis: { currency: "EUR", minor: "210000" },
    } as const;
    assert.throws(
      () => storage.saveInvestmentLot({
        householdId: "household-a",
        lot: euroLot,
        actor,
        requestId: "lot-eur-request",
      }),
      /one cost-basis currency/,
    );
    assert.deepEqual(storage.getInvestmentBook("household-a"), before);
    assert.equal(storage.forHousehold("household-a").listAuditEvents().length, auditBefore);

    // The same asset identifier in another household has an independent currency.
    const householdBLot = {
      ...lot("lot-eur-b"),
      costBasis: { currency: "EUR", minor: "210000" },
    } as const;
    assert.equal(storage.saveInvestmentLot({
      householdId: "household-b",
      lot: householdBLot,
      actor,
      requestId: "lot-eur-b-request",
    }).replayed, false);
    assert.equal(storage.saveInvestmentLot({
      householdId: "household-b",
      lot: { ...householdBLot, id: "lot-eur-b-2" },
      actor,
    }).replayed, false);
    assert.equal(storage.getInvestmentBook("household-b").lots.length, 2);
    assert.equal(storage.getInvestmentBook("household-a").lots.length, 1);
    // A rejected write consumed neither the lot ID nor its idempotency receipt.
    const corrected = { ...euroLot, costBasis: { currency: "USD", minor: "210000" } };
    const saved = storage.saveInvestmentLot({ householdId: "household-a", lot: corrected, actor, requestId: "lot-eur-request" });
    assert.equal(saved.replayed, false);
    assert.equal(storage.saveInvestmentLot({ householdId: "household-a", lot: corrected, actor, requestId: "lot-eur-request" }).replayed, true);
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("sell rules are household-scoped, optimistic, replayable, and never alter lots or quotes", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    storage.createHousehold({ id: "household-a", name: "A" });
    storage.createHousehold({ id: "household-b", name: "B" });
    storage.saveInvestmentLot({ householdId: "household-a", lot: lot(), actor });
    storage.appendInvestmentQuote({ householdId: "household-a", id: "quote-1", quote: quote(), actor });
    const initialRule = { id: "rule-gld", lotId: "lot-gld", kind: "price-above" as const, threshold: { currency: "USD", minorAtoms: "240000", scale: 2 }, sellFractionBps: 2500 };
    const created = storage.saveSellRule({ householdId: "household-a", rule: initialRule, expectedRevision: 0, actor, requestId: "rule-1" });
    assert.equal(created.revision, 1);
    assert.equal(storage.saveSellRule({ householdId: "household-a", rule: initialRule, expectedRevision: 0, actor, requestId: "rule-1" }).replayed, true);
    assert.throws(
      () => storage.saveSellRule({ householdId: "household-a", rule: initialRule, expectedRevision: 0, actor }),
      InvestmentRuleRevisionConflictError,
    );
    const updated = storage.saveSellRule({
      householdId: "household-a",
      rule: { ...initialRule, threshold: { currency: "USD", minorAtoms: "260000", scale: 2 } },
      expectedRevision: 1, actor,
    });
    assert.equal(updated.revision, 2);
    const updatedAgain = storage.saveSellRule({
      householdId: "household-a",
      rule: { ...initialRule, threshold: { currency: "USD", minorAtoms: "270000", scale: 2 } },
      expectedRevision: 2, actor, requestId: "rule-3",
    });
    assert.equal(updatedAgain.revision, 3);
    assert.equal(storage.saveSellRule({
      householdId: "household-a",
      rule: initialRule, expectedRevision: 0, actor, requestId: "rule-1",
    }).revision, 1);
    assert.equal(storage.getInvestmentBook("household-a").lots.length, 1);
    assert.equal(storage.getInvestmentBook("household-a").quotes.length, 1);
    assert.equal(storage.getInvestmentBook("household-a").rules[0]?.rule.kind, "price-above");
    assert.throws(
      () => storage.saveSellRule({ householdId: "household-b", rule: initialRule, expectedRevision: 0, actor }),
      /does not belong/,
    );
    assert.equal(storage.forHousehold("household-a").listAuditEvents().filter(event => event.action.startsWith("investment-")).length, 5);
    storage.close();
  } finally {
    temporary.dispose();
  }
});
