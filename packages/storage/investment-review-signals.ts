import type { DatabaseSync } from "node:sqlite";

/** Register this SQL in the application migration; importing this module is inert. */
export const INVESTMENT_REVIEW_SIGNALS_MIGRATION_SQL = `
CREATE TABLE investment_rule_review_signals (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  rule_id TEXT NOT NULL,
  episode INTEGER NOT NULL CHECK (episode >= 0),
  rule_revision INTEGER NOT NULL CHECK (rule_revision > 0),
  lot_id TEXT NOT NULL,
  quote_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('met','not-met','stale','unavailable')),
  acknowledged INTEGER NOT NULL CHECK (acknowledged IN (0,1)),
  met_latched INTEGER NOT NULL CHECK (met_latched IN (0,1)),
  evaluated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, rule_id)
);
CREATE INDEX investment_rule_review_signals_pending
  ON investment_rule_review_signals(household_id, status, acknowledged, rule_id);
`;

export type InvestmentReviewSignalStatus = "met" | "not-met" | "stale" | "unavailable";
export type InvestmentReviewSignalInput = Readonly<{
  householdId: string;
  ruleId: string;
  ruleRevision: number;
  lotId: string;
  quoteId: string | null;
  status: InvestmentReviewSignalStatus;
  evaluatedAt: string;
  acknowledged: boolean;
}>;
export type InvestmentReviewSignal = Readonly<{
  householdId: string;
  ruleId: string;
  episode: number;
  metLatched: boolean;
  ruleRevision: number;
  lotId: string;
  quoteId: string | null;
  status: InvestmentReviewSignalStatus;
  acknowledged: boolean;
  evaluatedAt: string;
}>;

type Row = {
  household_id: string;
  rule_id: string;
  episode: number;
  rule_revision: number;
  lot_id: string;
  quote_id: string | null;
  status: string;
  acknowledged: number;
  met_latched: number;
  evaluated_at: string;
};

function identifier(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > 128 ||
    [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function instant(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    throw new TypeError("Evaluation time must be an RFC 3339 instant.");
  return value;
}

function instantNanoseconds(value: string): bigint {
  const fraction = /\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/.exec(value)?.[1] ?? "";
  const subMillisecond = BigInt((fraction.slice(3) + "000000").slice(0, 6));
  return BigInt(Date.parse(value)) * 1_000_000n + subMillisecond;
}

function fromRow(row: Row): InvestmentReviewSignal {
  if (
    !Number.isSafeInteger(row.episode) ||
    row.episode < 0 ||
    !Number.isSafeInteger(row.rule_revision) ||
    row.rule_revision < 1 ||
    !["met", "not-met", "stale", "unavailable"].includes(row.status) ||
    (row.acknowledged !== 0 && row.acknowledged !== 1) ||
    (row.met_latched !== 0 && row.met_latched !== 1)
  )
    throw new Error("Persisted investment review signal is malformed.");
  return Object.freeze({
    householdId: row.household_id,
    ruleId: row.rule_id,
    episode: row.episode,
    ruleRevision: row.rule_revision,
    lotId: row.lot_id,
    quoteId: row.quote_id,
    status: row.status as InvestmentReviewSignalStatus,
    acknowledged: row.acknowledged === 1,
    metLatched: row.met_latched === 1,
    evaluatedAt: row.evaluated_at,
  });
}

/** Durable current-state latch for one review episode per household rule. */
export class InvestmentReviewSignalStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  reconcile(input: InvestmentReviewSignalInput): InvestmentReviewSignal {
    const householdId = identifier(input.householdId, "Household id");
    const ruleId = identifier(input.ruleId, "Rule id");
    const lotId = identifier(input.lotId, "Lot id");
    const quoteId = input.quoteId === null ? null : identifier(input.quoteId, "Quote id");
    if (!Number.isSafeInteger(input.ruleRevision) || input.ruleRevision < 1)
      throw new TypeError("Rule revision must be a positive safe integer.");
    if (!["met", "not-met", "stale", "unavailable"].includes(input.status))
      throw new TypeError("Investment review status is invalid.");
    if (typeof input.acknowledged !== "boolean")
      throw new TypeError("Acknowledged must be boolean.");
    const evaluatedAt = instant(input.evaluatedAt);

    this.database.exec("SAVEPOINT investment_review_signal_reconcile");
    try {
      const prior = this.database
        .prepare("SELECT * FROM investment_rule_review_signals WHERE household_id=? AND rule_id=?")
        .get(householdId, ruleId) as Row | undefined;
      if (prior && instantNanoseconds(prior.evaluated_at) > instantNanoseconds(evaluatedAt)) {
        this.database.exec("RELEASE SAVEPOINT investment_review_signal_reconcile");
        return fromRow(prior);
      }

      const revisionChanged = prior !== undefined && prior.rule_revision !== input.ruleRevision;
      const metLatchedBefore = !revisionChanged && (prior?.met_latched ?? false);
      const entersMetEpisode = input.status === "met" && !metLatchedBefore;
      const episode = entersMetEpisode ? (prior?.episode ?? 0) + 1 : (prior?.episode ?? 0);
      const metLatched =
        input.status === "not-met" ? false : input.status === "met" ? true : metLatchedBefore;
      const acknowledged =
        input.status === "not-met" || revisionChanged
          ? input.status === "met" && input.acknowledged
          : input.status === "met"
            ? input.acknowledged || (metLatchedBefore && (prior?.acknowledged ?? false))
            : (prior?.acknowledged ?? false);
      this.database
        .prepare(`
        INSERT INTO investment_rule_review_signals
          (household_id,rule_id,episode,rule_revision,lot_id,quote_id,status,acknowledged,met_latched,evaluated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(household_id,rule_id) DO UPDATE SET
          episode=excluded.episode, rule_revision=excluded.rule_revision,
          lot_id=excluded.lot_id, quote_id=excluded.quote_id, status=excluded.status,
          acknowledged=excluded.acknowledged, met_latched=excluded.met_latched,
          evaluated_at=excluded.evaluated_at
      `)
        .run(
          householdId,
          ruleId,
          episode,
          input.ruleRevision,
          lotId,
          quoteId,
          input.status,
          acknowledged ? 1 : 0,
          metLatched ? 1 : 0,
          evaluatedAt,
        );
      const row = this.database
        .prepare("SELECT * FROM investment_rule_review_signals WHERE household_id=? AND rule_id=?")
        .get(householdId, ruleId) as Row;
      this.database.exec("RELEASE SAVEPOINT investment_review_signal_reconcile");
      return fromRow(row);
    } catch (error) {
      try {
        this.database.exec("ROLLBACK TO SAVEPOINT investment_review_signal_reconcile");
      } finally {
        this.database.exec("RELEASE SAVEPOINT investment_review_signal_reconcile");
      }
      throw error;
    }
  }

  get(householdId: string, ruleId: string): InvestmentReviewSignal | null {
    const row = this.database
      .prepare("SELECT * FROM investment_rule_review_signals WHERE household_id=? AND rule_id=?")
      .get(identifier(householdId, "Household id"), identifier(ruleId, "Rule id")) as
      | Row
      | undefined;
    return row ? fromRow(row) : null;
  }

  listPending(householdId: string): readonly InvestmentReviewSignal[] {
    const rows = this.database
      .prepare(`
      SELECT * FROM investment_rule_review_signals
      WHERE household_id=? AND status='met' AND acknowledged=0
      ORDER BY rule_id
    `)
      .all(identifier(householdId, "Household id")) as Row[];
    return Object.freeze(rows.map(fromRow));
  }
}
