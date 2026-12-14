import { createHash } from "node:crypto";
import type {
  GeneratedSaleComparisonActor,
  GeneratedSaleComparisonDto,
  GeneratedSaleComparisonEvidence,
  GeneratedSaleComparisonInput,
  GeneratedSaleComparisonResult,
} from "../domain/src/generated-sale-comparison.ts";
import {
  canonicalGeneratedComparisonInput,
  validateGeneratedSaleComparisonInput,
} from "../domain/src/generated-sale-comparison.ts";

function generatedComparisonPayloadHash(input: GeneratedSaleComparisonInput): string {
  return createHash("sha256").update(canonicalGeneratedComparisonInput(input)).digest("hex");
}

function generatedComparisonId(input: GeneratedSaleComparisonInput): string {
  return `sale-comparison-${generatedComparisonPayloadHash(input).slice(0, 32)}`;
}

export const GENERATED_SALE_COMPARISON_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS investment_generated_comparisons (
  household_id TEXT NOT NULL,
  id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  calculation_version TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  input_json TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  result_json TEXT NOT NULL,
  PRIMARY KEY (household_id, id),
  UNIQUE (household_id, request_id)
);
CREATE INDEX IF NOT EXISTS investment_generated_comparisons_by_household
  ON investment_generated_comparisons(household_id, recorded_at DESC, id);
CREATE TRIGGER IF NOT EXISTS investment_generated_comparisons_immutable_update
  BEFORE UPDATE ON investment_generated_comparisons BEGIN SELECT RAISE(ABORT, 'generated comparisons are immutable'); END;
CREATE TRIGGER IF NOT EXISTS investment_generated_comparisons_immutable_delete
  BEFORE DELETE ON investment_generated_comparisons BEGIN SELECT RAISE(ABORT, 'generated comparisons are immutable'); END;
`;

export class GeneratedComparisonRequestConflictError extends Error {
  constructor() {
    super("Generated comparison request id was already used with a different payload or actor.");
  }
  override name = "GeneratedComparisonRequestConflictError";
}
export class GeneratedComparisonEvidenceConflictError extends Error {
  constructor(message = "Generated comparison evidence is no longer current.") {
    super(message);
  }
  override name = "GeneratedComparisonEvidenceConflictError";
}

export type GeneratedComparisonStoreDatabase = Readonly<{
  exec(sql: string): void;
  prepare(sql: string): {
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    run(...params: unknown[]): unknown;
  };
}>;

export class GeneratedSaleComparisonStore {
  private readonly database: GeneratedComparisonStoreDatabase;
  private readonly hooks: Readonly<{
    transaction<T>(work: () => T): T;
    assertCurrentEvidence(
      input: GeneratedSaleComparisonInput,
      evidence: GeneratedSaleComparisonEvidence,
    ): void;
    audit(comparison: GeneratedSaleComparisonDto, actor: GeneratedSaleComparisonActor): void;
  }>;

  constructor(
    database: GeneratedComparisonStoreDatabase,
    hooks: Readonly<{
      transaction<T>(work: () => T): T;
      assertCurrentEvidence(
        input: GeneratedSaleComparisonInput,
        evidence: GeneratedSaleComparisonEvidence,
      ): void;
      audit(comparison: GeneratedSaleComparisonDto, actor: GeneratedSaleComparisonActor): void;
    }>,
  ) {
    this.database = database;
    this.hooks = hooks;
  }

  record(
    input: Readonly<{
      input: GeneratedSaleComparisonInput;
      actor: GeneratedSaleComparisonActor;
      evidence: GeneratedSaleComparisonEvidence;
      result: GeneratedSaleComparisonResult;
      recordedAt: string;
      calculationVersion: string;
    }>,
  ): Readonly<{ comparison: GeneratedSaleComparisonDto; replayed: boolean }> {
    return this.hooks.transaction(() => {
      validateGeneratedSaleComparisonInput(input.input);
      const hash = generatedComparisonPayloadHash(input.input);
      const prior = this.database
        .prepare(
          `SELECT * FROM investment_generated_comparisons WHERE household_id = ? AND request_id = ?`,
        )
        .get(input.input.householdId, input.input.requestId) as Record<string, unknown> | undefined;
      if (prior) {
        if (
          prior.payload_hash !== hash ||
          prior.actor_issuer !== input.actor.issuer ||
          prior.actor_subject !== input.actor.subject
        )
          throw new GeneratedComparisonRequestConflictError();
        return { comparison: row(prior), replayed: true };
      }
      this.hooks.assertCurrentEvidence(input.input, input.evidence);
      const comparison: GeneratedSaleComparisonDto = {
        id: generatedComparisonId(input.input),
        householdId: input.input.householdId,
        requestId: input.input.requestId,
        calculationVersion: input.calculationVersion,
        recordedAt: input.recordedAt,
        input: input.input,
        evidence: input.evidence,
        result: input.result,
      };
      this.database
        .prepare(
          `INSERT INTO investment_generated_comparisons (household_id,id,request_id,payload_hash,actor_issuer,actor_subject,calculation_version,recorded_at,input_json,evidence_json,result_json) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          comparison.householdId,
          comparison.id,
          comparison.requestId,
          hash,
          input.actor.issuer,
          input.actor.subject,
          comparison.calculationVersion,
          comparison.recordedAt,
          JSON.stringify(comparison.input),
          JSON.stringify(comparison.evidence),
          JSON.stringify(comparison.result),
        );
      this.hooks.audit(comparison, input.actor);
      return { comparison, replayed: false };
    });
  }

  replay(
    input: GeneratedSaleComparisonInput,
    actor: GeneratedSaleComparisonActor,
  ): GeneratedSaleComparisonDto | null {
    validateGeneratedSaleComparisonInput(input);
    const prior = this.database
      .prepare(
        `SELECT * FROM investment_generated_comparisons WHERE household_id = ? AND request_id = ?`,
      )
      .get(input.householdId, input.requestId) as Record<string, unknown> | undefined;
    if (!prior) return null;
    if (
      prior.payload_hash !== generatedComparisonPayloadHash(input) ||
      prior.actor_issuer !== actor.issuer ||
      prior.actor_subject !== actor.subject
    )
      throw new GeneratedComparisonRequestConflictError();
    return row(prior);
  }

  list(householdId: string): readonly GeneratedSaleComparisonDto[] {
    const rows = this.database
      .prepare(
        `SELECT * FROM investment_generated_comparisons WHERE household_id = ? ORDER BY recorded_at DESC, id`,
      )
      .all(householdId);
    return rows.map((entry) => row(entry as Record<string, unknown>));
  }
}

function row(value: Record<string, unknown>): GeneratedSaleComparisonDto {
  return {
    id: String(value.id),
    householdId: String(value.household_id),
    requestId: String(value.request_id),
    calculationVersion: String(value.calculation_version),
    recordedAt: String(value.recorded_at),
    input: JSON.parse(String(value.input_json)) as GeneratedSaleComparisonInput,
    evidence: JSON.parse(String(value.evidence_json)) as GeneratedSaleComparisonEvidence,
    result: JSON.parse(String(value.result_json)) as GeneratedSaleComparisonResult,
  };
}
