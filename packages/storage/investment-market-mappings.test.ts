import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import { runMigrations } from "./migrations.ts";
import {
  InvestmentMarketMappingConflictError,
  InvestmentMarketMappingRevisionConflictError,
  InvestmentMarketMappingStore,
  type SaveInvestmentMarketMappingInput,
} from "./investment-market-mappings.ts";

const at = "2026-01-01T00:00:00.000Z";
const actor = { issuer: "https://access.example.test", subject: "owner-a" };
const otherActor = { issuer: "https://access.example.test", subject: "owner-b" };

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-market-mappings-"));
  const path = join(directory, "app.sqlite");
  const database = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  database.exec("PRAGMA foreign_keys=ON");
  runMigrations(database);
  database
    .prepare("INSERT INTO households(id,name,created_at) VALUES (?,?,?)")
    .run("household-a", "Synthetic A", at);
  database
    .prepare("INSERT INTO households(id,name,created_at) VALUES (?,?,?)")
    .run("household-b", "Synthetic B", at);
  const addLot = (householdId: string, id: string, assetId: string, currency = "USD") =>
    database
      .prepare(
        `INSERT INTO investment_lots
         (household_id,id,asset_id,acquired_on,cost_basis_currency,lot_json,
          created_at,created_by_issuer,created_by_subject)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      )
      .run(householdId, id, assetId, "2025-01-01", currency, "{}", at, actor.issuer, actor.subject);
  return {
    database,
    path,
    directory,
    addLot,
    dispose() {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function input(
  overrides: Partial<SaveInvestmentMarketMappingInput> = {},
): SaveInvestmentMarketMappingInput {
  return {
    householdId: "household-a",
    assetId: "BTC",
    sourceId: "btc-usd-public-v1",
    currency: "USD",
    enabled: true,
    expectedRevision: 0,
    requestId: "mapping-request-1",
    actor,
    ...overrides,
  };
}

test("market mappings persist immutable revisions and replay the original result", () => {
  const f = fixture();
  try {
    f.addLot("household-a", "lot-btc-a", "BTC");
    f.addLot("household-b", "lot-btc-b", "BTC");
    const store = new InvestmentMarketMappingStore(f.database);
    const first = store.save(input());
    assert.equal(first.replayed, false);
    assert.equal(first.mapping.revision, 1);
    assert.deepEqual(store.save(input()), { ...first, replayed: true });

    const disabled = store.save(
      input({ enabled: false, expectedRevision: 1, requestId: "mapping-request-2" }),
    );
    assert.equal(disabled.mapping.revision, 2);
    assert.equal(disabled.mapping.enabled, false);
    assert.equal(store.get("household-a", "BTC")?.revision, 2);
    assert.deepEqual(store.list("household-a"), [disabled.mapping]);
    assert.deepEqual(store.list("household-b"), []);
    assert.equal(store.get("household-b", "BTC"), null);
    assert.deepEqual(store.listEnabled(), []);

    const otherHousehold = store.save(
      input({
        householdId: "household-b",
        expectedRevision: 0,
        requestId: "mapping-request-b",
      }),
    );
    assert.equal(otherHousehold.mapping.revision, 1);
    assert.deepEqual(store.listEnabled(), [otherHousehold.mapping]);
    assert.throws(
      () => store.save(input({ expectedRevision: 0, requestId: "stale-request" })),
      InvestmentMarketMappingRevisionConflictError,
    );

    f.database.close();
    const reopened = new DatabaseSync(f.path, { enableForeignKeyConstraints: true });
    try {
      const reloaded = new InvestmentMarketMappingStore(reopened);
      assert.equal(reloaded.get("household-a", "BTC")?.revision, 2);
      assert.equal(reloaded.get("household-a", "BTC")?.enabled, false);
      assert.equal(reloaded.get("household-b", "BTC")?.revision, 1);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("mapping conflicts and invalid assets leave mappings and audit unchanged", () => {
  const f = fixture();
  try {
    f.addLot("household-a", "lot-btc-a", "BTC");
    const store = new InvestmentMarketMappingStore(f.database);
    const saved = store.save(input());
    const auditCount = Number(
      f.database
        .prepare("SELECT COUNT(*) AS count FROM audit_events WHERE household_id=?")
        .get("household-a")!.count,
    );
    assert.throws(
      () => store.save(input({ enabled: false })),
      InvestmentMarketMappingConflictError,
    );
    assert.throws(
      () => store.save(input({ actor: otherActor })),
      InvestmentMarketMappingConflictError,
    );
    assert.throws(
      () => store.save(input({ assetId: "NO-LOT", requestId: "missing-lot" })),
      /requires a saved lot/,
    );
    assert.throws(
      () => store.save(input({ sourceId: "unsupported-v1", requestId: "unsupported" })),
      /not supported/,
    );
    assert.throws(
      () => store.save(input({ currency: "EUR", requestId: "wrong-currency" })),
      /requires USD/,
    );
    assert.equal(store.get("household-a", "BTC")?.revision, saved.mapping.revision);
    assert.equal(store.get("household-a", "NO-LOT"), null);
    assert.equal(
      Number(
        f.database
          .prepare("SELECT COUNT(*) AS count FROM audit_events WHERE household_id=?")
          .get("household-a")!.count,
      ),
      auditCount,
    );
  } finally {
    f.dispose();
  }
});

test("stores an explicit Alpaca symbol with its immutable mapping revision", () => {
  const f = fixture();
  try {
    f.addLot("household-a", "lot-vti", "VTI");
    const store = new InvestmentMarketMappingStore(f.database);
    const saved = store.save(
      input({
        assetId: "VTI",
        sourceId: "alpaca-iex-v1",
        symbol: "VTI",
        requestId: "vti-alpaca-map",
      }),
    );
    assert.equal(saved.mapping.sourceId, "alpaca-iex-v1");
    assert.equal(saved.mapping.symbol, "VTI");
    assert.equal(store.get("household-a", "VTI")?.symbol, "VTI");
    assert.equal(store.listEnabled()[0]?.symbol, "VTI");
    assert.throws(
      () =>
        store.save(
          input({
            assetId: "VTI",
            sourceId: "alpaca-iex-v1",
            symbol: "lowercase",
            requestId: "invalid-vti-symbol",
          }),
        ),
      /symbol/i,
    );
  } finally {
    f.dispose();
  }
});

test("mapping rejects lot and quote currency mismatches and records quote provenance", () => {
  const f = fixture();
  try {
    f.addLot("household-a", "lot-btc-a", "BTC", "EUR");
    f.addLot("household-a", "lot-eth-a", "ETH");
    f.addLot("household-a", "lot-gld-a", "GLD");
    const store = new InvestmentMarketMappingStore(f.database);
    assert.throws(() => store.save(input()), /must match every asset lot/);
    assert.equal(store.get("household-a", "BTC"), null);

    f.database
      .prepare(
        `INSERT INTO investment_quotes
         (household_id,id,asset_id,observed_at,currency,source,delayed,quote_json,
          created_at,created_by_issuer,created_by_subject)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        "household-a",
        "quote-gld",
        "GLD",
        at,
        "EUR",
        "fixture",
        1,
        "{}",
        at,
        actor.issuer,
        actor.subject,
      );
    assert.throws(
      () => store.save(input({ assetId: "GLD", requestId: "quote-currency-mismatch" })),
      /must match every asset quote/,
    );
    assert.equal(store.get("household-a", "GLD"), null);

    const saved = store.save(input({ assetId: "ETH" }));
    f.database
      .prepare(
        `INSERT INTO investment_quotes
         (household_id,id,asset_id,observed_at,currency,source,delayed,quote_json,
          created_at,created_by_issuer,created_by_subject)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        "household-a",
        "quote-eth-usd",
        "ETH",
        at,
        "USD",
        "fixture",
        1,
        "{}",
        at,
        actor.issuer,
        actor.subject,
      );
    f.database
      .prepare(
        `INSERT INTO investment_market_quote_receipts
         (household_id,quote_id,asset_id,mapping_revision,source_id,received_at)
         VALUES (?,?,?,?,?,?)`,
      )
      .run(
        "household-a",
        "quote-eth-usd",
        "ETH",
        saved.mapping.revision,
        saved.mapping.sourceId,
        at,
      );
    f.database
      .prepare(
        `INSERT INTO investment_quotes
         (household_id,id,asset_id,observed_at,currency,source,delayed,quote_json,
          created_at,created_by_issuer,created_by_subject)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        "household-a",
        "quote-eth-usd-2",
        "ETH",
        at,
        "USD",
        "fixture",
        1,
        "{}",
        at,
        actor.issuer,
        actor.subject,
      );
    assert.throws(
      () =>
        f.database
          .prepare(
            `INSERT INTO investment_market_quote_receipts
           (household_id,quote_id,asset_id,mapping_revision,source_id,received_at)
           VALUES (?,?,?,?,?,?)`,
          )
          .run("household-a", "quote-eth-usd-2", "ETH", 99, saved.mapping.sourceId, at),
      /FOREIGN KEY constraint failed/,
    );
  } finally {
    f.dispose();
  }
});

