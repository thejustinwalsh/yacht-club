import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { migrations, runMigrations } from "./migrations.ts";

test("v36 preserves existing BTC mappings and quote receipts while assigning BTC-USD", () => {
  const database = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  database.exec("PRAGMA foreign_keys=ON");
  try {
    database.exec(`
      CREATE TABLE schema_migrations(
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);
    for (const migration of migrations.slice(0, 35)) {
      database.exec("BEGIN IMMEDIATE");
      database.exec(migration.sql);
      database
        .prepare("INSERT INTO schema_migrations VALUES(?,?,?)")
        .run(migration.version, migration.name, "2026-01-01T00:00:00Z");
      database.exec("COMMIT");
    }
    assert.deepEqual(
      database
        .prepare("SELECT version FROM schema_migrations ORDER BY version")
        .all()
        .map(({ version }) => version),
      migrations.slice(0, 35).map(({ version }) => version),
    );
    database
      .prepare("INSERT INTO households VALUES(?,?,?)")
      .run("h", "Synthetic", "2026-01-01T00:00:00Z");
    database
      .prepare(
        `INSERT INTO investment_quotes
         (household_id,id,asset_id,observed_at,currency,source,delayed,quote_json,created_at,
          created_by_issuer,created_by_subject)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        "h",
        "q",
        "BTC",
        "2026-01-01T00:00:00Z",
        "USD",
        "btc-usd-public-v1",
        1,
        "{}",
        "2026-01-01T00:00:00Z",
        "issuer",
        "owner",
      );
    database
      .prepare(`INSERT INTO investment_market_mappings
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(
        "h",
        "BTC",
        1,
        "btc-usd-public-v1",
        "USD",
        1,
        0,
        "request-1",
        JSON.stringify({
          householdId: "h",
          assetId: "BTC",
          sourceId: "btc-usd-public-v1",
          currency: "USD",
          enabled: true,
          expectedRevision: 0,
        }),
        "2026-01-01T00:00:00Z",
        "issuer",
        "owner",
      );
    database
      .prepare("INSERT INTO investment_market_quote_receipts VALUES(?,?,?,?,?,?)")
      .run("h", "q", "BTC", 1, "btc-usd-public-v1", "2026-01-01T00:00:01Z");

    runMigrations(database);

    assert.equal(
      database.prepare("SELECT symbol FROM investment_market_mappings WHERE household_id='h'").get()
        ?.symbol,
      "BTC-USD",
    );
    assert.equal(
      database.prepare("SELECT COUNT(*) AS count FROM investment_market_quote_receipts").get()
        ?.count,
      1,
    );
    assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    database.close();
  }
});
