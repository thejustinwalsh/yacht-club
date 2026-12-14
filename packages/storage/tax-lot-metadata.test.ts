import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  InvestmentRequestConflictError,
  TaxLotMetadataRevisionConflictError,
  openStorage,
} from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const anotherActor = { issuer: "https://access.example.test", subject: "editor" };

function temporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-tax-lot-metadata-"));
  return { path: join(directory, "ledger.sqlite"), dispose: () => rmSync(directory, { recursive: true, force: true }) };
}

function lot(id: string, assetId: string = "GLD", currency: string = "USD") {
  return {
    id, assetId, acquiredOn: "2028-01-15",
    quantity: { atoms: "125000", scale: 3 }, costBasis: { currency, minor: "210000" },
  } as const;
}

function metadata(lotId = "lot-a", accountId = "account-a", source = "tax statement") {
  return {
    lotId,
    accountId,
    assetTaxProfile: "taxable-security" as const,
    adjustedCostBasis: { currency: "USD", minor: "211000" },
    source,
    holdingPeriodEvidence: {
      eligibleLongTermOn: "2029-01-16",
      policyId: "us-capital-gains",
      policyRevision: 1,
      sourceEvidenceId: "irs-pub-550",
    },
  };
}

function seed(storage: ReturnType<typeof openStorage>) {
  storage.createHousehold({ id: "household-a", name: "A" });
  storage.forHousehold("household-a").createAccount({
    id: "account-a", name: "Taxable brokerage", kind: "investment", currency: "USD", actor,
  });
  storage.saveInvestmentLot({ householdId: "household-a", lot: lot("lot-a"), actor });
}

test("persists immutable tax-lot metadata revisions, actor-bound replay, and the latest overlay across restart", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    seed(storage);
    const first = storage.saveTaxLotMetadata({
      householdId: "household-a", requestId: "metadata-request-1", expectedRevision: 0, metadata: metadata(), actor,
    });
    assert.equal(first.revision, 1);
    assert.equal(first.replayed, false);
    assert.equal(storage.saveTaxLotMetadata({
      householdId: "household-a", requestId: "metadata-request-1", expectedRevision: 0, metadata: metadata(), actor,
    }).replayed, true);

    const second = storage.saveTaxLotMetadata({
      householdId: "household-a", requestId: "metadata-request-2", expectedRevision: 1,
      metadata: metadata("lot-a", "account-a", "corrected broker tax statement"), actor,
    });
    assert.equal(second.revision, 2);
    assert.equal(storage.listTaxLotMetadata("household-a").length, 1);
    assert.equal(storage.listTaxLotMetadata("household-a")[0]?.metadata.source, "corrected broker tax statement");
    assert.equal(
      storage.forHousehold("household-a").listAuditEvents().filter((event) => event.action === "tax-lot-metadata.saved").length,
      2,
    );
    storage.close();

    const reopened = openStorage({ path: temporary.path });
    assert.equal(reopened.listTaxLotMetadata("household-a")[0]?.revision, 2);
    assert.equal(reopened.listTaxLotMetadata("household-a")[0]?.metadata.holdingPeriodEvidence?.policyId, "us-capital-gains");
    reopened.close();
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("rejects stale revisions, receipt actor conflicts, and household/account/currency mismatches without an overlay write", () => {
  const temporary = temporaryDatabase();
  const storage = openStorage({ path: temporary.path });
  try {
    seed(storage);
    storage.saveTaxLotMetadata({
      householdId: "household-a", requestId: "metadata-request-1", expectedRevision: 0, metadata: metadata(), actor,
    });
    assert.throws(
      () => storage.saveTaxLotMetadata({
        householdId: "household-a", requestId: "metadata-request-stale", expectedRevision: 0,
        metadata: metadata("lot-a", "account-a", "new evidence"), actor,
      }),
      TaxLotMetadataRevisionConflictError,
    );
    assert.throws(
      () => storage.saveTaxLotMetadata({
        householdId: "household-a", requestId: "metadata-request-1", expectedRevision: 0, metadata: metadata(), actor: anotherActor,
      }),
      InvestmentRequestConflictError,
    );

    storage.createHousehold({ id: "household-b", name: "B" });
    storage.forHousehold("household-b").createAccount({
      id: "account-b", name: "Other brokerage", kind: "investment", currency: "USD", actor,
    });
    storage.saveInvestmentLot({ householdId: "household-b", lot: lot("lot-b", "SLV"), actor });
    assert.throws(
      () => storage.saveTaxLotMetadata({
        householdId: "household-a", requestId: "metadata-request-foreign", expectedRevision: 1,
        metadata: metadata("lot-a", "account-b"), actor,
      }),
      /account does not belong/,
    );
    storage.forHousehold("household-a").createAccount({
      id: "account-eur", name: "Euro account", kind: "investment", currency: "EUR", actor,
    });
    assert.throws(
      () => storage.saveTaxLotMetadata({
        householdId: "household-a", requestId: "metadata-request-currency", expectedRevision: 1,
        metadata: metadata("lot-a", "account-eur"), actor,
      }),
      /currency must match/,
    );
    assert.equal(storage.listTaxLotMetadata("household-a").length, 1);
    assert.deepEqual(storage.listTaxLotMetadata("household-b"), []);
  } finally {
    storage.close();
    temporary.dispose();
  }
});
