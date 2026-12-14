import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { InvestmentDecisionEvidenceConflictError, openStorage } from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const householdId = "disposition-household";
const lot = {
  id: "lot-gld",
  assetId: "GLD",
  acquiredOn: "2025-01-15",
  quantity: { atoms: "125000", scale: 3 },
  costBasis: { currency: "USD", minor: "210000" },
} as const;
const rule = {
  id: "rule-gld",
  lotId: lot.id,
  kind: "price-above" as const,
  threshold: { currency: "USD", minorAtoms: "240000", scale: 2 },
  sellFractionBps: 2500,
} as const;

function temporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-investment-dispositions-"));
  return {
    path: join(directory, "ledger.sqlite"),
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}

function allocate(
  path: string,
  input: {
    id: string;
    quantity: { atoms: string; scale: number };
    allocatedCostBasis: { currency: string; minor: string };
    createdAt: string;
  },
) {
  const database = new DatabaseSync(path);
  try {
    const allocation = {
      id: input.id,
      lotId: lot.id,
      soldOn: "2026-10-01",
      quantity: input.quantity,
      allocatedCostBasis: input.allocatedCostBasis,
    };
    database
      .prepare(
        `INSERT INTO investment_sale_allocations
           (household_id, id, lot_id, allocation_json, source_report_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        householdId,
        input.id,
        lot.id,
        JSON.stringify(allocation),
        "report-synthetic",
        input.createdAt,
      );
  } finally {
    database.close();
  }
}

function signalRow(path: string) {
  const database = new DatabaseSync(path);
  try {
    return database
      .prepare(
        `SELECT status, quote_id, acknowledged, met_latched
         FROM investment_rule_review_signals WHERE household_id = ? AND rule_id = ?`,
      )
      .get(householdId, rule.id) as
      | { status: string; quote_id: string | null; acknowledged: number; met_latched: number }
      | undefined;
  } finally {
    database.close();
  }
}

test("sale allocations change current lots and signals while original and recorded evidence remain intact", async () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    storage.createHousehold({ id: householdId, name: "Synthetic household" });
    storage.forHousehold(householdId).createAccount({
      id: "account-brokerage",
      name: "Synthetic brokerage",
      kind: "investment",
      currency: "USD",
      actor,
    });
    storage.saveInvestmentLot({ householdId, lot, actor });
    storage.saveSellRule({ householdId, rule, expectedRevision: 0, actor });
    const quoteId = "quote-current";
    storage.appendInvestmentQuote({
      householdId,
      id: quoteId,
      quote: {
        assetId: lot.assetId,
        unitPrice: { currency: "USD", minorAtoms: "250000", scale: 2 },
        observedAt: new Date().toISOString(),
        source: "synthetic-observation",
        delayed: true,
      },
      actor,
    });
    assert.equal(signalRow(temporary.path)?.status, "met");
    assert.equal(signalRow(temporary.path)?.met_latched, 1);

    const firstDecision = storage.recordInvestmentDecision({
      householdId,
      requestId: "decision-before-sale-request",
      id: "decision-before-sale",
      ruleId: rule.id,
      expectedRuleRevision: 1,
      quoteId,
      choice: "consider-sale",
      note: "Synthetic pre-sale evidence.",
      actor,
      maxQuoteAgeSeconds: 3_600,
      clock: () => new Date().toISOString(),
    });
    assert.equal(firstDecision.decision.lot.quantity.atoms, "125000");

    storage.saveTaxLotMetadata({
      householdId,
      requestId: "metadata-before-sale-request",
      expectedRevision: 0,
      metadata: {
        lotId: lot.id,
        accountId: "account-brokerage",
        assetTaxProfile: "taxable-security",
        adjustedCostBasis: { currency: "USD", minor: "211000" },
        source: "synthetic original tax statement",
        holdingPeriodEvidence: null,
      },
      actor,
    });
    const originalMetadataCreatedAt = storage.listTaxLotMetadata(householdId)[0]!.createdAt;
    const firstAllocationAt = new Date(Date.parse(originalMetadataCreatedAt) + 1).toISOString();
    const database = new DatabaseSync(temporary.path);
    try {
      database
        .prepare(
          `INSERT INTO robinhood_pending_reports
             (household_id, id, account_id, file_name, created_at, parsed_rows, issue_count,
              source_digest, csv_text, created_by_issuer, created_by_subject)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          householdId,
          "report-synthetic",
          "account-brokerage",
          "synthetic.csv",
          firstAllocationAt,
          1,
          0,
          "synthetic-report-digest",
          "Activity Date,Instrument,Type,Quantity,Amount\n",
          actor.issuer,
          actor.subject,
        );
    } finally {
      database.close();
    }

    allocate(temporary.path, {
      id: "allocation-partial",
      quantity: { atoms: "50000", scale: 3 },
      allocatedCostBasis: { currency: "USD", minor: "84000" },
      createdAt: firstAllocationAt,
    });
    storage.reconcileInvestmentReviews(Date.parse(firstAllocationAt) + 1);
    const cleared = signalRow(temporary.path);
    assert.equal(cleared?.status, "met");
    assert.equal(cleared?.quote_id, quoteId);
    assert.equal(cleared?.met_latched, 1);

    const activeBook = storage.getInvestmentBook(householdId);
    assert.equal(activeBook.lots.length, 1);
    assert.deepEqual(activeBook.lots[0]?.lot.quantity, { atoms: "75", scale: 0 });
    assert.deepEqual(activeBook.lots[0]?.lot.costBasis, { currency: "USD", minor: "126000" });
    assert.deepEqual(storage.getOriginalInvestmentLots(householdId)[0]?.lot, lot);
    assert.equal(activeBook.rules.length, 1);
    assert.equal(
      storage.listInvestmentDecisions(householdId)[0]?.decision.lot.quantity.atoms,
      "125000",
    );
    assert.equal(storage.listTaxLotMetadata(householdId).length, 0);

    // Once the observation ages out, the current partial position remains held,
    // while the review status becomes stale without fabricating a fresh quote.
    storage.reconcileInvestmentReviews(Date.parse(firstAllocationAt) + 2 * 60 * 60 * 1000);
    assert.equal(signalRow(temporary.path)?.status, "stale");
    assert.equal(signalRow(temporary.path)?.quote_id, quoteId);
    assert.equal(signalRow(temporary.path)?.met_latched, 1);

    const currentDecision = storage.recordInvestmentDecision({
      householdId,
      requestId: "decision-after-sale-request",
      id: "decision-after-sale",
      ruleId: rule.id,
      expectedRuleRevision: 1,
      quoteId,
      choice: "consider-sale",
      note: "Synthetic remaining-lot evidence.",
      actor,
      maxQuoteAgeSeconds: 3_600,
      clock: () => new Date().toISOString(),
    });
    assert.deepEqual(currentDecision.decision.lot.quantity, { atoms: "75", scale: 0 });
    assert.deepEqual(currentDecision.decision.lot.costBasis, { currency: "USD", minor: "126000" });

    // A replacement overlay entered after the sale represents the remaining position.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const savedRemainderMetadata = storage.saveTaxLotMetadata({
      householdId,
      requestId: "metadata-after-sale-request",
      expectedRevision: 1,
      metadata: {
        lotId: lot.id,
        accountId: "account-brokerage",
        assetTaxProfile: "taxable-security",
        adjustedCostBasis: { currency: "USD", minor: "126600" },
        source: "synthetic remaining-position tax statement",
        holdingPeriodEvidence: null,
      },
      actor,
    });
    assert.equal(savedRemainderMetadata.revision, 2);
    assert.equal(
      storage.listTaxLotMetadata(householdId)[0]?.metadata.adjustedCostBasis.minor,
      "126600",
    );

    const secondAllocationAt = new Date(
      Date.parse(savedRemainderMetadata.createdAt) + 1,
    ).toISOString();
    allocate(temporary.path, {
      id: "allocation-exhausting",
      quantity: { atoms: "75", scale: 0 },
      allocatedCostBasis: { currency: "USD", minor: "126000" },
      createdAt: secondAllocationAt,
    });
    const pendingAfterExhaustion = storage.reconcileInvestmentReviews(
      Date.parse(firstAllocationAt) + 2 * 60 * 60 * 1000 + 1,
    );
    assert.equal(pendingAfterExhaustion, 0);
    const exhaustedBook = storage.getInvestmentBook(householdId);
    assert.equal(exhaustedBook.lots.length, 0);
    assert.equal(exhaustedBook.rules.length, 0);
    assert.equal(storage.getOriginalInvestmentLots(householdId).length, 1);
    assert.equal(storage.listInvestmentDecisions(householdId).length, 2);
    assert.equal(storage.listTaxLotMetadata(householdId).length, 0);
    assert.throws(
      () =>
        storage.recordInvestmentDecision({
          householdId,
          requestId: "decision-exhausted-request",
          id: "decision-exhausted",
          ruleId: rule.id,
          expectedRuleRevision: 1,
          quoteId,
          choice: "consider-sale",
          note: "This must not act on exhausted shares.",
          actor,
          maxQuoteAgeSeconds: 3_600,
          clock: () => new Date().toISOString(),
        }),
      InvestmentDecisionEvidenceConflictError,
    );
    assert.equal(signalRow(temporary.path)?.status, "unavailable");
    assert.equal(signalRow(temporary.path)?.quote_id, null);
    // Disposition removes the signal from current review; historical acknowledgement
    // state is retained for audit even though the rule no longer has active shares.
    assert.equal(signalRow(temporary.path)?.acknowledged, 1);
  } finally {
    storage.close();
    temporary.dispose();
  }
});
