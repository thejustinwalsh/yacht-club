import type { AuditActor } from "./index.ts";
import {
  parseSaveMortgageAssetScenarioRequest,
  type MortgageAssetScenarioInput,
  type SaveMortgageAssetScenarioRequest,
} from "../domain/src/mortgage-asset-scenario-input.ts";

export const MORTGAGE_ASSET_SCENARIOS_MIGRATION_SQL = `
CREATE TABLE mortgage_asset_scenario_revisions (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  scenario_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  scenario_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  PRIMARY KEY (household_id, scenario_id, revision)
);
CREATE INDEX mortgage_asset_scenario_current
  ON mortgage_asset_scenario_revisions(household_id, scenario_id, revision DESC);
CREATE TABLE mortgage_asset_scenario_requests (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  scenario_id TEXT NOT NULL,
  result_revision INTEGER NOT NULL CHECK (result_revision >= 1),
  created_at TEXT NOT NULL,
  PRIMARY KEY (household_id, request_id),
  FOREIGN KEY (household_id, scenario_id, result_revision)
    REFERENCES mortgage_asset_scenario_revisions(household_id, scenario_id, revision) ON DELETE RESTRICT
);
`;

export type StoredMortgageAssetScenario = Readonly<{
  householdId: string;
  scenario: MortgageAssetScenarioInput;
  revision: number;
  createdAt: string;
  actor: AuditActor;
}>;

export type SaveMortgageAssetScenarioInput = SaveMortgageAssetScenarioRequest &
  Readonly<{ actor: AuditActor }>;
export type SaveMortgageAssetScenarioResult = Readonly<{
  record: StoredMortgageAssetScenario;
  replayed: boolean;
}>;

export class MortgageAssetScenarioRequestConflictError extends Error {
  override name = "MortgageAssetScenarioRequestConflictError";
}
export class MortgageAssetScenarioRevisionConflictError extends Error {
  readonly expected: number;
  readonly actual: number | null;
  constructor(expected: number, actual: number | null) {
    super(
      `Mortgage asset scenario revision conflict: expected ${expected}, found ${actual ?? "none"}.`,
    );
    this.name = "MortgageAssetScenarioRevisionConflictError";
    this.expected = expected;
    this.actual = actual;
  }
}

type Row = Record<string, unknown>;
export type MortgageAssetScenarioStoreDatabase = Readonly<{
  prepare(sql: string): {
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    run(...params: unknown[]): unknown;
  };
}>;

export class MortgageAssetScenarioStore {
  private readonly database: MortgageAssetScenarioStoreDatabase;
  private readonly hooks: Readonly<{
    transaction<T>(work: () => T): T;
    timestamp(): string;
    audit(
      householdId: string,
      action: string,
      entityType: string,
      entityId: string,
      createdAt: string,
      actor: AuditActor,
    ): void;
  }>;
  constructor(
    database: MortgageAssetScenarioStoreDatabase,
    hooks: Readonly<{
      transaction<T>(work: () => T): T;
      timestamp(): string;
      audit(
        householdId: string,
        action: string,
        entityType: string,
        entityId: string,
        createdAt: string,
        actor: AuditActor,
      ): void;
    }>,
  ) {
    this.database = database;
    this.hooks = hooks;
  }

  listMortgageAssetScenarios(householdId: string): readonly StoredMortgageAssetScenario[] {
    const rows = this.database
      .prepare(`
      SELECT entry.household_id, entry.scenario_id, entry.scenario_json, entry.revision,
             entry.created_at, entry.created_by_issuer, entry.created_by_subject
      FROM mortgage_asset_scenario_revisions AS entry
      INNER JOIN (
        SELECT scenario_id, MAX(revision) AS revision
        FROM mortgage_asset_scenario_revisions WHERE household_id = ? GROUP BY scenario_id
      ) AS current ON current.scenario_id = entry.scenario_id AND current.revision = entry.revision
      WHERE entry.household_id = ? ORDER BY entry.scenario_id
    `)
      .all(householdId, householdId) as Row[];
    return rows.map((row) => this.fromRow(row));
  }

  listMortgageAssetScenarioRevisions(
    householdId: string,
    scenarioId: string,
  ): readonly StoredMortgageAssetScenario[] {
    const rows = this.database
      .prepare(`
      SELECT household_id, scenario_id, scenario_json, revision, created_at, created_by_issuer, created_by_subject
      FROM mortgage_asset_scenario_revisions WHERE household_id = ? AND scenario_id = ? ORDER BY revision
    `)
      .all(householdId, scenarioId) as Row[];
    return rows.map((row) => this.fromRow(row));
  }

