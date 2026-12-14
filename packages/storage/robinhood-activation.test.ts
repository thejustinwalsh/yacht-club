import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  ROBINHOOD_ACTIVATION_MIGRATION_SQL,
  ROBINHOOD_RECONCILIATION_MIGRATION_SQL,
  RobinhoodActivationConflictError,
  RobinhoodActivationForbiddenError,
  RobinhoodActivationInvalidError,
  RobinhoodActivationStore,
} from "./robinhood-activation.ts";
import { RobinhoodReportsStore } from "./robinhood-reports.ts";
import { runMigrations } from "./migrations.ts";
import type { SaveInvestmentLotInput, SaveTaxLotMetadataInput } from "./index.ts";

const actor = { issuer: "https://access.test", subject: "owner" };
const csv =
  "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n1/2/2026,1/2/2026,1/3/2026,AAPL,Apple,buy,10,10,-100\n2/2/2026,2/2/2026,2/3/2026,AAPL,Apple,sell,4,12,48\n";
function fixture(options: { callbackFailure?: boolean; csvText?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "robinhood-activation-")),
    path = join(dir, "db.sqlite"),
    db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys=ON");
  runMigrations(db);
  if (
    !db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='robinhood_report_activations'",
      )
      .get()
  )
    db.exec(ROBINHOOD_ACTIVATION_MIGRATION_SQL);
  db.prepare("INSERT INTO households VALUES(?,?,?)").run("h1", "House", "2026-01-01T00:00:00Z");
  db.prepare(
    "INSERT INTO household_memberships(household_id,issuer,subject,role,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?)",
  ).run(
    "h1",
    actor.issuer,
    actor.subject,
    "owner",
    "2026-01-01T00:00:00Z",
    actor.issuer,
    actor.subject,
  );
  db.prepare(
    "INSERT INTO household_memberships(household_id,issuer,subject,role,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?)",
  ).run(
    "h1",
    actor.issuer,
    "viewer",
    "read-only",
    "2026-01-01T00:00:00Z",
    actor.issuer,
    actor.subject,
  );
  db.prepare(
    "INSERT INTO accounts(id,household_id,name,kind,currency,created_at) VALUES(?,?,?,?,?,?)",
  ).run("a1", "h1", "Brokerage", "investment", "USD", "2026-01-01T00:00:00Z");
  const report = new RobinhoodReportsStore(db).save({
    householdId: "h1",
    accountId: "a1",
    requestId: "upload",
    fileName: "activity.csv",
    csvText: options.csvText ?? csv,
    actor,
    createdAt: "2026-01-03T00:00:00Z",
  });
  const callbacks = {
    saveLot(input: SaveInvestmentLotInput) {
      db.prepare(
        "INSERT INTO investment_lots(household_id,id,asset_id,acquired_on,cost_basis_currency,lot_json,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?,?,?)",
      ).run(
        input.householdId,
        input.lot.id,
        input.lot.assetId,
        input.lot.acquiredOn,
        input.lot.costBasis.currency,
        JSON.stringify(input.lot),
        "2026-01-03T00:00:00Z",
        input.actor.issuer,
        input.actor.subject,
      );
      if (options.callbackFailure) throw Error("callback failure");
    },
    saveTaxMetadata(input: SaveTaxLotMetadataInput) {
      db.prepare(
        "INSERT INTO tax_lot_metadata_revisions(household_id,lot_id,revision,account_id,asset_tax_profile,adjusted_basis_currency,metadata_json,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?,?,?,?)",
      ).run(
        input.householdId,
        input.metadata.lotId,
        input.expectedRevision + 1,
        input.metadata.accountId,
        input.metadata.assetTaxProfile,
        input.metadata.adjustedCostBasis.currency,
        JSON.stringify(input.metadata),
        "2026-01-03T00:00:00Z",
        input.actor.issuer,
        input.actor.subject,
      );
    },
  };
  return {
    db,
    path,
    dir,
    report,
    store: new RobinhoodActivationStore(db, callbacks),
    close() {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
const review = (reportId: string, requestId = "activate") => ({
  householdId: "h1",
  reportId,
  requestId,
  assetMappings: [{ instrument: "AAPL", assetId: "asset-aapl" }],
  ignoredRows: [],
  sales: [
    {
      row: 3,
      allocations: [
        {
          purchaseRow: 2,
          quantity: { atoms: "4", scale: 0 },
          allocatedCostBasis: { currency: "USD", minor: "40" },
        },
      ],
    },
  ],
  confirmAcquisitionBasis: true as const,
});

test("activates reviewed source once, stores original and projected overlay, replays canonical review, and reopens", () => {
  const f = fixture();
  try {
    const first = f.store.activate({
      review: review(f.report.id),
      actor,
      createdAt: "2026-01-04T00:00:00Z",
    });
    assert.deepEqual(first, {
      reportId: f.report.id,
      accountId: "a1",
      createdAt: "2026-01-04T00:00:00Z",
      sourceLotCount: 1,
      activeLotCount: 1,
      saleCount: 1,
    });
    assert.equal(
      JSON.parse(String(f.db.prepare("SELECT lot_json FROM investment_lots").get()?.lot_json))
        .quantity.atoms,
      "10",
    );
    assert.equal(
      JSON.parse(
        String(
          f.db.prepare("SELECT metadata_json FROM tax_lot_metadata_revisions").get()?.metadata_json,
        ),
      ).adjustedCostBasis.minor,
      "9960",
    );
    assert.equal(new RobinhoodReportsStore(f.db).get("h1", f.report.id)?.csvText, csv);
    assert.deepEqual(
      f.store.activate({
        review: review(f.report.id, "another-key"),
        actor,
        createdAt: "2026-01-05T00:00:00Z",
      }),
      first,
    );
    assert.throws(
      () =>
        f.store.activate({
          review: { ...review(f.report.id, "activate"), ignoredRows: [1] },
          actor,
          createdAt: "2026-01-05T00:00:00Z",
        }),
      RobinhoodActivationConflictError,
    );
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM investment_sale_allocations").get()?.n, 1);
    f.db.close();
    const reopened = new DatabaseSync(f.path);
    assert.equal(
      new RobinhoodActivationStore(reopened, { saveLot() {}, saveTaxMetadata() {} }).get(
        "h1",
        f.report.id,
      )?.activeLotCount,
      1,
    );
    reopened.close();
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});
test("denies read-only actors and rolls every row back when a callback fails", () => {
  const f = fixture({ callbackFailure: true });
  try {
    assert.throws(
      () =>
        f.store.activate({
          review: review(f.report.id),
          actor: { issuer: actor.issuer, subject: "viewer" },
          createdAt: "2026-01-04T00:00:00Z",
        }),
      RobinhoodActivationForbiddenError,
    );
    assert.throws(() =>
      f.store.activate({ review: review(f.report.id), actor, createdAt: "2026-01-04T00:00:00Z" }),
    );
    for (const table of [
      "investment_lots",
      "investment_sale_allocations",
      "tax_lot_metadata_revisions",
      "robinhood_report_activations",
      "robinhood_activation_requests",
    ])
      assert.equal(f.db.prepare(`SELECT COUNT(*) n FROM ${table}`).get()?.n, 0, table);
  } finally {
    f.close();
  }
});

test("fully disposed lots retain immutable source lots without active tax metadata", () => {
  const fullSale =
    "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n1/2/2026,1/2/2026,1/3/2026,AAPL,Apple,buy,10,10,-100\n2/2/2026,2/2/2026,2/3/2026,AAPL,Apple,sell,10,12,120\n";
  const f = fixture({ csvText: fullSale });
  try {
    const fullReview = {
      ...review(f.report.id),
      sales: [
        {
          row: 3,
          allocations: [
            {
              purchaseRow: 2,
              quantity: { atoms: "10", scale: 0 },
              allocatedCostBasis: { currency: "USD", minor: "10000" },
            },
          ],
        },
      ],
    };
    const result = f.store.activate({
      review: fullReview,
      actor,
      createdAt: "2026-01-04T00:00:00Z",
    });
    assert.equal(result.sourceLotCount, 1);
    assert.equal(result.activeLotCount, 0);
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM investment_lots").get()?.n, 1);
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM tax_lot_metadata_revisions").get()?.n, 0);
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM investment_sale_allocations").get()?.n, 1);
  } finally {
    f.close();
  }
});

test("rejects cross-household report references and malformed reviews; reconciles a new report", () => {
  const f = fixture();
  try {
    f.db.prepare("INSERT INTO households VALUES(?,?,?)").run("h2", "Other", "2026-01-01T00:00:00Z");
    f.db
      .prepare(
        "INSERT INTO household_memberships(household_id,issuer,subject,role,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?)",
      )
      .run(
        "h2",
        actor.issuer,
        actor.subject,
        "owner",
        "2026-01-01T00:00:00Z",
        actor.issuer,
        actor.subject,
      );
    assert.throws(
      () =>
        f.store.activate({
          review: { ...review(f.report.id), householdId: "h2" },
          actor,
          createdAt: "2026-01-04T00:00:00Z",
        }),
      RobinhoodActivationInvalidError,
    );
    assert.throws(
      () =>
        f.store.activate({
          review: {
            ...review(f.report.id),
            sales: [
              {
                row: 3,
                allocations: [
                  {
                    purchaseRow: 2,
                    quantity: { atoms: "11", scale: 0 },
                    allocatedCostBasis: { currency: "USD", minor: "40" },
                  },
                ],
              },
            ],
          },
          actor,
          createdAt: "2026-01-04T00:00:00Z",
        }),
      RobinhoodActivationInvalidError,
    );
    f.store.activate({ review: review(f.report.id), actor, createdAt: "2026-01-04T00:00:00Z" });
    const secondCsv = csv.replace("-100", "-101");
    const second = new RobinhoodReportsStore(f.db).save({
      householdId: "h1",
      accountId: "a1",
      requestId: "upload-second",
      fileName: "second.csv",
      csvText: secondCsv,
      actor,
      createdAt: "2026-01-05T00:00:00Z",
    });
    const secondReview = { ...review(second.id, "second-activation"), distinctRows: [3] };
    const secondActivation = f.store.activate({
      review: secondReview,
      actor,
      createdAt: "2026-01-06T00:00:00Z",
    });
    assert.equal(secondActivation.sourceLotCount, 1);
    assert.equal(secondActivation.activeLotCount, 2);
    assert.equal(f.store.get("h1", second.id)?.accountId, "a1");
  } finally {
    f.close();
  }
});

test("requires an explicit acknowledgement for each unknown source event", () => {
  const source =
    "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n1/2/2026,1/2/2026,1/3/2026,AAPL,Apple,buy,10,10,-100\n2/2/2026,2/2/2026,2/3/2026,AAPL,Something,WHAT,,,0\n";
  const f = fixture({ csvText: source });
  try {
    const initial = {
      householdId: "h1",
      reportId: f.report.id,
      requestId: "unknown",
      assetMappings: [{ instrument: "AAPL", assetId: "asset-aapl" }],
      ignoredRows: [],
      sales: [],
      confirmAcquisitionBasis: true as const,
    };
    assert.throws(
      () => f.store.activate({ review: initial, actor, createdAt: "2026-01-04T00:00:00Z" }),
      RobinhoodActivationInvalidError,
    );
    const result = f.store.activate({
      review: { ...initial, requestId: "acknowledged", ignoredRows: [3] },
      actor,
      createdAt: "2026-01-04T00:00:00Z",
    });
    assert.equal(result.sourceLotCount, 1);
    assert.equal(new RobinhoodReportsStore(f.db).get("h1", f.report.id)?.csvText, source);
  } finally {
    f.close();
  }
});

test("permits same-asset raw lots only when account attribution already exists", () => {
  const f = fixture();
  try {
    f.db
      .prepare(
        "INSERT INTO accounts(id,household_id,name,kind,currency,created_at) VALUES(?,?,?,?,?,?)",
      )
      .run("a2", "h1", "Other brokerage", "investment", "USD", "2026-01-01T00:00:00Z");
    const original = {
      id: "existing-aapl",
      assetId: "asset-aapl",
      acquiredOn: "2025-01-01",
      quantity: { atoms: "1", scale: 0 },
      costBasis: { currency: "USD", minor: "5000" },
    };
    f.db
      .prepare(
        "INSERT INTO investment_lots(household_id,id,asset_id,acquired_on,cost_basis_currency,lot_json,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        "h1",
        original.id,
        original.assetId,
        original.acquiredOn,
        "USD",
        JSON.stringify(original),
        "2026-01-02T00:00:00Z",
        actor.issuer,
        actor.subject,
      );
    const metadata = {
      lotId: original.id,
      accountId: "a2",
      assetTaxProfile: "unknown",
      adjustedCostBasis: original.costBasis,
      source: "Reviewed Robinhood activity",
      holdingPeriodEvidence: null,
    };
    f.db
      .prepare(
        "INSERT INTO tax_lot_metadata_revisions(household_id,lot_id,revision,account_id,asset_tax_profile,adjusted_basis_currency,metadata_json,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        "h1",
        original.id,
        1,
        "a2",
        "unknown",
        "USD",
        JSON.stringify(metadata),
        "2026-01-02T00:00:00Z",
        actor.issuer,
        actor.subject,
      );
    const result = f.store.activate({
      review: review(f.report.id),
      actor,
      createdAt: "2026-01-04T00:00:00Z",
    });
    assert.equal(result.activeLotCount, 1);
  } finally {
    f.close();
  }
});

test("an overlapping full report can alias the same canonical events more than once", () => {
  const f = fixture();
  try {
    f.store.activate({ review: review(f.report.id), actor, createdAt: "2026-01-04T00:00:00Z" });
    const reports = new RobinhoodReportsStore(f.db);
    const second = reports.save({
      householdId: "h1",
      accountId: "a1",
      requestId: "overlap-two",
      fileName: "overlap-two.csv",
      csvText: csv.replace("Instrument", "instrument"),
      actor,
      createdAt: "2026-01-05T00:00:00Z",
    });
    const third = reports.save({
      householdId: "h1",
      accountId: "a1",
      requestId: "overlap-three",
      fileName: "overlap-three.csv",
      csvText: csv.replace("Instrument", "INSTRUMENT"),
      actor,
      createdAt: "2026-01-06T00:00:00Z",
    });
    for (const [report, request] of [
      [second, "overlap-two-activate"],
      [third, "overlap-three-activate"],
    ] as const) {
      const matchedReview = {
        householdId: "h1",
        reportId: report.id,
        requestId: request,
        assetMappings: [{ instrument: "AAPL", assetId: "asset-aapl" }],
        ignoredRows: [],
        matchedRows: [
          { row: 2, reportId: f.report.id, sourceRow: 2 },
          { row: 3, reportId: f.report.id, sourceRow: 3 },
        ],
        sales: [],
        confirmAcquisitionBasis: true as const,
      };
      f.store.activate({ review: matchedReview, actor, createdAt: "2026-01-07T00:00:00Z" });
    }
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM robinhood_report_event_links").get()?.n, 4);
    assert.equal(f.store.getContext("h1", third.id).events.length, 2);
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM investment_lots").get()?.n, 1);
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM investment_sale_allocations").get()?.n, 1);
  } finally {
    f.close();
  }
});

test("a new report can buy a new asset and sell against a prior committed lot", () => {
  const f = fixture();
  try {
    f.store.activate({ review: review(f.report.id), actor, createdAt: "2026-01-04T00:00:00Z" });
    const source =
      "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n3/1/2026,3/1/2026,3/2/2026,MSFT,Microsoft,buy,5,20,-100\n3/3/2026,3/3/2026,3/4/2026,AAPL,Apple,sell,2,15,30\n";
    const report = new RobinhoodReportsStore(f.db).save({
      householdId: "h1",
      accountId: "a1",
      requestId: "buy-sell",
      fileName: "buy-sell.csv",
      csvText: source,
      actor,
      createdAt: "2026-03-05T00:00:00Z",
    });
    const reviewInput = {
      householdId: "h1",
      reportId: report.id,
      requestId: "buy-sell-activation",
      assetMappings: [
        { instrument: "AAPL", assetId: "asset-aapl" },
        { instrument: "MSFT", assetId: "asset-msft" },
      ],
      ignoredRows: [],
      sales: [
        {
          row: 3,
          allocations: [
            {
              existingLotId: `${f.report.id}:row:2`,
              quantity: { atoms: "2", scale: 0 },
              allocatedCostBasis: { currency: "USD", minor: "2000" },
            },
          ],
        },
      ],
      confirmAcquisitionBasis: true as const,
    };
    const result = f.store.activate({
      review: reviewInput,
      actor,
      createdAt: "2026-03-06T00:00:00Z",
    });
    assert.equal(result.sourceLotCount, 1);
    assert.equal(result.activeLotCount, 2);
    const updated = f.db
      .prepare(
        "SELECT revision,metadata_json FROM tax_lot_metadata_revisions WHERE household_id=? AND lot_id=? ORDER BY revision DESC LIMIT 1",
      )
      .get("h1", `${f.report.id}:row:2`);
    assert.equal(updated?.revision, 2);
    assert.equal(JSON.parse(String(updated?.metadata_json)).adjustedCostBasis.minor, "7960");
    assert.equal(
      f.db
        .prepare("SELECT COUNT(*) n FROM investment_sale_allocations WHERE lot_id=?")
        .get(`${f.report.id}:row:2`)?.n,
      2,
    );
  } finally {
    f.close();
  }
});

test("rejects a stale oversell without partial writes", () => {
  const f = fixture();
  try {
    f.store.activate({ review: review(f.report.id), actor, createdAt: "2026-01-04T00:00:00Z" });
    const source =
      "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n3/1/2026,3/1/2026,3/2/2026,AAPL,Apple,sell,7,15,105\n";
    const report = new RobinhoodReportsStore(f.db).save({
      householdId: "h1",
      accountId: "a1",
      requestId: "stale-sale",
      fileName: "stale-sale.csv",
      csvText: source,
      actor,
      createdAt: "2026-03-05T00:00:00Z",
    });
    const request = {
      householdId: "h1",
      reportId: report.id,
      requestId: "stale-sale-activation",
      assetMappings: [{ instrument: "AAPL", assetId: "asset-aapl" }],
      ignoredRows: [],
      sales: [
        {
          row: 2,
          allocations: [
            {
              existingLotId: `${f.report.id}:row:2`,
              quantity: { atoms: "7", scale: 0 },
              allocatedCostBasis: { currency: "USD", minor: "7000" },
            },
          ],
        },
      ],
      confirmAcquisitionBasis: true as const,
    };
    assert.throws(
      () => f.store.activate({ review: request, actor, createdAt: "2026-03-06T00:00:00Z" }),
      RobinhoodActivationInvalidError,
    );
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM robinhood_report_activations").get()?.n, 1);
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM investment_sale_allocations").get()?.n, 1);
    assert.equal(f.store.get("h1", report.id), null);
  } finally {
    f.close();
  }
});

test("identical independent source rows require explicit distinct confirmation", () => {
  const f = fixture();
  try {
    f.store.activate({ review: review(f.report.id), actor, createdAt: "2026-01-04T00:00:00Z" });
    const report = new RobinhoodReportsStore(f.db).save({
      householdId: "h1",
      accountId: "a1",
      requestId: "independent",
      fileName: "independent.csv",
      csvText: csv.replace("Instrument", "instrument"),
      actor,
      createdAt: "2026-01-05T00:00:00Z",
    });
    const base = {
      householdId: "h1",
      reportId: report.id,
      requestId: "independent-activation",
      assetMappings: [{ instrument: "AAPL", assetId: "asset-aapl" }],
      ignoredRows: [],
      sales: [
        {
          row: 3,
          allocations: [
            {
              purchaseRow: 2,
              quantity: { atoms: "4", scale: 0 },
              allocatedCostBasis: { currency: "USD", minor: "40" },
            },
          ],
        },
      ],
      confirmAcquisitionBasis: true as const,
    };
    assert.throws(
      () => f.store.activate({ review: base, actor, createdAt: "2026-01-06T00:00:00Z" }),
      RobinhoodActivationInvalidError,
    );
    const accepted = f.store.activate({
      review: { ...base, distinctRows: [2, 3] },
      actor,
      createdAt: "2026-01-06T00:00:00Z",
    });
    assert.equal(accepted.sourceLotCount, 1);
    assert.equal(accepted.saleCount, 1);
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM investment_lots").get()?.n, 2);
  } finally {
    f.close();
  }
});

test("a confirmed adjusted-basis difference blocks even a full-disposal sale", () => {
  const f = fixture();
  try {
    f.store.activate({ review: review(f.report.id), actor, createdAt: "2026-01-04T00:00:00Z" });
    const lotId = `${f.report.id}:row:2`;
    const prior = JSON.parse(
      String(
        f.db
          .prepare(
            "SELECT metadata_json FROM tax_lot_metadata_revisions WHERE lot_id=? ORDER BY revision DESC LIMIT 1",
          )
          .get(lotId)?.metadata_json,
      ),
    );
    prior.adjustedCostBasis = { currency: "USD", minor: "9000" };
    f.db
      .prepare(
        "INSERT INTO tax_lot_metadata_revisions(household_id,lot_id,revision,account_id,asset_tax_profile,adjusted_basis_currency,metadata_json,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        "h1",
        lotId,
        2,
        "a1",
        prior.assetTaxProfile,
        "USD",
        JSON.stringify(prior),
        "2026-01-05T00:00:00Z",
        actor.issuer,
        actor.subject,
      );
    const source =
      "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n3/1/2026,3/1/2026,3/2/2026,AAPL,Apple,sell,6,15,90\n";
    const report = new RobinhoodReportsStore(f.db).save({
      householdId: "h1",
      accountId: "a1",
      requestId: "basis-conflict",
      fileName: "basis-conflict.csv",
      csvText: source,
      actor,
      createdAt: "2026-03-05T00:00:00Z",
    });
    const request = {
      householdId: "h1",
      reportId: report.id,
      requestId: "basis-conflict-activation",
      assetMappings: [{ instrument: "AAPL", assetId: "asset-aapl" }],
      ignoredRows: [],
      sales: [
        {
          row: 2,
          allocations: [
            {
              existingLotId: lotId,
              quantity: { atoms: "6", scale: 0 },
              allocatedCostBasis: { currency: "USD", minor: "9960" },
            },
          ],
        },
      ],
      confirmAcquisitionBasis: true as const,
    };
    assert.throws(
      () => f.store.activate({ review: request, actor, createdAt: "2026-03-06T00:00:00Z" }),
      RobinhoodActivationConflictError,
    );
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM investment_sale_allocations").get()?.n, 1);
    assert.equal(f.store.get("h1", report.id), null);
  } finally {
    f.close();
  }
});

test("a fully disposed prior-import lot can later share its asset with a new buy", () => {
  const fullSale =
    "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n1/2/2026,1/2/2026,1/3/2026,AAPL,Apple,buy,10,10,-100\n2/2/2026,2/2/2026,2/3/2026,AAPL,Apple,sell,10,12,120\n";
  const f = fixture({ csvText: fullSale });
  try {
    const fullReview = {
      ...review(f.report.id),
      sales: [
        {
          row: 3,
          allocations: [
            {
              purchaseRow: 2,
              quantity: { atoms: "10", scale: 0 },
              allocatedCostBasis: { currency: "USD", minor: "10000" },
            },
          ],
        },
      ],
    };
    f.store.activate({ review: fullReview, actor, createdAt: "2026-01-04T00:00:00Z" });
    const source =
      "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n3/1/2026,3/1/2026,3/2/2026,AAPL,Apple,buy,2,15,-30\n";
    const report = new RobinhoodReportsStore(f.db).save({
      householdId: "h1",
      accountId: "a1",
      requestId: "post-disposal-buy",
      fileName: "post-disposal-buy.csv",
      csvText: source,
      actor,
      createdAt: "2026-03-05T00:00:00Z",
    });
    const request = {
      householdId: "h1",
      reportId: report.id,
      requestId: "post-disposal-buy-activation",
      assetMappings: [{ instrument: "AAPL", assetId: "asset-aapl" }],
      ignoredRows: [],
      sales: [],
      confirmAcquisitionBasis: true as const,
    };
    const result = f.store.activate({ review: request, actor, createdAt: "2026-03-06T00:00:00Z" });
    assert.equal(result.sourceLotCount, 1);
    assert.equal(result.activeLotCount, 1);
  } finally {
    f.close();
  }
});

test("v38 activation rows and request receipts survive v39 upgrade and replay", () => {
  const f = fixture();
  try {
    f.db.exec(
      "DROP TABLE robinhood_report_event_links; DROP INDEX robinhood_report_activations_by_account; DROP TRIGGER robinhood_report_activations_no_update; DROP TRIGGER robinhood_report_activations_no_delete; DROP TABLE robinhood_report_activations;",
    );
    f.db
      .exec(`CREATE TABLE robinhood_report_activations(household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,report_id TEXT NOT NULL,account_id TEXT NOT NULL,created_at TEXT NOT NULL,review_digest TEXT NOT NULL,source_lot_count INTEGER NOT NULL,active_lot_count INTEGER NOT NULL,sale_count INTEGER NOT NULL,PRIMARY KEY(household_id,report_id),UNIQUE(household_id,account_id),FOREIGN KEY(household_id,report_id) REFERENCES robinhood_pending_reports(household_id,id) ON DELETE RESTRICT,FOREIGN KEY(account_id,household_id) REFERENCES accounts(id,household_id) ON DELETE RESTRICT);
      CREATE TRIGGER robinhood_report_activations_no_update BEFORE UPDATE ON robinhood_report_activations BEGIN SELECT RAISE(ABORT,'immutable'); END;
      CREATE TRIGGER robinhood_report_activations_no_delete BEFORE DELETE ON robinhood_report_activations BEGIN SELECT RAISE(ABORT,'immutable'); END;`);
    const oldReview = review(f.report.id);
    const oldDigest = createHash("sha256")
      .update(
        JSON.stringify({
          householdId: "h1",
          reportId: f.report.id,
          assetMappings: [{ instrument: "AAPL", assetId: "asset-aapl" }],
          ignoredRows: [],
          sales: [
            {
              row: 3,
              allocations: [
                {
                  purchaseRow: 2,
                  quantity: { atoms: "4", scale: 0 },
                  allocatedCostBasis: { currency: "USD", minor: "40" },
                },
              ],
            },
          ],
        }),
      )
      .digest("hex");
    f.db
      .prepare("INSERT INTO robinhood_report_activations VALUES(?,?,?,?,?,?,?,?)")
      .run("h1", f.report.id, "a1", "2026-01-04T00:00:00Z", oldDigest, 1, 1, 1);
    f.db
      .prepare("INSERT INTO robinhood_activation_requests VALUES(?,?,?,?,?)")
      .run("h1", oldReview.requestId, oldDigest, f.report.id, "2026-01-04T00:00:00Z");
    f.db.exec(ROBINHOOD_RECONCILIATION_MIGRATION_SQL);
    assert.equal(f.store.get("h1", f.report.id)?.sourceLotCount, 1);
    assert.deepEqual(
      f.store.activate({ review: oldReview, actor, createdAt: "2026-02-01T00:00:00Z" }),
      {
        reportId: f.report.id,
        accountId: "a1",
        createdAt: "2026-01-04T00:00:00Z",
        sourceLotCount: 1,
        activeLotCount: 1,
        saleCount: 1,
      },
    );
  } finally {
    f.close();
  }
});
