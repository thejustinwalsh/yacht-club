import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import type { SimpleFinAccounts } from "../server/simplefin.ts";

/** Immutable staging; nothing here classifies a transaction or writes the ledger. */
export const PROVIDER_OBSERVATIONS_MIGRATION_SQL = `
CREATE TABLE provider_observation_snapshots (
 household_id TEXT NOT NULL, connection_id TEXT NOT NULL, snapshot_id TEXT NOT NULL,
 observed_at TEXT NOT NULL, snapshot_hash TEXT NOT NULL, payload_json TEXT NOT NULL,
 PRIMARY KEY(household_id, connection_id, snapshot_id),
 FOREIGN KEY(household_id, connection_id) REFERENCES provider_connections(household_id, connection_id) ON DELETE RESTRICT
);
CREATE TABLE provider_account_observations (
 household_id TEXT NOT NULL, connection_id TEXT NOT NULL, provider_connection_id TEXT NOT NULL,
 provider_account_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0),
 snapshot_id TEXT NOT NULL, payload_json TEXT NOT NULL,
 PRIMARY KEY(household_id, connection_id, provider_connection_id, provider_account_id, revision),
 FOREIGN KEY(household_id, connection_id, snapshot_id) REFERENCES provider_observation_snapshots(household_id, connection_id, snapshot_id) ON DELETE RESTRICT
);
CREATE TABLE provider_transaction_observations (
 household_id TEXT NOT NULL, connection_id TEXT NOT NULL, provider_connection_id TEXT NOT NULL,
 provider_account_id TEXT NOT NULL, provider_transaction_id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision > 0), snapshot_id TEXT NOT NULL, payload_json TEXT NOT NULL,
 PRIMARY KEY(household_id, connection_id, provider_connection_id, provider_account_id, provider_transaction_id, revision),
 FOREIGN KEY(household_id, connection_id, snapshot_id) REFERENCES provider_observation_snapshots(household_id, connection_id, snapshot_id) ON DELETE RESTRICT
);`;

export class ProviderObservationConflictError extends Error {
  override name = "ProviderObservationConflictError";
}
function text(value: unknown, label: string, max = 256, empty = false): string {
  if (
    typeof value !== "string" ||
    (!empty && !value) ||
    value.length > max ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError(`Invalid observation ${label}.`);
  return value;
}
function epoch(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 8_640_000_000_000
  )
    throw new TypeError("Invalid observation source timestamp.");
  return value;
}
function amount(value: unknown): string {
  const result = text(value, "amount");
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(result))
    throw new TypeError("Invalid observation decimal amount.");
  return result;
}
function timestamp(value: string): string {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value))
    throw new TypeError("Invalid observation timestamp.");
  const normalized = value.includes(".") ? value : value.replace("Z", ".000Z");
  if (
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== normalized
  )
    throw new TypeError("Invalid observation timestamp.");
  return normalized;
}
/** Stable JSON comparison independent of input key order; reject non-JSON metadata. */
function canonical(value: unknown, depth = 0): string {
  if (depth > 12) throw new TypeError("Observation metadata is too deep.");
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value))
    return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map((item) => canonical(item, depth + 1)).join(",")}]`;
  if (
    value &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  )
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(
        ([key, item]) => `${JSON.stringify(key)}:${canonical(item, depth + 1)}`,
      )
      .join(",")}}`;
  throw new TypeError("Invalid observation metadata.");
}
function ordered<T>(
  items: readonly T[],
  key: (item: T) => string,
  unique = true,
): T[] {
  const result = [...items].sort((a, b) =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0,
  );
  if (unique && new Set(result.map(key)).size !== result.length)
    throw new TypeError("Duplicate observation source identity.");
  return result;
}
function normalize(input: SimpleFinAccounts) {
  const connections = ordered(
    input.connections.map((c) => ({
      connectionId: text(c.connectionId, "provider connection"),
      name: text(c.name, "connection name", 4096, true),
      organizationId:
        c.organizationId === undefined
          ? undefined
          : text(c.organizationId, "organization"),
      organizationUrl:
        c.organizationUrl === undefined
          ? undefined
          : text(c.organizationUrl, "organization URL", 4096),
    })),
    (c) => c.connectionId,
  );
  const errors = ordered(
    input.errors.map((e) => ({
      code: text(e.code, "error code"),
      message: text(e.message, "error message", 16384, true),
      connectionId:
        e.connectionId === undefined
          ? undefined
          : text(e.connectionId, "error connection"),
      accountId:
        e.accountId === undefined
          ? undefined
          : text(e.accountId, "error account"),
    })),
    canonical,
    false,
  );
  const accounts = ordered(
    input.accounts.map((a) => ({
      id: text(a.id, "account"),
      connectionId: text(a.connectionId, "provider connection"),
      name: text(a.name, "account name", 4096, true),
      currency: text(a.currency, "currency", 128),
      balance: amount(a.balance),
      availableBalance:
        a.availableBalance === undefined
          ? undefined
          : amount(a.availableBalance),
      balanceDate: epoch(a.balanceDate),
      metadata: JSON.parse(canonical(a.metadata)) as Record<string, unknown>,
      transactions: ordered(
        a.transactions.map((t) => {
          if (typeof t.pending !== "boolean")
            throw new TypeError("Invalid observation pending status.");
          return {
            id: text(t.id, "transaction"),
            amount: amount(t.amount),
            posted: epoch(t.posted),
            pending: t.pending,
            description: text(t.description, "description", 16384, true),
          };
        }),
        (t) => t.id,
      ),
    })),
    (a) => JSON.stringify([a.connectionId, a.id]),
  );
  return { connections, errors, accounts };
}

