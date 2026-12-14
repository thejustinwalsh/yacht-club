/** Adds explicit provider symbols while preserving immutable quote provenance. */
export const INVESTMENT_MARKET_SYMBOLS_MIGRATION_SQL = `
DROP TRIGGER investment_market_quote_receipts_immutable_update;
DROP TRIGGER investment_market_quote_receipts_immutable_delete;
DROP TRIGGER investment_market_mappings_immutable_update;
DROP TRIGGER investment_market_mappings_immutable_delete;
DROP INDEX investment_market_mappings_latest;
ALTER TABLE investment_market_quote_receipts RENAME TO investment_market_quote_receipts_v35;
ALTER TABLE investment_market_mappings RENAME TO investment_market_mappings_v35;

CREATE TABLE investment_market_mappings (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  asset_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  source_id TEXT NOT NULL CHECK (source_id IN ('btc-usd-public-v1', 'alpaca-iex-v1')),
  symbol TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency = 'USD'),
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  expected_revision INTEGER NOT NULL CHECK (expected_revision >= 0),
  request_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  PRIMARY KEY (household_id, asset_id, revision),
  UNIQUE (household_id, request_id),
  CHECK ((source_id = 'btc-usd-public-v1' AND symbol = 'BTC-USD') OR
         (source_id = 'alpaca-iex-v1' AND length(symbol) BETWEEN 1 AND 15))
);
INSERT INTO investment_market_mappings
  (household_id,asset_id,revision,source_id,symbol,currency,enabled,expected_revision,
   request_id,payload_json,created_at,created_by_issuer,created_by_subject)
SELECT household_id,asset_id,revision,source_id,'BTC-USD',currency,enabled,expected_revision,
       request_id,payload_json,created_at,created_by_issuer,created_by_subject
FROM investment_market_mappings_v35;

CREATE TABLE investment_market_quote_receipts (
  household_id TEXT NOT NULL,
  quote_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  mapping_revision INTEGER NOT NULL CHECK (mapping_revision > 0),
  source_id TEXT NOT NULL CHECK (source_id IN ('btc-usd-public-v1', 'alpaca-iex-v1')),
  received_at TEXT NOT NULL,
  PRIMARY KEY (household_id, quote_id),
  FOREIGN KEY (household_id, asset_id, mapping_revision)
    REFERENCES investment_market_mappings(household_id, asset_id, revision) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, quote_id)
    REFERENCES investment_quotes(household_id, id) ON DELETE RESTRICT
);
INSERT INTO investment_market_quote_receipts
  (household_id,quote_id,asset_id,mapping_revision,source_id,received_at)
SELECT household_id,quote_id,asset_id,mapping_revision,source_id,received_at
FROM investment_market_quote_receipts_v35;
DROP TABLE investment_market_quote_receipts_v35;
DROP TABLE investment_market_mappings_v35;

CREATE INDEX investment_market_mappings_latest
  ON investment_market_mappings(household_id, asset_id, revision DESC);
CREATE TRIGGER investment_market_mappings_immutable_update
  BEFORE UPDATE ON investment_market_mappings
  BEGIN SELECT RAISE(ABORT, 'investment market mappings are immutable'); END;
CREATE TRIGGER investment_market_mappings_immutable_delete
  BEFORE DELETE ON investment_market_mappings
  BEGIN SELECT RAISE(ABORT, 'investment market mappings are immutable'); END;
CREATE TRIGGER investment_market_quote_receipts_immutable_update
  BEFORE UPDATE ON investment_market_quote_receipts
  BEGIN SELECT RAISE(ABORT, 'investment market quote receipts are immutable'); END;
CREATE TRIGGER investment_market_quote_receipts_immutable_delete
  BEFORE DELETE ON investment_market_quote_receipts
  BEGIN SELECT RAISE(ABORT, 'investment market quote receipts are immutable'); END;`;
