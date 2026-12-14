import type { DatabaseSync } from "node:sqlite";

export const PROVIDER_CONNECTIONS_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS provider_connections (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  connection_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider = 'simplefin'),
  token_fingerprint TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('claiming', 'connected', 'relink-required', 'disconnected')),
  encrypted_credential TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  disconnected_at TEXT,
  PRIMARY KEY (household_id, connection_id),
  UNIQUE (household_id, token_fingerprint),
  CHECK ((state = 'connected') = (encrypted_credential IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS provider_connections_by_household
  ON provider_connections(household_id, updated_at DESC);
`;

export type ProviderConnectionState =
  "claiming" | "connected" | "relink-required" | "disconnected";
export type ProviderConnectionSyncState =
  "queued" | "running" | "partial" | "failed" | "complete" | "unavailable";
export type ProviderConnectionSyncMetadata = Readonly<{
  state: ProviderConnectionSyncState;
  lastAttemptAt?: string;
  lastSuccessfulAt?: string;
  sourceDataThroughAt?: string;
}>;
export type ProviderConnectionMetadata = Readonly<{
  householdId: string;
  connectionId: string;
  provider: "simplefin";
  state: ProviderConnectionState;
  createdAt: string;
  updatedAt: string;
  disconnectedAt?: string;
  sync?: ProviderConnectionSyncMetadata;
}>;
export type BeginClaimResult = Readonly<{
  created: boolean;
  connection: ProviderConnectionMetadata;
}>;

export class ProviderConnectionAlreadyExistsError extends Error {
  override name = "ProviderConnectionAlreadyExistsError";
}

function required(value: string, label: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.trim() !== value ||
    value.length > 128 ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function timestampValue(value: string): string {
  const result = required(value, "Timestamp");
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(result) ||
    Number.isNaN(Date.parse(result))
  )
    throw new TypeError("Timestamp must be a valid UTC instant.");
  return result;
}
function epochTimestamp(value: unknown): string | undefined {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 8_640_000_000_000_000
  )
    return undefined;
  return new Date(value).toISOString();
}
function sourceTimestamp(value: unknown): string | undefined {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 8_640_000_000_000
  )
    return undefined;
  return new Date(value * 1000).toISOString();
}
function fingerprint(value: string): string {
  const result = required(value, "Token fingerprint");
  if (!/^[a-f0-9]{64}$/.test(result))
    throw new TypeError(
      "Token fingerprint must be a lowercase SHA-256 HMAC hex digest.",
    );
  return result;
}
function validateEnvelope(value: string): string {
  if (
    typeof value !== "string" ||
    value.length > 23000 ||
    !/^yc1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)
  )
    throw new TypeError(
      "Encrypted credential must be a canonical yc1 envelope.",
    );
  const parts = value.split(".");
  const iv = Buffer.from(parts[1]!, "base64url");
  const ciphertext = Buffer.from(parts[2]!, "base64url");
  const tag = Buffer.from(parts[3]!, "base64url");
  if (
    iv.toString("base64url") !== parts[1] ||
    ciphertext.toString("base64url") !== parts[2] ||
    tag.toString("base64url") !== parts[3] ||
    iv.length !== 12 ||
    ciphertext.length < 1 ||
    ciphertext.length > 16384 ||
    tag.length !== 16
  )
    throw new TypeError(
      "Encrypted credential has invalid AES-GCM nonce or tag.",
    );
  return value;
}

function state(value: unknown): ProviderConnectionState {
  if (
    value !== "claiming" &&
    value !== "connected" &&
    value !== "relink-required" &&
    value !== "disconnected"
  )
    throw new Error("Stored provider connection state is invalid.");
  return value;
}

function metadata(row: Record<string, unknown>): ProviderConnectionMetadata {
  const disconnectedAt =
    typeof row.disconnected_at === "string" ? row.disconnected_at : undefined;
  return {
    householdId: String(row.household_id),
    connectionId: String(row.connection_id),
    provider: "simplefin",
    state: state(row.state),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    ...(disconnectedAt ? { disconnectedAt } : {}),
  };
}

export class ProviderConnectionsStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  beginClaim(
    householdId: string,
    connectionId: string,
    tokenFingerprint: string,
    at: string,
  ): BeginClaimResult {
    const household = required(householdId, "Household id"),
      connection = required(connectionId, "Connection id"),
      token = fingerprint(tokenFingerprint),
      timestamp = timestampValue(at);
    try {
      this.database
        .prepare(
          `INSERT INTO provider_connections (household_id, connection_id, provider, token_fingerprint, state, encrypted_credential, created_at, updated_at, disconnected_at) VALUES (?, ?, 'simplefin', ?, 'claiming', NULL, ?, ?, NULL)`,
        )
        .run(household, connection, token, timestamp, timestamp);
      return {
        created: true,
        connection: this.getRequired(household, connection),
      };
    } catch (error) {
      const existing = this.database
        .prepare(
          `SELECT * FROM provider_connections WHERE household_id = ? AND (connection_id = ? OR token_fingerprint = ?)`,
        )
        .get(household, connection, token) as
        Record<string, unknown> | undefined;
      if (existing)
        throw new ProviderConnectionAlreadyExistsError(
          "A provider claim already exists for this household or token.",
        );
      throw error;
    }
  }

  completeClaim(
    householdId: string,
    connectionId: string,
    encryptedCredential: string,
    at: string,
  ): ProviderConnectionMetadata {
    const household = required(householdId, "Household id"),
      connection = required(connectionId, "Connection id"),
      credential = validateEnvelope(encryptedCredential),
      timestamp = timestampValue(at);
    this.database
      .prepare(
        `UPDATE provider_connections SET state = 'connected', encrypted_credential = ?, updated_at = ? WHERE household_id = ? AND connection_id = ? AND state = 'claiming'`,
      )
      .run(credential, timestamp, household, connection);
    return this.getRequired(household, connection);
  }

  failClaim(
    householdId: string,
    connectionId: string,
    at: string,
  ): ProviderConnectionMetadata {
    const household = required(householdId, "Household id"),
      connection = required(connectionId, "Connection id"),
      timestamp = timestampValue(at);
    this.database
      .prepare(
        `UPDATE provider_connections SET state = 'relink-required', updated_at = ? WHERE household_id = ? AND connection_id = ? AND state = 'claiming'`,
      )
      .run(timestamp, household, connection);
    return this.getRequired(household, connection);
  }

  listConnections(householdId: string): readonly ProviderConnectionMetadata[] {
    const household = required(householdId, "Household id");
    const rows = (
      this.database
        .prepare(
          `SELECT * FROM provider_connections WHERE household_id = ? ORDER BY updated_at DESC, connection_id`,
        )
        .all(household) as readonly Record<string, unknown>[]
    ).map(metadata);
    return rows.map((row) => {
      const sync = this.syncMetadata(household, row.connectionId, row.state);
      return sync ? { ...row, sync } : row;
    });
  }

  /** Safe projection of durable sync state; provider records and failure details never leave storage. */
  private syncMetadata(
    householdId: string,
    connectionId: string,
    connectionState: ProviderConnectionState,
  ): ProviderConnectionSyncMetadata | undefined {
    const tables = this.database
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='table' AND name IN ('provider_sync_attempts','provider_sync_runs','provider_sync_schedules','provider_sync_progress','provider_observation_snapshots')`,
      )
      .all() as unknown as readonly { name: string }[];
    if (
      !tables.some((table) => table.name === "provider_sync_attempts") ||
      !tables.some((table) => table.name === "provider_sync_schedules") ||
      !tables.some((table) => table.name === "provider_sync_runs")
    )
      return undefined;
    if (connectionState !== "connected") return { state: "unavailable" };
    const now = Date.now();
    const attempt = this.database
      .prepare(
        `SELECT a.attempt_id,a.run_id,a.state,a.reserved_at,a.lease_until,
                r.state AS run_state,r.window_end_sec
         FROM provider_sync_attempts a
         JOIN provider_sync_runs r
           ON r.household_id=a.household_id AND r.connection_id=a.connection_id AND r.run_id=a.run_id
         WHERE a.household_id=? AND a.connection_id=?
         ORDER BY a.reserved_at DESC LIMIT 1`,
      )
      .get(householdId, connectionId) as
      | {
          attempt_id: string;
          run_id: string;
          state: string;
          reserved_at: number;
          lease_until: number;
          run_state: string;
          window_end_sec: number;
        }
      | undefined;
    const schedule = this.database
      .prepare(
        `SELECT next_due_at,last_success_at FROM provider_sync_schedules
         WHERE household_id=? AND connection_id=?`,
      )
      .get(householdId, connectionId) as
      { next_due_at: number; last_success_at: number | null } | undefined;
    const activeRun = this.database
      .prepare(
        `SELECT run_id FROM provider_sync_runs
         WHERE household_id=? AND connection_id=? AND state='active' LIMIT 1`,
      )
      .get(householdId, connectionId) as { run_id: string } | undefined;
    const progress = tables.some(
      (table) => table.name === "provider_sync_progress",
    )
      ? (this.database
          .prepare(
            `SELECT completed_through_sec FROM provider_sync_progress
             WHERE household_id=? AND connection_id=?`,
          )
          .get(householdId, connectionId) as
          { completed_through_sec: number } | undefined)
      : undefined;
    let state: ProviderConnectionSyncState;
    if (activeRun && activeRun.run_id !== attempt?.run_id) {
      state = "queued";
    } else if (attempt?.state === "reserved") {
      state = attempt.lease_until > now ? "running" : "unavailable";
    } else if (attempt?.state === "failed") {
      // A snapshot is keyed by the attempt. Its presence records an incomplete
      // provider response; the payload is intentionally never parsed here.
      const snapshot = tables.some(
        (table) => table.name === "provider_observation_snapshots",
      )
        ? this.database
            .prepare(
              `SELECT 1 FROM provider_observation_snapshots
               WHERE household_id=? AND connection_id=? AND snapshot_id=?`,
            )
            .get(householdId, connectionId, attempt.attempt_id)
        : undefined;
      state = snapshot ? "partial" : "failed";
    } else if (attempt?.state === "succeeded") {
      const reachesWindow =
        attempt.run_state === "succeeded" &&
        progress?.completed_through_sec !== undefined &&
        progress.completed_through_sec >= attempt.window_end_sec;
      state = reachesWindow ? "complete" : "partial";
    } else if (attempt?.run_state === "active") {
      state = "queued";
    } else if (schedule && schedule.next_due_at <= now) {
      state = "queued";
    } else {
      state = "unavailable";
    }
    return {
      state,
      ...(epochTimestamp(attempt?.reserved_at)
        ? { lastAttemptAt: epochTimestamp(attempt?.reserved_at) }
        : {}),
      ...(epochTimestamp(schedule?.last_success_at)
        ? { lastSuccessfulAt: epochTimestamp(schedule?.last_success_at) }
        : {}),
      ...(sourceTimestamp(progress?.completed_through_sec)
        ? {
            sourceDataThroughAt: sourceTimestamp(
              progress?.completed_through_sec,
            ),
          }
        : {}),
    };
  }

  getCredential(householdId: string, connectionId: string): string | null {
    const row = this.database
      .prepare(
        `SELECT state, encrypted_credential FROM provider_connections WHERE household_id = ? AND connection_id = ?`,
      )
      .get(
        required(householdId, "Household id"),
        required(connectionId, "Connection id"),
      ) as Record<string, unknown> | undefined;
    if (
      !row ||
      row.state !== "connected" ||
      typeof row.encrypted_credential !== "string"
    )
      return null;
    return row.encrypted_credential;
  }

  disconnect(
    householdId: string,
    connectionId: string,
    at: string,
  ): ProviderConnectionMetadata {
    const household = required(householdId, "Household id"),
      connection = required(connectionId, "Connection id"),
      timestamp = timestampValue(at);
    this.database
      .prepare(
        `UPDATE provider_connections SET state = 'disconnected', encrypted_credential = NULL, disconnected_at = ?, updated_at = ? WHERE household_id = ? AND connection_id = ?`,
      )
      .run(timestamp, timestamp, household, connection);
    return this.getRequired(household, connection);
  }

  private getRequired(
    householdId: string,
    connectionId: string,
  ): ProviderConnectionMetadata {
    const row = this.database
      .prepare(
        `SELECT * FROM provider_connections WHERE household_id = ? AND connection_id = ?`,
      )
      .get(householdId, connectionId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("Provider connection was not found.");
    return metadata(row);
  }
}

/** Narrow repository boundary; SQLite handles and raw tables never leave the server. */
export type ProviderConnectionRepository = Pick<
  ProviderConnectionsStore,
  | "beginClaim"
  | "completeClaim"
  | "failClaim"
  | "listConnections"
  | "getCredential"
  | "disconnect"
>;
