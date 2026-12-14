import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/**
 * Versioned links between staged provider accounts and existing ledger accounts.
 * Mapping a provider account never creates or changes a ledger balance or a
 * transaction classification.
 */
export const PROVIDER_ACCOUNT_MAPPINGS_MIGRATION_SQL = `
CREATE TABLE provider_account_mappings (
  household_id TEXT NOT NULL,
  local_connection_id TEXT NOT NULL,
  provider_connection_id TEXT NOT NULL,
  provider_account_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  ledger_account_id TEXT NOT NULL,
  currency TEXT NOT NULL,
  source_snapshot_id TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  mapped_at TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  request_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  supersedes_revision INTEGER,
  PRIMARY KEY (household_id, local_connection_id, provider_connection_id, provider_account_id, revision),
  FOREIGN KEY (household_id, local_connection_id)
    REFERENCES provider_connections(household_id, connection_id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, local_connection_id, source_snapshot_id)
    REFERENCES provider_observation_snapshots(household_id, connection_id, snapshot_id) ON DELETE RESTRICT,
  FOREIGN KEY (ledger_account_id, household_id)
    REFERENCES accounts(id, household_id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, local_connection_id, provider_connection_id, provider_account_id, supersedes_revision)
    REFERENCES provider_account_mappings(household_id, local_connection_id, provider_connection_id, provider_account_id, revision),
  CHECK (supersedes_revision IS NULL OR supersedes_revision < revision),
  UNIQUE (household_id, request_id)
);
CREATE TRIGGER provider_account_mappings_immutable_update
  BEFORE UPDATE ON provider_account_mappings
  BEGIN SELECT RAISE(ABORT, 'provider account mappings are immutable'); END;
CREATE TRIGGER provider_account_mappings_immutable_delete
  BEFORE DELETE ON provider_account_mappings
  BEGIN SELECT RAISE(ABORT, 'provider account mappings are immutable'); END;`;

export type MappingActor = Readonly<{ issuer: string; subject: string }>;
export type ProviderAccountMappingInput = Readonly<{
  householdId: string;
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
  ledgerAccountId: string;
  currency: string;
  sourceSnapshotId: string;
  observedAt: string;
  mappedAt: string;
  actor: MappingActor;
  /** Zero creates the first revision; subsequent writes name the current revision. */
  expectedRevision: number;
  requestId: string;
}>;

export type ProviderAccountMapping = Readonly<{
  householdId: string;
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
  revision: number;
  ledgerAccountId: string;
  currency: string;
  sourceSnapshotId: string;
  observedAt: string;
  mappedAt: string;
  actor: MappingActor;
  requestId: string;
  supersedesRevision?: number;
}>;

export type SaveProviderAccountMappingResult = Readonly<{
  mapping: ProviderAccountMapping;
  replayed: boolean;
}>;

export class ProviderAccountMappingConflictError extends Error {
  override name = "ProviderAccountMappingConflictError";
}

export class ProviderAccountMappingRevisionConflictError extends Error {
  override name = "ProviderAccountMappingRevisionConflictError";
}

export class ProviderAccountMappingSourceConflictError extends Error {
  override name = "ProviderAccountMappingSourceConflictError";
}

function id(value: unknown, label: string, max = 256): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function currency(value: unknown): string {
  const result = id(value, "Currency", 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(result)) throw new TypeError("Currency is invalid.");
  return result;
}

function revision(value: unknown, label: string, allowZero = false): number {
  if (!Number.isSafeInteger(value) || Number(value) < (allowZero ? 0 : 1))
    throw new TypeError(`${label} is invalid.`);
  return Number(value);
}

function instant(value: unknown, label: string): string {
  const text = id(value, label, 32);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(text))
    throw new TypeError(`${label} must be a UTC instant.`);
  const normalized = text.includes(".") ? text : text.replace("Z", ".000Z");
  if (!Number.isFinite(Date.parse(text)) || new Date(text).toISOString() !== normalized)
    throw new TypeError(`${label} must be a valid UTC instant.`);
  return normalized;
}

function payloadHash(input: {
  householdId: string;
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
  ledgerAccountId: string;
  currency: string;
  sourceSnapshotId: string;
  observedAt: string;
  actor: MappingActor;
  expectedRevision: number;
}): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

function mappingFromRow(row: Record<string, unknown>): ProviderAccountMapping {
  return {
    householdId: String(row.household_id),
    localConnectionId: String(row.local_connection_id),
    providerConnectionId: String(row.provider_connection_id),
    providerAccountId: String(row.provider_account_id),
    revision: Number(row.revision),
    ledgerAccountId: String(row.ledger_account_id),
    currency: String(row.currency),
    sourceSnapshotId: String(row.source_snapshot_id),
    observedAt: String(row.observed_at),
    mappedAt: String(row.mapped_at),
    actor: {
      issuer: String(row.actor_issuer),
      subject: String(row.actor_subject),
    },
    requestId: String(row.request_id),
    ...(row.supersedes_revision === null
      ? {}
      : { supersedesRevision: Number(row.supersedes_revision) }),
  };
}

