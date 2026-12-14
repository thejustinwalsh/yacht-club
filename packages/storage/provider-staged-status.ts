import type { DatabaseSync } from "node:sqlite";
import type { ProviderAccountMapping } from "./provider-account-mappings.ts";
import { ProviderAccountMappingStore } from "./provider-account-mappings.ts";

export type ProviderStagedAccountStatus = Readonly<{
  providerConnectionId: string;
  providerAccountId: string;
  name: string;
  currency: string;
  balance: string;
  availableBalance?: string;
  balanceDate: number;
  metadata: Readonly<Record<string, unknown>>;
  snapshotId: string;
  observedAt: string;
  mapping: ProviderAccountMapping | null;
}>;

export type ProviderStagedStatus = Readonly<{
  householdId: string;
  localConnectionId: string;
  connectionState: "claiming" | "connected" | "relink-required" | "disconnected";
  latestSnapshotId: string | null;
  latestObservedAt: string | null;
  accounts: readonly ProviderStagedAccountStatus[];
  errors: readonly Readonly<{
    code: string;
    message: string;
    connectionId?: string;
    accountId?: string;
  }>[];
  sync: Readonly<{
    state: "none" | "partial" | "complete";
    completedThroughSec: number | null;
  }>;
}>;

type SnapshotPayload = Readonly<{
  accounts?: readonly Readonly<{
    id: string;
    connectionId: string;
    name: string;
    currency: string;
    balance: string;
    availableBalance?: string;
    balanceDate: number;
    metadata: Readonly<Record<string, unknown>>;
  }>[];
  errors?: readonly Readonly<{
    code: string;
    message: string;
    connectionId?: string;
    accountId?: string;
  }>[];
}>;

function required(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value.trim() !== value)
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function parsePayload(value: string): SnapshotPayload {
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object") throw new Error("Staged snapshot payload is invalid.");
  return parsed as SnapshotPayload;
}

/** Read-only projection over canonical staged snapshots and current mappings. */
export class ProviderStagedStatusStore {
  private readonly database: DatabaseSync;
  private readonly mappings: ProviderAccountMappingStore;

  constructor(database: DatabaseSync) {
    this.database = database;
    this.mappings = new ProviderAccountMappingStore(database);
  }

  read(householdId: string, localConnectionId: string): ProviderStagedStatus {
    const household = required(householdId, "Household id");
    const connection = required(localConnectionId, "Local connection id");
    const connectionRow = this.database
      .prepare("SELECT state FROM provider_connections WHERE household_id=? AND connection_id=?")
      .get(household, connection) as { state: ProviderStagedStatus["connectionState"] } | undefined;
    if (!connectionRow) throw new RangeError("Provider connection not found.");

    const snapshot = this.database
      .prepare(
        `SELECT snapshot_id,observed_at,payload_json
       FROM provider_observation_snapshots
       WHERE household_id=? AND connection_id=?
       ORDER BY observed_at DESC,snapshot_id DESC LIMIT 1`,
      )
      .get(household, connection) as
      | { snapshot_id: string; observed_at: string; payload_json: string }
      | undefined;
    const progress = this.database
      .prepare(
        "SELECT completed_through_sec FROM provider_sync_progress WHERE household_id=? AND connection_id=?",
      )
      .get(household, connection) as { completed_through_sec: number } | undefined;
    if (!snapshot) {
      return {
        householdId: household,
        localConnectionId: connection,
        connectionState: connectionRow.state,
        latestSnapshotId: null,
        latestObservedAt: null,
        accounts: [],
        errors: [],
        sync: {
          state: "none",
          completedThroughSec: progress?.completed_through_sec ?? null,
        },
      };
    }
    const payload = parsePayload(snapshot.payload_json);
    const errors = [...(payload.errors ?? [])];
    const receipt = this.database
      .prepare(
        `SELECT state FROM provider_sync_attempts
       WHERE household_id=? AND connection_id=? AND attempt_id=?`,
      )
      .get(household, connection, snapshot.snapshot_id) as { state: string } | undefined;
    const accounts = (payload.accounts ?? []).map((account) => ({
      providerConnectionId: required(account.connectionId, "Provider connection id"),
      providerAccountId: required(account.id, "Provider account id"),
      name: account.name,
      currency: account.currency,
      balance: account.balance,
      ...(account.availableBalance === undefined
        ? {}
        : { availableBalance: account.availableBalance }),
      balanceDate: account.balanceDate,
      metadata: account.metadata,
      snapshotId: snapshot.snapshot_id,
      observedAt: snapshot.observed_at,
      mapping: this.mappings.getCurrent(household, connection, account.connectionId, account.id),
    })) satisfies readonly ProviderStagedAccountStatus[];
    return {
      householdId: household,
      localConnectionId: connection,
      connectionState: connectionRow.state,
      latestSnapshotId: snapshot.snapshot_id,
      latestObservedAt: snapshot.observed_at,
      accounts,
      errors,
      sync: {
        state: errors.length > 0 ? "partial" : receipt?.state === "succeeded" ? "complete" : "none",
        completedThroughSec: progress?.completed_through_sec ?? null,
      },
    };
  }
}