  saveMortgageAssetScenario(
    input: SaveMortgageAssetScenarioInput,
  ): SaveMortgageAssetScenarioResult {
    const { actor, ...publicInput } = input;
    const request = parseSaveMortgageAssetScenarioRequest(publicInput);
    const payload = JSON.stringify(request);
    return this.hooks.transaction(() => {
      const prior = this.database
        .prepare(`
        SELECT payload_json, actor_issuer, actor_subject, scenario_id, result_revision
        FROM mortgage_asset_scenario_requests WHERE household_id = ? AND request_id = ?
      `)
        .get(request.householdId, request.requestId) as Row | undefined;
      if (prior !== undefined) {
        if (
          JSON.stringify(
            parseSaveMortgageAssetScenarioRequest(JSON.parse(text(prior, "payload_json"))),
          ) !== payload ||
          prior.actor_issuer !== actor.issuer ||
          prior.actor_subject !== actor.subject
        ) {
          throw new MortgageAssetScenarioRequestConflictError();
        }
        const row = this.database
          .prepare(`
          SELECT household_id, scenario_id, scenario_json, revision, created_at, created_by_issuer, created_by_subject
          FROM mortgage_asset_scenario_revisions WHERE household_id = ? AND scenario_id = ? AND revision = ?
        `)
          .get(request.householdId, text(prior, "scenario_id"), integer(prior.result_revision)) as
          | Row
          | undefined;
        if (!row) throw new Error("Mortgage asset scenario receipt references a missing revision.");
        return { record: this.fromRow(row), replayed: true };
      }
      this.assertReferences(request.householdId, request.scenario);
      const priorRevision = this.database
        .prepare(
          "SELECT MAX(revision) AS revision FROM mortgage_asset_scenario_revisions WHERE household_id = ? AND scenario_id = ?",
        )
        .get(request.householdId, request.scenario.id) as Row | undefined;
      const actual =
        priorRevision?.revision === null || priorRevision === undefined
          ? null
          : integer(priorRevision.revision);
      if ((actual ?? 0) !== request.expectedRevision)
        throw new MortgageAssetScenarioRevisionConflictError(request.expectedRevision, actual);
      const revision = request.expectedRevision + 1;
      const createdAt = this.hooks.timestamp();
      const record: StoredMortgageAssetScenario = {
        householdId: request.householdId,
        scenario: request.scenario,
        revision,
        createdAt,
        actor,
      };
      this.database
        .prepare(`
        INSERT INTO mortgage_asset_scenario_revisions
          (household_id, scenario_id, revision, scenario_json, created_at, created_by_issuer, created_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
        .run(
          request.householdId,
          request.scenario.id,
          revision,
          JSON.stringify(request.scenario),
          createdAt,
          actor.issuer,
          actor.subject,
        );
      this.database
        .prepare(`
        INSERT INTO mortgage_asset_scenario_requests
          (household_id, request_id, payload_json, actor_issuer, actor_subject, scenario_id, result_revision, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
        .run(
          request.householdId,
          request.requestId,
          payload,
          actor.issuer,
          actor.subject,
          request.scenario.id,
          revision,
          createdAt,
        );
      this.hooks.audit(
        request.householdId,
        "mortgage-asset-scenario.saved",
        "mortgage_asset_scenario",
        request.scenario.id,
        createdAt,
        actor,
      );
      return { record, replayed: false };
    });
  }

  private assertReferences(householdId: string, scenario: MortgageAssetScenarioInput): void {
    if (!this.database.prepare("SELECT 1 FROM households WHERE id = ?").get(householdId))
      throw new RangeError(`Unknown household: ${householdId}.`);
    const statement = this.database
      .prepare(
        "SELECT revision FROM mortgage_statement_revisions WHERE household_id = ? AND mortgage_id = ? AND revision = ?",
      )
      .get(householdId, scenario.mortgageId, scenario.statementRevision) as Row | undefined;
    if (!statement)
      throw new RangeError(
        "Scenario mortgage statement revision does not belong to this household.",
      );
    const terms = this.database
      .prepare(
        "SELECT statement_revision FROM mortgage_terms_revisions WHERE household_id = ? AND mortgage_id = ? AND revision = ?",
      )
      .get(householdId, scenario.mortgageId, scenario.termsRevision) as Row | undefined;
    if (!terms || integer(terms.statement_revision) !== scenario.statementRevision)
      throw new RangeError(
        "Scenario mortgage terms revision is missing or not pinned to the statement revision.",
      );
    for (const selected of scenario.selectedLots) {
      const lot = this.database
        .prepare("SELECT asset_id FROM investment_lots WHERE household_id = ? AND id = ?")
        .get(householdId, selected.lotId) as Row | undefined;
      if (!lot) throw new RangeError("Scenario investment lot does not belong to this household.");
      if (selected.quoteId !== null) {
        const quote = this.database
          .prepare("SELECT asset_id FROM investment_quotes WHERE household_id = ? AND id = ?")
          .get(householdId, selected.quoteId) as Row | undefined;
        if (!quote || quote.asset_id !== lot.asset_id)
          throw new RangeError("Scenario quote does not belong to the selected lot's asset.");
      }
      if (
        selected.taxAssumptionId !== null &&
        !this.database
          .prepare(
            "SELECT 1 FROM tax_assumption_revisions WHERE household_id = ? AND assumption_id = ? AND revision = ?",
          )
          .get(householdId, selected.taxAssumptionId, selected.taxAssumptionRevision)
      )
        throw new RangeError("Scenario tax assumption revision does not belong to this household.");
      if (
        selected.metadataRevision !== null &&
        !this.database
          .prepare(
            "SELECT 1 FROM tax_lot_metadata_revisions WHERE household_id = ? AND lot_id = ? AND revision = ?",
          )
          .get(householdId, selected.lotId, selected.metadataRevision)
      )
        throw new RangeError(
          "Scenario tax-lot metadata revision does not belong to this household.",
        );
    }
  }

  private fromRow(row: Row): StoredMortgageAssetScenario {
    const householdId = text(row, "household_id");
    const scenarioId = text(row, "scenario_id");
    const scenario = parseSaveMortgageAssetScenarioRequest({
      householdId,
      requestId: "persisted-request",
      expectedRevision: 0,
      scenario: JSON.parse(text(row, "scenario_json")),
    }).scenario;
    if (scenario.id !== scenarioId)
      throw new Error("Persisted mortgage asset scenario id does not match its row.");
    return {
      householdId,
      scenario,
      revision: integer(row.revision),
      createdAt: text(row, "created_at"),
      actor: { issuer: text(row, "created_by_issuer"), subject: text(row, "created_by_subject") },
    };
  }
}

function text(row: Row, key: string): string {
  if (typeof row[key] !== "string") throw new Error(`Invalid stored ${key}.`);
  return row[key] as string;
}
function integer(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value))
    throw new Error("Invalid stored revision.");
  return value;
}
