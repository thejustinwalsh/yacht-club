import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  PreparedBudgetReviewStore,
  type PreparedBudgetReviewActor,
} from "./prepared-budget-reviews.ts";
import {
  InvalidHouseholdStrategyError,
  validateHouseholdStrategy,
  type HouseholdStrategy,
} from "../domain/src/household-strategy.ts";

export const HOUSEHOLD_STRATEGY_MIGRATION_SQL = `
CREATE TABLE household_strategy_snapshots (
  household_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (household_id, revision),
  UNIQUE (household_id, request_id),
  FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
);
CREATE TRIGGER household_strategy_snapshots_immutable_update
  BEFORE UPDATE ON household_strategy_snapshots
  BEGIN SELECT RAISE(ABORT, 'household strategy snapshots are immutable'); END;
CREATE TRIGGER household_strategy_snapshots_immutable_delete
  BEFORE DELETE ON household_strategy_snapshots
  BEGIN SELECT RAISE(ABORT, 'household strategy snapshots are immutable'); END;`;

export type HouseholdStrategyActor = Readonly<{
  issuer: string;
  subject: string;
  role: "owner";
  agentId?: string;
  grantId?: string;
}>;
export type SaveHouseholdStrategySnapshotInput = Readonly<{
  householdId: string;
  currency: string;
  allocations: HouseholdStrategy["allocations"];
  categories?: HouseholdStrategy["categories"];
  investmentCoverage?: HouseholdStrategy["investmentCoverage"];
  expectedRevision: number;
  requestId: string;
  actor: HouseholdStrategyActor;
  createdAt?: string;
  preparedBudgetId?: string;
}>;
export type SaveHouseholdStrategySnapshotResult = Readonly<{
  snapshot: HouseholdStrategy;
  replayed: boolean;
}>;

export class HouseholdStrategyRequestConflictError extends Error {
  override name = "HouseholdStrategyRequestConflictError";
}
export class HouseholdStrategyRevisionConflictError extends Error {
  override name = "HouseholdStrategyRevisionConflictError";
}
export class HouseholdStrategyAuthorizationError extends Error {
  override name = "HouseholdStrategyAuthorizationError";
}

