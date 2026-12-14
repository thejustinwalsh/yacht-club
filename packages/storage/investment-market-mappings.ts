import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { InvestmentQuoteDto } from "../domain/src/investment-rules.ts";

export const INVESTMENT_MARKET_MAPPINGS_MIGRATION_SQL = `
CREATE TABLE investment_market_mappings (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  asset_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  source_id TEXT NOT NULL CHECK (source_id = 'btc-usd-public-v1'),
  currency TEXT NOT NULL CHECK (currency = 'USD'),
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  expected_revision INTEGER NOT NULL CHECK (expected_revision >= 0),
  request_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  PRIMARY KEY (household_id, asset_id, revision),
  UNIQUE (household_id, request_id)
);
CREATE INDEX investment_market_mappings_latest
  ON investment_market_mappings(household_id, asset_id, revision DESC);
CREATE TRIGGER investment_market_mappings_immutable_update
  BEFORE UPDATE ON investment_market_mappings
  BEGIN SELECT RAISE(ABORT, 'investment market mappings are immutable'); END;
CREATE TRIGGER investment_market_mappings_immutable_delete
  BEFORE DELETE ON investment_market_mappings
  BEGIN SELECT RAISE(ABORT, 'investment market mappings are immutable'); END;
CREATE TABLE investment_market_quote_receipts (
  household_id TEXT NOT NULL,
  quote_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  mapping_revision INTEGER NOT NULL CHECK (mapping_revision > 0),
  source_id TEXT NOT NULL CHECK (source_id = 'btc-usd-public-v1'),
  received_at TEXT NOT NULL,
  PRIMARY KEY (household_id, quote_id),
  FOREIGN KEY (household_id, asset_id, mapping_revision)
    REFERENCES investment_market_mappings(household_id, asset_id, revision) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, quote_id)
    REFERENCES investment_quotes(household_id, id) ON DELETE RESTRICT
);
CREATE TRIGGER investment_market_quote_receipts_immutable_update
  BEFORE UPDATE ON investment_market_quote_receipts
  BEGIN SELECT RAISE(ABORT, 'investment market quote receipts are immutable'); END;
CREATE TRIGGER investment_market_quote_receipts_immutable_delete
  BEFORE DELETE ON investment_market_quote_receipts
  BEGIN SELECT RAISE(ABORT, 'investment market quote receipts are immutable'); END;`;

export const INVESTMENT_MARKET_COLLECTION_STATUS_MIGRATION_SQL = `
CREATE TABLE investment_market_collection_status (
  household_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  mapping_revision INTEGER NOT NULL CHECK (mapping_revision > 0),
  outcome TEXT NOT NULL CHECK (outcome IN ('succeeded', 'failed')),
  attempted_at TEXT NOT NULL,
  last_succeeded_at TEXT,
  PRIMARY KEY (household_id, asset_id, mapping_revision),
  FOREIGN KEY (household_id, asset_id, mapping_revision)
    REFERENCES investment_market_mappings(household_id, asset_id, revision) ON DELETE RESTRICT,
  CHECK (last_succeeded_at IS NULL OR last_succeeded_at <= attempted_at)
);
CREATE INDEX investment_market_collection_status_by_attempt
  ON investment_market_collection_status(household_id, attempted_at DESC);`;

export type MarketMappingActor = Readonly<{ issuer: string; subject: string }>;

export type InvestmentMarketMapping = Readonly<{
  householdId: string;
  assetId: string;
  sourceId: "btc-usd-public-v1" | "alpaca-iex-v1";
  symbol: string;
  currency: "USD";
  enabled: boolean;
  revision: number;
  createdAt: string;
  createdBy: MarketMappingActor;
}>;

export type SaveInvestmentMarketMappingInput = Readonly<{
  householdId: string;
  assetId: string;
  sourceId: string;
  symbol?: string;
  currency: string;
  enabled: boolean;
  expectedRevision: number;
  requestId: string;
  actor: MarketMappingActor;
}>;

export type SaveInvestmentMarketMappingResult = Readonly<{
  mapping: InvestmentMarketMapping;
  replayed: boolean;
}>;

export type InvestmentMarketHistory = Readonly<{
  assetId: string;
  sourceId: InvestmentMarketMapping["sourceId"];
  symbol: string;
  currency: "USD";
  mappingRevision: number;
  enabled: boolean;
  asOf: string;
  observations: readonly Readonly<{
    id: string;
    quote: InvestmentQuoteDto;
    receivedAt: string;
  }>[];
}>;