export type ProviderSnapshotInput = Readonly<{
  householdId: string;
  localConnectionId: string;
  /** One response observation (normally the reserved outbound attempt ID). */
  snapshotId: string;
  observedAt: string;
  accounts: SimpleFinAccounts;
}>;
export type ProviderSnapshotReceipt = Readonly<{
  created: boolean;
  snapshotHash: string;
  observedAt: string;
  accountRevisions: number;
  transactionRevisions: number;
}>;

export class ProviderObservationsStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  saveSnapshot(input: ProviderSnapshotInput): ProviderSnapshotReceipt {
    const household = text(input.householdId, "household", 128),
      connection = text(input.localConnectionId, "local connection", 128),
      snapshotId = text(input.snapshotId, "snapshot", 128);
    const observedAt = timestamp(input.observedAt),
      normalized = normalize(input.accounts),
      payload = canonical(normalized);
    if (Buffer.byteLength(payload) > 6 * 1024 * 1024)
      throw new RangeError("Observation exceeds the storage size limit.");
    const snapshotHash = createHash("sha256").update(payload).digest("hex");
    const nested = this.database.isTransaction;
    this.database.exec(
      nested ? "SAVEPOINT provider_observation_save" : "BEGIN IMMEDIATE",
    );
    try {
      const existing = this.database
        .prepare(
          "SELECT snapshot_hash, observed_at FROM provider_observation_snapshots WHERE household_id=? AND connection_id=? AND snapshot_id=?",
        )
        .get(household, connection, snapshotId) as
        { snapshot_hash: string; observed_at: string } | undefined;
      let accountRevisions = 0,
        transactionRevisions = 0;
      if (existing && existing.snapshot_hash !== snapshotHash)
        throw new ProviderObservationConflictError(
          "Observation identity already contains a different snapshot.",
        );
      if (existing) {
        accountRevisions = Number(
          this.database
            .prepare(
              "SELECT count(*) AS n FROM provider_account_observations WHERE household_id=? AND connection_id=? AND snapshot_id=?",
            )
            .get(household, connection, snapshotId)!.n,
        );
        transactionRevisions = Number(
          this.database
            .prepare(
              "SELECT count(*) AS n FROM provider_transaction_observations WHERE household_id=? AND connection_id=? AND snapshot_id=?",
            )
            .get(household, connection, snapshotId)!.n,
        );
      }
      if (!existing) {
        this.database
          .prepare(
            "INSERT INTO provider_observation_snapshots VALUES (?,?,?,?,?,?)",
          )
          .run(
            household,
            connection,
            snapshotId,
            observedAt,
            snapshotHash,
            payload,
          );
        for (const account of normalized.accounts) {
          const { transactions, ...accountData } = account;
          const keys = [
            household,
            connection,
            account.connectionId,
            account.id,
          ];
          const accountPayload = canonical(accountData);
          const latest = this.database
            .prepare(
              "SELECT revision,payload_json FROM provider_account_observations WHERE household_id=? AND connection_id=? AND provider_connection_id=? AND provider_account_id=? ORDER BY revision DESC LIMIT 1",
            )
            .get(...keys) as
            { revision: number; payload_json: string } | undefined;
          if (latest?.payload_json !== accountPayload) {
            this.database
              .prepare(
                "INSERT INTO provider_account_observations VALUES (?,?,?,?,?,?,?)",
              )
              .run(
                ...keys,
                (latest?.revision ?? 0) + 1,
                snapshotId,
                accountPayload,
              );
            accountRevisions++;
          }
          for (const transaction of transactions) {
            const transactionPayload = canonical({
              ...transaction,
              currency: account.currency,
            });
            const prior = this.database
              .prepare(
                "SELECT revision,payload_json FROM provider_transaction_observations WHERE household_id=? AND connection_id=? AND provider_connection_id=? AND provider_account_id=? AND provider_transaction_id=? ORDER BY revision DESC LIMIT 1",
              )
              .get(...keys, transaction.id) as
              { revision: number; payload_json: string } | undefined;
            if (prior?.payload_json === transactionPayload) continue;
            this.database
              .prepare(
                "INSERT INTO provider_transaction_observations VALUES (?,?,?,?,?,?,?,?)",
              )
              .run(
                ...keys,
                transaction.id,
                (prior?.revision ?? 0) + 1,
                snapshotId,
                transactionPayload,
              );
            transactionRevisions++;
          }
        }
      }
      this.database.exec(
        nested ? "RELEASE provider_observation_save" : "COMMIT",
      );
      return {
        created: !existing,
        snapshotHash,
        observedAt: existing?.observed_at ?? observedAt,
        accountRevisions,
        transactionRevisions,
      };
    } catch (error) {
      this.database.exec(
        nested ? "ROLLBACK TO provider_observation_save" : "ROLLBACK",
      );
      if (nested) this.database.exec("RELEASE provider_observation_save");
      throw error;
    }
  }

  /** Internal server read: callers must authorize household access before exposing records. */
  readSnapshot(
    householdId: string,
    localConnectionId: string,
    snapshotId: string,
  ): SimpleFinAccounts | null {
    const row = this.database
      .prepare(
        "SELECT payload_json FROM provider_observation_snapshots WHERE household_id=? AND connection_id=? AND snapshot_id=?",
      )
      .get(
        text(householdId, "household", 128),
        text(localConnectionId, "connection", 128),
        text(snapshotId, "snapshot", 128),
      ) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as SimpleFinAccounts) : null;
  }
}