export class HouseholdStrategyStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  saveSnapshot(input: SaveHouseholdStrategySnapshotInput): SaveHouseholdStrategySnapshotResult {
    // The authorized service must verify this actor's membership before calling
    // storage. The role field is a trusted boundary assertion, not authentication.
    if (
      !input.actor ||
      input.actor.role !== "owner" ||
      input.actor.issuer.length === 0 ||
      input.actor.subject.length === 0
    )
      throw new HouseholdStrategyAuthorizationError("Owner access is required.");
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
      throw new InvalidHouseholdStrategyError("Invalid expected revision.");
    if (input.requestId.length === 0 || input.requestId.length > 128)
      throw new InvalidHouseholdStrategyError("Request identifier is invalid.");
    const intent: Record<string, unknown> = {
      currency: input.currency,
      allocations: input.allocations,
      categories: input.categories ?? [],
    };
    if (Object.hasOwn(input, "investmentCoverage"))
      intent.investmentCoverage = input.investmentCoverage;
    const request = { intent, actor: input.actor, expectedRevision: input.expectedRevision };
    const hash = createHash("sha256")
      .update(
        JSON.stringify(
          input.preparedBudgetId === undefined
            ? request
            : { ...request, preparedBudgetId: input.preparedBudgetId },
        ),
      )
      .digest("hex");
    const legacyPayload = JSON.stringify({
      currency: input.currency,
      allocations: input.allocations,
      categories: input.categories ?? [],
    });
    const legacyHash = createHash("sha256")
      .update(
        JSON.stringify({
          payload: legacyPayload,
          actor: input.actor,
          expectedRevision: input.expectedRevision,
        }),
      )
      .digest("hex");
    const snapshot: HouseholdStrategy = {
      householdId: input.householdId,
      revision: 1,
      currency: input.currency,
      allocations: input.allocations,
      categories: input.categories ?? [],
      investmentCoverage: input.investmentCoverage ?? null,
    };
    validateHouseholdStrategy(snapshot);
    const nested = this.database.isTransaction;
    this.database.exec(nested ? "SAVEPOINT household_strategy_save" : "BEGIN IMMEDIATE");
    try {
      const existing = this.database
        .prepare(
          "SELECT revision, payload_hash, payload_json FROM household_strategy_snapshots WHERE household_id = ? AND request_id = ?",
        )
        .get(input.householdId, input.requestId) as
        | { revision: number; payload_hash: string; payload_json: string }
        | undefined;
      if (existing) {
        const existingPayload = JSON.parse(existing.payload_json) as Record<string, unknown>;
        const isLegacySnapshot = !Object.hasOwn(existingPayload, "investmentCoverage");
        const acceptsLegacyHash =
          input.investmentCoverage === undefined &&
          isLegacySnapshot &&
          existing.payload_hash === legacyHash;
        if (existing.payload_hash !== hash && !acceptsLegacyHash)
          throw new HouseholdStrategyRequestConflictError(
            "Request id already contains different actor, revision, or household strategy data.",
          );
        this.database.exec(nested ? "RELEASE household_strategy_save" : "COMMIT");
        const original = JSON.parse(existing.payload_json) as Omit<
          HouseholdStrategy,
          "householdId" | "revision"
        >;
        return {
          snapshot: { ...original, householdId: input.householdId, revision: existing.revision },
          replayed: true,
        };
      }
      const current = this.database
        .prepare(
          "SELECT revision FROM household_strategy_snapshots WHERE household_id = ? ORDER BY revision DESC LIMIT 1",
        )
        .get(input.householdId) as { revision: number } | undefined;
      const currentRevision = current?.revision ?? 0;
      if (input.expectedRevision !== currentRevision)
        throw new HouseholdStrategyRevisionConflictError("Household strategy revision is stale.");
      const committed = { ...snapshot, revision: currentRevision + 1 };
      if (input.investmentCoverage === undefined) {
        const currentSnapshot = this.latestSnapshot(input.householdId);
        committed.investmentCoverage = currentSnapshot?.investmentCoverage ?? null;
      }
      validateHouseholdStrategy(committed);
      const payload = JSON.stringify({
        currency: committed.currency,
        allocations: committed.allocations,
        categories: committed.categories,
        investmentCoverage: committed.investmentCoverage,
      });
      const now = input.createdAt ?? new Date().toISOString();
      this.database
        .prepare(
          "INSERT INTO household_strategy_snapshots (household_id, revision, payload_json, payload_hash, actor_issuer, actor_subject, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          input.householdId,
          committed.revision,
          payload,
          hash,
          input.actor.issuer,
          input.actor.subject,
          input.requestId,
          now,
        );
      this.database.exec(nested ? "RELEASE household_strategy_save" : "COMMIT");
      return { snapshot: committed, replayed: false };
    } catch (error) {
      try {
        this.database.exec(
          nested
            ? "ROLLBACK TO household_strategy_save; RELEASE household_strategy_save"
            : "ROLLBACK",
        );
      } catch {
        /* preserve original error */
      }
      throw error;
    }
  }

  consumePreparedBudgetReview(
    input: Readonly<{
      householdId: string;
      preparedBudgetId: string;
      strategyRevision: number;
      requestId: string;
      actor: PreparedBudgetReviewActor;
    }>,
  ): void {
    new PreparedBudgetReviewStore(this.database).consume({
      householdId: input.householdId,
      expectedStageId: input.preparedBudgetId,
      strategyRevision: input.strategyRevision,
      requestId: input.requestId,
    });
  }

  latestSnapshot(householdId: string): HouseholdStrategy | null {
    const row = this.database
      .prepare(
        "SELECT revision, payload_json FROM household_strategy_snapshots WHERE household_id = ? ORDER BY revision DESC LIMIT 1",
      )
      .get(householdId);
    return this.decodeSnapshot(householdId, row);
  }

  /** A completed review retains the recurrence rules it was actually approved with. */
  snapshotAtRevision(householdId: string, revision: number): HouseholdStrategy | null {
    if (!Number.isSafeInteger(revision) || revision < 1)
      throw new InvalidHouseholdStrategyError("Invalid strategy revision.");
    const row = this.database
      .prepare(
        "SELECT revision, payload_json FROM household_strategy_snapshots WHERE household_id = ? AND revision = ?",
      )
      .get(householdId, revision);
    return this.decodeSnapshot(householdId, row);
  }

  private decodeSnapshot(
    householdId: string,
    row: Record<string, unknown> | undefined,
  ): HouseholdStrategy | null {
    if (!row) return null;
    if (typeof row.revision !== "number" || typeof row.payload_json !== "string")
      throw new InvalidHouseholdStrategyError("Stored strategy snapshot is invalid.");
    const payload = JSON.parse(row.payload_json);
    const snapshot: HouseholdStrategy = { ...payload, householdId, revision: row.revision };
    validateHouseholdStrategy(snapshot);
    return snapshot;
  }
}