export type InvestmentMarketCollectionStatus = Readonly<{
  assetId: string;
  mappingRevision: number;
  outcome: "succeeded" | "failed";
  attemptedAt: string;
  lastSucceededAt: string | null;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCanonicalUtcInstant(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    return new Date(value).toISOString() === value;
  } catch {
    return false;
  }
}

export class InvestmentMarketMappingConflictError extends Error {
  override name = "InvestmentMarketMappingConflictError";
}

export class InvestmentMarketMappingRevisionConflictError extends Error {
  override name = "InvestmentMarketMappingRevisionConflictError";
}

const BTC_SOURCE_ID = "btc-usd-public-v1" as const;
const ALPACA_SOURCE_ID = "alpaca-iex-v1" as const;
const CURRENCY = "USD" as const;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SYMBOL = /^[A-Z][A-Z0-9.-]{0,14}$/;

type MappingRow = Record<string, unknown>;

function identifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !ID.test(value)) {
    throw new TypeError(`${label} is invalid.`);
  }
  return value;
}

function actorIdentity(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 256 ||
    value.trim() !== value ||
    [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function normalizedInput(input: SaveInvestmentMarketMappingInput) {
  const householdId = identifier(input.householdId, "Household id");
  const assetId = identifier(input.assetId, "Asset id");
  const requestId = identifier(input.requestId, "Request id");
  const issuer = actorIdentity(input.actor?.issuer, "Actor issuer");
  const subject = actorIdentity(input.actor?.subject, "Actor subject");
  if (input.sourceId !== BTC_SOURCE_ID && input.sourceId !== ALPACA_SOURCE_ID)
    throw new TypeError("Investment market source is not supported.");
  const symbol = input.sourceId === BTC_SOURCE_ID ? "BTC-USD" : input.symbol;
  if (typeof symbol !== "string" || !SYMBOL.test(symbol))
    throw new TypeError("A valid market symbol is required.");
  if (input.currency !== CURRENCY)
    throw new TypeError("Investment market source requires USD currency.");
  if (typeof input.enabled !== "boolean")
    throw new TypeError("Investment market mapping enabled must be boolean.");
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
    throw new TypeError("Expected mapping revision must be a non-negative integer.");
  const actor = { issuer, subject };
  const payload = JSON.stringify({
    householdId,
    assetId,
    sourceId: input.sourceId,
    symbol,
    currency: CURRENCY,
    enabled: input.enabled,
    expectedRevision: input.expectedRevision,
  });
  return {
    householdId,
    assetId,
    sourceId: input.sourceId,
    symbol,
    currency: CURRENCY,
    enabled: input.enabled,
    expectedRevision: input.expectedRevision,
    requestId,
    actor,
    payload,
  } as const;
}

function mappingFromRow(row: MappingRow): InvestmentMarketMapping {
  const sourceId = String(row.source_id);
  if (sourceId !== BTC_SOURCE_ID && sourceId !== ALPACA_SOURCE_ID)
    throw new TypeError("Saved investment market source is invalid.");
  const symbol = String(row.symbol);
  if (!SYMBOL.test(symbol)) throw new TypeError("Saved investment market symbol is invalid.");
  return Object.freeze({
    householdId: String(row.household_id),
    assetId: String(row.asset_id),
    sourceId,
    symbol,
    currency: CURRENCY,
    enabled: Number(row.enabled) === 1,
    revision: Number(row.revision),
    createdAt: String(row.created_at),
    createdBy: Object.freeze({
      issuer: String(row.created_by_issuer),
      subject: String(row.created_by_subject),
    }),
  });
}

function sameRequest(row: MappingRow, input: ReturnType<typeof normalizedInput>) {
  const payloadMatches =
    row.payload_json === input.payload ||
    (input.sourceId === BTC_SOURCE_ID &&
      row.payload_json ===
        JSON.stringify({
          householdId: input.householdId,
          assetId: input.assetId,
          sourceId: BTC_SOURCE_ID,
          currency: CURRENCY,
          enabled: input.enabled,
          expectedRevision: input.expectedRevision,
        }));
  return (
    payloadMatches &&
    row.created_by_issuer === input.actor.issuer &&
    row.created_by_subject === input.actor.subject
  );
}

function rowForRequest(
  database: DatabaseSync,
  householdId: string,
  requestId: string,
): MappingRow | undefined {
  return database
    .prepare(
      `SELECT household_id,asset_id,revision,source_id,symbol,currency,enabled,
              payload_json,created_at,created_by_issuer,created_by_subject
       FROM investment_market_mappings WHERE household_id=? AND request_id=?`,
    )
    .get(householdId, requestId);
}

export class InvestmentMarketMappingStore {
  private readonly database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.database = database;
  }

  save(input: SaveInvestmentMarketMappingInput): SaveInvestmentMarketMappingResult {
    const value = normalizedInput(input);
    const nested = this.database.isTransaction;
    this.database.exec(nested ? "SAVEPOINT investment_market_mapping_save" : "BEGIN IMMEDIATE");
    try {
      const replay = rowForRequest(this.database, value.householdId, value.requestId);
      if (replay !== undefined) {
        if (!sameRequest(replay, value))
          throw new InvestmentMarketMappingConflictError(
            "Mapping request id already contains a different payload or actor.",
          );
        this.database.exec(nested ? "RELEASE investment_market_mapping_save" : "COMMIT");
        return { mapping: mappingFromRow(replay), replayed: true };
      }

      const household = this.database
        .prepare("SELECT 1 FROM households WHERE id=?")
        .get(value.householdId);
      if (household === undefined)
        throw new RangeError("Investment market mapping household does not exist.");

      const lots = this.database
        .prepare(
          `SELECT cost_basis_currency AS currency FROM investment_lots
           WHERE household_id=? AND asset_id=?`,
        )
        .all(value.householdId, value.assetId);
      if (lots.length === 0)
        throw new RangeError("Investment market mapping requires a saved lot for this asset.");
      if (lots.some((lot) => String(lot.currency).toUpperCase() !== value.currency))
        throw new TypeError("Investment market mapping currency must match every asset lot.");

      const quotes = this.database
        .prepare(
          `SELECT currency FROM investment_quotes
           WHERE household_id=? AND asset_id=?`,
        )
        .all(value.householdId, value.assetId);
      if (quotes.some((quote) => String(quote.currency).toUpperCase() !== value.currency))
        throw new TypeError("Investment market mapping currency must match every asset quote.");

      const latest = this.database
        .prepare(
          `SELECT revision FROM investment_market_mappings
           WHERE household_id=? AND asset_id=? ORDER BY revision DESC LIMIT 1`,
        )
        .get(value.householdId, value.assetId) as { revision: number } | undefined;
      const currentRevision = latest?.revision ?? 0;
      if (currentRevision !== value.expectedRevision)
        throw new InvestmentMarketMappingRevisionConflictError(
          `Expected mapping revision ${value.expectedRevision}, current revision is ${currentRevision}.`,
        );

      const revision = currentRevision + 1;
      const createdAt = new Date().toISOString();
      this.database
        .prepare(
          `INSERT INTO investment_market_mappings
           (household_id,asset_id,revision,source_id,symbol,currency,enabled,
            expected_revision,request_id,payload_json,created_at,
            created_by_issuer,created_by_subject)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          value.householdId,
          value.assetId,
          revision,
          value.sourceId,
          value.symbol,
          value.currency,
          value.enabled ? 1 : 0,
          value.expectedRevision,
          value.requestId,
          value.payload,
          createdAt,
          value.actor.issuer,
          value.actor.subject,
        );
      this.database
        .prepare(
          `INSERT INTO audit_events
           (id,household_id,action,entity_type,entity_id,created_at,
            actor_issuer,actor_subject)
           VALUES (?,?,?,?,?,?,?,?)`,
        )
        .run(
          randomUUID(),
          value.householdId,
          "investment-market-mapping.saved",
          "investment_market_mapping",
          value.assetId,
          createdAt,
          value.actor.issuer,
          value.actor.subject,
        );
      this.database.exec(nested ? "RELEASE investment_market_mapping_save" : "COMMIT");
      return {
        mapping: Object.freeze({
          householdId: value.householdId,
          assetId: value.assetId,
          sourceId: value.sourceId,
          symbol: value.symbol,
          currency: value.currency,
          enabled: value.enabled,
          revision,
          createdAt,
          createdBy: value.actor,
        }),
        replayed: false,
      };
    } catch (error) {
      this.database.exec(
        nested
          ? "ROLLBACK TO investment_market_mapping_save; RELEASE investment_market_mapping_save"
          : "ROLLBACK",
      );
      throw error;
    }
  }

  get(householdId: string, assetId: string): InvestmentMarketMapping | null {
    const household = identifier(householdId, "Household id");
    const asset = identifier(assetId, "Asset id");
    const row = this.database
      .prepare(
        `SELECT household_id,asset_id,revision,source_id,symbol,currency,enabled,
                created_at,created_by_issuer,created_by_subject
         FROM investment_market_mappings
         WHERE household_id=? AND asset_id=? ORDER BY revision DESC LIMIT 1`,
      )
      .get(household, asset);
    return row === undefined ? null : mappingFromRow(row);
  }

  list(householdId: string): readonly InvestmentMarketMapping[] {
    const household = identifier(householdId, "Household id");
    const rows = this.database
      .prepare(
        `SELECT current.household_id,current.asset_id,current.revision,
                current.source_id,current.symbol,current.currency,current.enabled,current.created_at,
                current.created_by_issuer,current.created_by_subject
         FROM investment_market_mappings current
         WHERE current.household_id=? AND current.revision=(
           SELECT MAX(latest.revision) FROM investment_market_mappings latest
           WHERE latest.household_id=current.household_id
             AND latest.asset_id=current.asset_id
         ) ORDER BY current.asset_id`,
      )
      .all(household);
    return Object.freeze(rows.map(mappingFromRow));
  }

  history(householdId: string, assetId: string, asOf: string): InvestmentMarketHistory | null {
    const household = identifier(householdId, "Household id");
    const asset = identifier(assetId, "Asset id");
    const timestamp = new Date(asOf);
    if (!Number.isFinite(timestamp.getTime()) || timestamp.toISOString() !== asOf)
      throw new TypeError("Market history as-of time must be a canonical UTC instant.");
    const current = this.database
      .prepare(
        `SELECT household_id,asset_id,revision,source_id,symbol,currency,enabled,
                created_at,created_by_issuer,created_by_subject
         FROM investment_market_mappings WHERE household_id=? AND asset_id=?
         ORDER BY revision DESC LIMIT 1`,
      )
      .get(household, asset);
    if (current === undefined) return null;
    const mapping = mappingFromRow(current);
    const cutoff = new Date(timestamp.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const rows = this.database
      .prepare(
        `SELECT q.id,q.quote_json,q.observed_at,r.received_at
         FROM investment_market_quote_receipts r
         JOIN investment_quotes q
           ON q.household_id=r.household_id AND q.id=r.quote_id
         JOIN investment_market_mappings source_mapping
           ON source_mapping.household_id=r.household_id
          AND source_mapping.asset_id=r.asset_id
          AND source_mapping.revision=r.mapping_revision
         WHERE r.household_id=? AND r.asset_id=?
           AND r.source_id=? AND source_mapping.source_id=?
           AND source_mapping.symbol=? AND source_mapping.currency=?
           AND q.currency=?
           AND q.observed_at>=? AND q.observed_at<=?
           AND r.received_at>=? AND r.received_at<=?
         ORDER BY q.observed_at DESC,q.id DESC LIMIT 300`,
      )
      .all(
        household,
        asset,
        mapping.sourceId,
        mapping.sourceId,
        mapping.symbol,
        mapping.currency,
        mapping.currency,
        cutoff,
        asOf,
        cutoff,
        asOf,
      );
    const observations = rows
      .flatMap((row) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(row.quote_json));
        } catch {
          return [];
        }
        const unitPrice = isRecord(parsed) ? parsed.unitPrice : undefined;
        const observedAt = isRecord(parsed) ? parsed.observedAt : undefined;
        const receivedAt = row.received_at;
        if (
          !isRecord(parsed) ||
          parsed.assetId !== asset ||
          !isCanonicalUtcInstant(observedAt) ||
          observedAt !== row.observed_at ||
          !isCanonicalUtcInstant(receivedAt) ||
          observedAt > receivedAt ||
          typeof parsed.source !== "string" ||
          parsed.source.trim().length === 0 ||
          parsed.source.length > 256 ||
          typeof parsed.delayed !== "boolean" ||
          !isRecord(unitPrice) ||
          unitPrice.currency !== mapping.currency ||
          typeof unitPrice.minorAtoms !== "string" ||
          !/^(?:0|[1-9]\d{0,29})$/.test(unitPrice.minorAtoms) ||
          typeof unitPrice.scale !== "number" ||
          !Number.isSafeInteger(unitPrice.scale) ||
          unitPrice.scale < 0 ||
          unitPrice.scale > 18
        )
          return [];
        return [
          {
            id: String(row.id),
            quote: {
              assetId: asset,
              unitPrice: {
                currency: mapping.currency,
                minorAtoms: unitPrice.minorAtoms,
                scale: unitPrice.scale,
              },
              observedAt,
              source: parsed.source,
              delayed: parsed.delayed,
            } satisfies InvestmentQuoteDto,
            receivedAt,
          },
        ];
      })
      .reverse();
    return Object.freeze({
      assetId: mapping.assetId,
      sourceId: mapping.sourceId,
      symbol: mapping.symbol,
      currency: mapping.currency,
      mappingRevision: mapping.revision,
      enabled: mapping.enabled,
      asOf,
      observations: Object.freeze(observations),
    });
  }

  collectionStatus(householdId: string, assetId: string): InvestmentMarketCollectionStatus | null {
    const mapping = this.get(householdId, assetId);
    if (mapping === null) return null;
    const row = this.database
      .prepare(
        `SELECT asset_id,mapping_revision,outcome,attempted_at,last_succeeded_at
         FROM investment_market_collection_status
         WHERE household_id=? AND asset_id=? AND mapping_revision=?`,
      )
      .get(mapping.householdId, mapping.assetId, mapping.revision);
    if (!isRecord(row)) return null;
    if (
      typeof row.asset_id !== "string" ||
      typeof row.mapping_revision !== "number" ||
      (row.outcome !== "succeeded" && row.outcome !== "failed") ||
      !isCanonicalUtcInstant(row.attempted_at) ||
      (row.last_succeeded_at !== null && !isCanonicalUtcInstant(row.last_succeeded_at))
    )
      throw new Error("Persisted investment market collection status is malformed.");
    return Object.freeze({
      assetId: row.asset_id,
      mappingRevision: row.mapping_revision,
      outcome: row.outcome,
      attemptedAt: row.attempted_at,
      lastSucceededAt: row.last_succeeded_at,
    });
  }

  recordCollectionOutcome(input: {
    householdId: string;
    assetId: string;
    mappingRevision: number;
    outcome: "succeeded" | "failed";
    attemptedAt: string;
  }): boolean {
    const household = identifier(input.householdId, "Household id");
    const asset = identifier(input.assetId, "Asset id");
    if (!Number.isSafeInteger(input.mappingRevision) || input.mappingRevision < 1)
      throw new TypeError("Market mapping revision must be a positive safe integer.");
    if (input.outcome !== "succeeded" && input.outcome !== "failed")
      throw new TypeError("Market collection outcome is invalid.");
    if (!isCanonicalUtcInstant(input.attemptedAt))
      throw new TypeError("Market collection attempt time must be a canonical UTC instant.");
    const mapping = this.get(household, asset);
    if (!mapping || !mapping.enabled || mapping.revision !== input.mappingRevision) return false;
    const successTimestamp = input.outcome === "succeeded" ? input.attemptedAt : null;
    const result = this.database
      .prepare(
        `INSERT INTO investment_market_collection_status
           (household_id,asset_id,mapping_revision,outcome,attempted_at,last_succeeded_at)
         SELECT ?,?,?,?,?,?
         WHERE EXISTS (
           SELECT 1 FROM investment_market_mappings current
           WHERE current.household_id=? AND current.asset_id=?
             AND current.revision=? AND current.enabled=1
             AND current.revision=(
               SELECT MAX(latest.revision) FROM investment_market_mappings latest
               WHERE latest.household_id=current.household_id
                 AND latest.asset_id=current.asset_id
             )
         )
         ON CONFLICT(household_id,asset_id,mapping_revision) DO UPDATE SET
           outcome=excluded.outcome,
           attempted_at=excluded.attempted_at,
           last_succeeded_at=CASE
             WHEN excluded.outcome='succeeded' THEN excluded.attempted_at
             ELSE investment_market_collection_status.last_succeeded_at
           END
         WHERE excluded.attempted_at > investment_market_collection_status.attempted_at`,
      )
      .run(
        household,
        asset,
        input.mappingRevision,
        input.outcome,
        input.attemptedAt,
        successTimestamp,
        household,
        asset,
        input.mappingRevision,
      );
    return result.changes === 1;
  }

  /** Trusted server-worker catalog; callers must not expose it as a household route. */
  listEnabled(): readonly InvestmentMarketMapping[] {
    const rows = this.database
      .prepare(
        `SELECT current.household_id,current.asset_id,current.revision,
                current.source_id,current.symbol,current.currency,current.enabled,current.created_at,
                current.created_by_issuer,current.created_by_subject
         FROM investment_market_mappings current
         WHERE current.enabled=1 AND current.revision=(
           SELECT MAX(latest.revision) FROM investment_market_mappings latest
           WHERE latest.household_id=current.household_id
             AND latest.asset_id=current.asset_id
         ) ORDER BY current.household_id,current.asset_id`,
      )
      .all();
    return Object.freeze(rows.map(mappingFromRow));
  }
}