test("history returns only recent, receipt-backed observations for the current symbol", () => {
  const f = fixture();
  try {
    f.addLot("household-a", "lot-vti", "VTI");
    const store = new InvestmentMarketMappingStore(f.database);
    const first = store.save(
      input({
        assetId: "VTI",
        sourceId: "alpaca-iex-v1",
        symbol: "VTI",
        requestId: "history-map-1",
      }),
    ).mapping;
    const putQuote = (
      id: string,
      revision: number,
      symbolAsset: string,
      observedAt: string,
      receivedAt: string,
    ) => {
      const quote = {
        assetId: symbolAsset,
        unitPrice: { currency: "USD", minorAtoms: String(id.length), scale: 0 },
        observedAt,
        source: "Alpaca IEX",
        delayed: true,
      };
      f.database
        .prepare(`INSERT INTO investment_quotes
        (household_id,id,asset_id,observed_at,currency,source,delayed,quote_json,created_at,created_by_issuer,created_by_subject)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(
          "household-a",
          id,
          "VTI",
          observedAt,
          "USD",
          "Alpaca IEX",
          1,
          JSON.stringify(quote),
          receivedAt,
          actor.issuer,
          actor.subject,
        );
      f.database
        .prepare(`INSERT INTO investment_market_quote_receipts
        (household_id,quote_id,asset_id,mapping_revision,source_id,received_at) VALUES (?,?,?,?,?,?)`)
        .run("household-a", id, "VTI", revision, "alpaca-iex-v1", receivedAt);
    };
    putQuote(
      "history-old",
      first.revision,
      "VTI",
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:01.000Z",
    );
    putQuote(
      "history-future",
      first.revision,
      "VTI",
      "2026-01-02T00:00:01.000Z",
      "2026-01-02T00:00:02.000Z",
    );
    putQuote(
      "history-received-future",
      first.revision,
      "VTI",
      "2026-01-01T23:59:00.000Z",
      "2026-01-02T00:00:01.000Z",
    );
    putQuote(
      "history-good",
      first.revision,
      "VTI",
      "2026-01-01T23:59:00.000Z",
      "2026-01-01T23:59:02.000Z",
    );
    f.database
      .prepare(`INSERT INTO investment_quotes
      (household_id,id,asset_id,observed_at,currency,source,delayed,quote_json,created_at,created_by_issuer,created_by_subject)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(
        "household-a",
        "history-no-receipt",
        "VTI",
        "2026-01-01T23:58:00.000Z",
        "USD",
        "Alpaca IEX",
        1,
        JSON.stringify({
          assetId: "VTI",
          unitPrice: { currency: "USD", minorAtoms: "2", scale: 0 },
          observedAt: "2026-01-01T23:58:00.000Z",
          source: "Alpaca IEX",
          delayed: true,
        }),
        at,
        actor.issuer,
        actor.subject,
      );
    const putMalformed = (id: string, quote: unknown, observedAt: string, receivedAt: string) => {
      f.database
        .prepare(`INSERT INTO investment_quotes
        (household_id,id,asset_id,observed_at,currency,source,delayed,quote_json,created_at,created_by_issuer,created_by_subject)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(
          "household-a",
          id,
          "VTI",
          observedAt,
          "USD",
          "Alpaca IEX",
          1,
          JSON.stringify(quote),
          receivedAt,
          actor.issuer,
          actor.subject,
        );
      f.database
        .prepare(`INSERT INTO investment_market_quote_receipts
        (household_id,quote_id,asset_id,mapping_revision,source_id,received_at) VALUES (?,?,?,?,?,?)`)
        .run("household-a", id, "VTI", first.revision, "alpaca-iex-v1", receivedAt);
    };
    const malformedAt = "2026-01-01T23:57:00.000Z";
    putMalformed(
      "history-invalid-atoms",
      {
        assetId: "VTI",
        unitPrice: { currency: "USD", minorAtoms: "01", scale: 2 },
        observedAt: malformedAt,
        source: "Alpaca IEX",
        delayed: true,
      },
      malformedAt,
      "2026-01-01T23:57:01.000Z",
    );
    putMalformed(
      "history-invalid-scale",
      {
        assetId: "VTI",
        unitPrice: { currency: "USD", minorAtoms: "100", scale: 19 },
        observedAt: malformedAt,
        source: "Alpaca IEX",
        delayed: true,
      },
      malformedAt,
      "2026-01-01T23:57:01.000Z",
    );
    putMalformed(
      "history-observed-after-receipt",
      {
        assetId: "VTI",
        unitPrice: { currency: "USD", minorAtoms: "100", scale: 2 },
        observedAt: "2026-01-01T23:57:02.000Z",
        source: "Alpaca IEX",
        delayed: true,
      },
      "2026-01-01T23:57:02.000Z",
      "2026-01-01T23:57:01.000Z",
    );
    putMalformed(
      "history-noncanonical-time",
      {
        assetId: "VTI",
        unitPrice: { currency: "USD", minorAtoms: "100", scale: 2 },
        observedAt: "2026-01-01T23:57:03Z",
        source: "Alpaca IEX",
        delayed: true,
      },
      "2026-01-01T23:57:03Z",
      "2026-01-01T23:57:04Z",
    );
    store.save(
      input({
        assetId: "VTI",
        sourceId: "alpaca-iex-v1",
        symbol: "VOO",
        enabled: false,
        expectedRevision: 1,
        requestId: "history-remap",
      }),
    );
    const remapped = store.history("household-a", "VTI", "2026-01-02T00:00:00.000Z");
    assert.equal(remapped?.symbol, "VOO");
    assert.equal(remapped?.enabled, false);
    assert.deepEqual(remapped?.observations, []);

    store.save(
      input({
        assetId: "VTI",
        sourceId: "alpaca-iex-v1",
        symbol: "VTI",
        enabled: false,
        expectedRevision: 2,
        requestId: "history-back-vti",
      }),
    );
    const resumed = store.history("household-a", "VTI", "2026-01-02T00:00:00.000Z");
    assert.equal(resumed?.symbol, "VTI");
    assert.deepEqual(
      resumed?.observations.map(({ id }) => id),
      ["history-old", "history-good"],
    );
  } finally {
    f.dispose();
  }
});

test("history chooses newest 300 points and returns them chronologically", () => {
  const f = fixture();
  try {
    f.addLot("household-a", "lot-vti", "VTI");
    const store = new InvestmentMarketMappingStore(f.database);
    const mapping = store.save(
      input({ assetId: "VTI", sourceId: "alpaca-iex-v1", symbol: "VTI", requestId: "bounded-map" }),
    ).mapping;
    for (let index = 0; index < 305; index += 1) {
      const observedAt = new Date(
        Date.parse("2026-01-01T00:00:00.000Z") + index * 1000,
      ).toISOString();
      const id = `bounded-${String(index).padStart(3, "0")}`;
      const quote = {
        assetId: "VTI",
        unitPrice: { currency: "USD", minorAtoms: String(index), scale: 0 },
        observedAt,
        source: "Alpaca IEX",
        delayed: true,
      };
      f.database
        .prepare(`INSERT INTO investment_quotes
        (household_id,id,asset_id,observed_at,currency,source,delayed,quote_json,created_at,created_by_issuer,created_by_subject)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(
          "household-a",
          id,
          "VTI",
          observedAt,
          "USD",
          "Alpaca IEX",
          1,
          JSON.stringify(quote),
          observedAt,
          actor.issuer,
          actor.subject,
        );
      f.database
        .prepare(`INSERT INTO investment_market_quote_receipts
        (household_id,quote_id,asset_id,mapping_revision,source_id,received_at) VALUES (?,?,?,?,?,?)`)
        .run("household-a", id, "VTI", mapping.revision, mapping.sourceId, observedAt);
    }
    const history = store.history("household-a", "VTI", "2026-01-01T00:10:00.000Z");
    assert.equal(history?.observations.length, 300);
    assert.equal(history?.observations[0]?.id, "bounded-005");
    assert.equal(history?.observations.at(-1)?.id, "bounded-304");
  } finally {
    f.dispose();
  }
});

test("collection status keeps newest outcome and the last success for the current revision", () => {
  const f = fixture();
  try {
    f.addLot("household-a", "lot-vti", "VTI");
    f.addLot("household-b", "lot-vti-b", "VTI");
    const store = new InvestmentMarketMappingStore(f.database);
    const mapping = store.save(
      input({
        assetId: "VTI",
        sourceId: "alpaca-iex-v1",
        symbol: "VTI",
        requestId: "collection-status-map",
      }),
    ).mapping;
    const at1 = "2026-01-01T00:00:00.000Z";
    const at2 = "2026-01-01T00:05:00.000Z";
    const at3 = "2026-01-01T00:10:00.000Z";
    assert.equal(store.collectionStatus("household-a", "VTI"), null);
    assert.equal(
      store.recordCollectionOutcome({
        householdId: "household-a",
        assetId: "VTI",
        mappingRevision: mapping.revision,
        outcome: "failed",
        attemptedAt: at1,
      }),
      true,
    );
    assert.deepEqual(store.collectionStatus("household-a", "VTI"), {
      assetId: "VTI",
      mappingRevision: 1,
      outcome: "failed",
      attemptedAt: at1,
      lastSucceededAt: null,
    });
    assert.equal(
      store.recordCollectionOutcome({
        householdId: "household-a",
        assetId: "VTI",
        mappingRevision: 1,
        outcome: "succeeded",
        attemptedAt: at2,
      }),
      true,
    );
    assert.equal(
      store.recordCollectionOutcome({
        householdId: "household-a",
        assetId: "VTI",
        mappingRevision: 1,
        outcome: "failed",
        attemptedAt: at3,
      }),
      true,
    );
    assert.deepEqual(store.collectionStatus("household-a", "VTI"), {
      assetId: "VTI",
      mappingRevision: 1,
      outcome: "failed",
      attemptedAt: at3,
      lastSucceededAt: at2,
    });
    assert.equal(
      store.recordCollectionOutcome({
        householdId: "household-a",
        assetId: "VTI",
        mappingRevision: 1,
        outcome: "succeeded",
        attemptedAt: at3,
      }),
      false,
      "equal timestamps do not overwrite the committed outcome",
    );
    assert.equal(
      store.recordCollectionOutcome({
        householdId: "household-a",
        assetId: "VTI",
        mappingRevision: 1,
        outcome: "succeeded",
        attemptedAt: at2,
      }),
      false,
      "older attempts are ignored",
    );
    assert.equal(store.collectionStatus("household-b", "VTI"), null);
    assert.throws(
      () =>
        store.recordCollectionOutcome({
          householdId: "household-a",
          assetId: "VTI",
          mappingRevision: 1,
          outcome: "failed",
          attemptedAt: "2026-01-01T00:11:00Z",
        }),
      /canonical UTC instant/,
    );

    f.database.close();
    const reopened = new DatabaseSync(f.path, { enableForeignKeyConstraints: true });
    try {
      const restored = new InvestmentMarketMappingStore(reopened);
      assert.deepEqual(restored.collectionStatus("household-a", "VTI"), {
        assetId: "VTI",
        mappingRevision: 1,
        outcome: "failed",
        attemptedAt: at3,
        lastSucceededAt: at2,
      });
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("collection status is fenced by current enabled mapping revision", () => {
  const f = fixture();
  try {
    f.addLot("household-a", "lot-vti", "VTI");
    const store = new InvestmentMarketMappingStore(f.database);
    store.save(
      input({ assetId: "VTI", sourceId: "alpaca-iex-v1", symbol: "VTI", requestId: "fence-map-1" }),
    );
    const firstAttempt = "2026-01-01T00:00:00.000Z";
    assert.equal(
      store.recordCollectionOutcome({
        householdId: "household-a",
        assetId: "VTI",
        mappingRevision: 1,
        outcome: "succeeded",
        attemptedAt: firstAttempt,
      }),
      true,
    );
    store.save(
      input({
        assetId: "VTI",
        sourceId: "alpaca-iex-v1",
        symbol: "VOO",
        enabled: true,
        expectedRevision: 1,
        requestId: "fence-map-2",
      }),
    );
    assert.equal(store.collectionStatus("household-a", "VTI"), null);
    assert.equal(
      store.recordCollectionOutcome({
        householdId: "household-a",
        assetId: "VTI",
        mappingRevision: 1,
        outcome: "failed",
        attemptedAt: "2026-01-01T00:05:00.000Z",
      }),
      false,
      "an old symbol mapping cannot publish status",
    );
    assert.equal(
      store.recordCollectionOutcome({
        householdId: "household-a",
        assetId: "VTI",
        mappingRevision: 2,
        outcome: "failed",
        attemptedAt: "2026-01-01T00:05:00.000Z",
      }),
      true,
    );
    store.save(
      input({
        assetId: "VTI",
        sourceId: "alpaca-iex-v1",
        symbol: "VOO",
        enabled: false,
        expectedRevision: 2,
        requestId: "fence-map-pause",
      }),
    );
    assert.equal(store.collectionStatus("household-a", "VTI"), null);
    assert.equal(
      store.recordCollectionOutcome({
        householdId: "household-a",
        assetId: "VTI",
        mappingRevision: 3,
        outcome: "succeeded",
        attemptedAt: "2026-01-01T00:10:00.000Z",
      }),
      false,
      "paused mapping cannot publish a status",
    );
    store.save(
      input({
        assetId: "VTI",
        sourceId: "alpaca-iex-v1",
        symbol: "VOO",
        enabled: true,
        expectedRevision: 3,
        requestId: "fence-map-resume",
      }),
    );
    assert.equal(store.collectionStatus("household-a", "VTI"), null);
    assert.equal(
      store.recordCollectionOutcome({
        householdId: "household-a",
        assetId: "VTI",
        mappingRevision: 2,
        outcome: "succeeded",
        attemptedAt: "2026-01-01T00:15:00.000Z",
      }),
      false,
      "resuming creates a new revision without reusing old status",
    );
  } finally {
    f.dispose();
  }
});