const SELECT_COLUMNS = `household_id,local_connection_id,provider_connection_id,provider_account_id,
  revision,ledger_account_id,currency,source_snapshot_id,observed_at,mapped_at,
  actor_issuer,actor_subject,request_id,supersedes_revision`;

export class ProviderAccountMappingStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  saveMapping(input: ProviderAccountMappingInput): SaveProviderAccountMappingResult {
    const value = {
      householdId: id(input.householdId, "Household id"),
      localConnectionId: id(input.localConnectionId, "Local connection id"),
      providerConnectionId: id(input.providerConnectionId, "Provider connection id"),
      providerAccountId: id(input.providerAccountId, "Provider account id"),
      ledgerAccountId: id(input.ledgerAccountId, "Ledger account id"),
      currency: currency(input.currency),
      sourceSnapshotId: id(input.sourceSnapshotId, "Source snapshot id"),
      observedAt: instant(input.observedAt, "Observed timestamp"),
      mappedAt: instant(input.mappedAt, "Mapped timestamp"),
      actor: {
        issuer: id(input.actor?.issuer, "Actor issuer"),
        subject: id(input.actor?.subject, "Actor subject"),
      },
      expectedRevision: revision(input.expectedRevision, "Expected mapping revision", true),
    };
    const requestId = id(input.requestId, "Request id", 128);
    const { mappedAt: _mappedAt, ...idempotencyValue } = value;
    const hash = payloadHash(idempotencyValue);
    const nested = this.database.isTransaction;
    this.database.exec(nested ? "SAVEPOINT provider_account_mapping_save" : "BEGIN IMMEDIATE");
    try {
      if (requestId !== undefined) {
        const prior = this.database
          .prepare(
            `SELECT ${SELECT_COLUMNS},payload_hash FROM provider_account_mappings WHERE household_id=? AND request_id=?`,
          )
          .get(value.householdId, requestId) as
          | (Record<string, unknown> & { payload_hash: string })
          | undefined;
        if (prior !== undefined) {
          if (prior.payload_hash !== hash)
            throw new ProviderAccountMappingConflictError(
              "Mapping request id already contains a different payload.",
            );
          this.database.exec(nested ? "RELEASE provider_account_mapping_save" : "COMMIT");
          return { mapping: mappingFromRow(prior), replayed: true };
        }
      }

      const connection = this.database
        .prepare("SELECT state FROM provider_connections WHERE household_id=? AND connection_id=?")
        .get(value.householdId, value.localConnectionId) as { state: string } | undefined;
      if (!connection || connection.state !== "connected")
        throw new ProviderAccountMappingSourceConflictError(
          "Provider connection is not connected.",
        );
      const latest = this.database
        .prepare(
          `SELECT snapshot_id FROM provider_observation_snapshots
           WHERE household_id=? AND connection_id=?
           ORDER BY observed_at DESC,snapshot_id DESC LIMIT 1`,
        )
        .get(value.householdId, value.localConnectionId) as { snapshot_id: string } | undefined;
      if (!latest || latest.snapshot_id !== value.sourceSnapshotId)
        throw new ProviderAccountMappingSourceConflictError(
          "Provider observations changed; use the latest staged snapshot.",
        );

      const prior = this.database
        .prepare(
          `SELECT revision FROM provider_account_mappings
         WHERE household_id=? AND local_connection_id=? AND provider_connection_id=? AND provider_account_id=?
         ORDER BY revision DESC LIMIT 1`,
        )
        .get(
          value.householdId,
          value.localConnectionId,
          value.providerConnectionId,
          value.providerAccountId,
        ) as { revision: number } | undefined;
      const currentRevision = prior?.revision ?? 0;
      if (currentRevision !== value.expectedRevision)
        throw new ProviderAccountMappingRevisionConflictError(
          `Expected mapping revision ${value.expectedRevision}, current revision is ${currentRevision}.`,
        );

      const source = this.database
        .prepare(
          `SELECT observed_at,payload_json FROM provider_observation_snapshots
         WHERE household_id=? AND connection_id=? AND snapshot_id=?`,
        )
        .get(value.householdId, value.localConnectionId, value.sourceSnapshotId) as
        | { observed_at: string; payload_json: string }
        | undefined;
      if (source === undefined)
        throw new RangeError("Source snapshot does not belong to this household connection.");
      const sourceObservedAt = instant(source.observed_at, "Source observed timestamp");
      if (value.observedAt !== sourceObservedAt)
        throw new RangeError("Observed timestamp must match the source snapshot.");
      let sourcePayload: unknown;
      try {
        sourcePayload = JSON.parse(source.payload_json);
      } catch {
        throw new RangeError("Source snapshot payload is invalid.");
      }
      const sourceAccounts =
        sourcePayload &&
        typeof sourcePayload === "object" &&
        Array.isArray((sourcePayload as { accounts?: unknown }).accounts)
          ? (sourcePayload as { accounts: unknown[] }).accounts
          : [];
      const providerAccount = sourceAccounts.find(
        (account): account is { connectionId: string; id: string; currency: string } =>
          !!account &&
          typeof account === "object" &&
          (account as { connectionId?: unknown }).connectionId === value.providerConnectionId &&
          (account as { id?: unknown }).id === value.providerAccountId,
      );
      if (providerAccount === undefined)
        throw new RangeError("Source snapshot does not contain this provider account.");
      const providerCurrency = currency(providerAccount.currency);
      if (providerCurrency !== value.currency)
        throw new RangeError("Provider and requested currencies must match.");

      const account = this.database
        .prepare("SELECT currency FROM accounts WHERE id=? AND household_id=?")
        .get(value.ledgerAccountId, value.householdId) as { currency: string } | undefined;
      if (account === undefined)
        throw new RangeError("Ledger account does not belong to this household.");
      if (String(account.currency).toUpperCase() !== value.currency)
        throw new RangeError("Provider and ledger account currencies must match.");

      const nextRevision = currentRevision + 1;
      this.database
        .prepare(
          `INSERT INTO provider_account_mappings
          (${SELECT_COLUMNS},payload_hash)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          value.householdId,
          value.localConnectionId,
          value.providerConnectionId,
          value.providerAccountId,
          nextRevision,
          value.ledgerAccountId,
          value.currency,
          value.sourceSnapshotId,
          sourceObservedAt,
          value.mappedAt,
          value.actor.issuer,
          value.actor.subject,
          requestId ?? null,
          value.expectedRevision === 0 ? null : value.expectedRevision,
          hash,
        );
      const row = this.database
        .prepare(
          `SELECT ${SELECT_COLUMNS} FROM provider_account_mappings
         WHERE household_id=? AND local_connection_id=? AND provider_connection_id=? AND provider_account_id=? AND revision=?`,
        )
        .get(
          value.householdId,
          value.localConnectionId,
          value.providerConnectionId,
          value.providerAccountId,
          nextRevision,
        ) as Record<string, unknown>;
      this.database.exec(nested ? "RELEASE provider_account_mapping_save" : "COMMIT");
      return { mapping: mappingFromRow(row), replayed: false };
    } catch (error) {
      this.database.exec(nested ? "ROLLBACK TO provider_account_mapping_save" : "ROLLBACK");
      if (nested) this.database.exec("RELEASE provider_account_mapping_save");
      throw error;
    }
  }

  getCurrent(
    householdId: string,
    localConnectionId: string,
    providerConnectionId: string,
    providerAccountId: string,
  ): ProviderAccountMapping | null {
    const row = this.database
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM provider_account_mappings
       WHERE household_id=? AND local_connection_id=? AND provider_connection_id=? AND provider_account_id=?
       ORDER BY revision DESC LIMIT 1`,
      )
      .get(
        id(householdId, "Household id"),
        id(localConnectionId, "Local connection id"),
        id(providerConnectionId, "Provider connection id"),
        id(providerAccountId, "Provider account id"),
      ) as Record<string, unknown> | undefined;
    return row === undefined ? null : mappingFromRow(row);
  }

  getRequest(householdId: string, requestId: string): ProviderAccountMapping | null {
    const row = this.database
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM provider_account_mappings
         WHERE household_id=? AND request_id=?`,
      )
      .get(id(householdId, "Household id"), id(requestId, "Request id", 128)) as
      | Record<string, unknown>
      | undefined;
    return row === undefined ? null : mappingFromRow(row);
  }

  listRevisions(
    householdId: string,
    localConnectionId: string,
    providerConnectionId: string,
    providerAccountId: string,
  ): readonly ProviderAccountMapping[] {
    return (
      this.database
        .prepare(
          `SELECT ${SELECT_COLUMNS} FROM provider_account_mappings
       WHERE household_id=? AND local_connection_id=? AND provider_connection_id=? AND provider_account_id=?
       ORDER BY revision`,
        )
        .all(
          id(householdId, "Household id"),
          id(localConnectionId, "Local connection id"),
          id(providerConnectionId, "Provider connection id"),
          id(providerAccountId, "Provider account id"),
        ) as Record<string, unknown>[]
    ).map(mappingFromRow);
  }
}
