import type { DatabaseSync } from "node:sqlite";
import { ProviderAccountBalancesStore } from "./provider-account-balances.ts";

/** Household-scoped operational counts; this projection never returns financial values. */
export type ProviderDataHealth = Readonly<{
  connectedConnectionCount: number;
  attentionConnectionCount: number;
  unmappedAccountCount: number;
  unreviewedTransactionCount: number;
  mappedAccountCount: number;
  staleMappedAccountCount: number;
  latestSyncAt: string | null;
  evaluatedAt: string;
}>;

type CountRow = { count: number };

function householdId(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 128 ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError("Household id is invalid.");
  return value;
}

function readCount(database: DatabaseSync, sql: string, household: string): number {
  const row = database.prepare(sql).get(household) as CountRow;
  return Number(row.count);
}

/** Read-only connection and reconciliation coverage counts for one household. */
export class ProviderDataHealthStore {
  private readonly database: DatabaseSync;
  private readonly balances: ProviderAccountBalancesStore;

  constructor(database: DatabaseSync) {
    this.database = database;
    this.balances = new ProviderAccountBalancesStore(database);
  }

  read(householdValue: string, nowMs = Date.now()): ProviderDataHealth {
    const household = householdId(householdValue);
    if (!Number.isFinite(nowMs) || nowMs < 0 || nowMs > 8.64e15)
      throw new TypeError("Evaluation time is invalid.");

    const connectedConnectionCount = readCount(
      this.database,
      "SELECT count(*) AS count FROM provider_connections WHERE household_id=? AND state='connected'",
      household,
    );

    const connectionRows = this.database
      .prepare(
        `SELECT c.connection_id,c.state,
                (SELECT s.payload_json FROM provider_observation_snapshots s
                 WHERE s.household_id=c.household_id AND s.connection_id=c.connection_id
                 ORDER BY s.observed_at DESC,s.snapshot_id DESC LIMIT 1) AS latest_payload
         FROM provider_connections c WHERE c.household_id=?`,
      )
      .all(household) as {
      connection_id: string;
      state: string;
      latest_payload: string | null;
    }[];
    const attentionConnectionCount = connectionRows.filter((connection) => {
      if (connection.state === "disconnected") return false;
      if (connection.state === "relink-required") return true;
      if (!connection.latest_payload) return false;
      try {
        const payload: unknown = JSON.parse(connection.latest_payload);
        if (!payload || typeof payload !== "object") return true;
        const errors = (payload as { errors?: unknown }).errors;
        return !Array.isArray(errors) || errors.length > 0;
      } catch {
        return true;
      }
    }).length;

    const unmappedAccountCount = readCount(
      this.database,
      `SELECT count(*) AS count FROM provider_account_observations a
       JOIN provider_connections c ON c.household_id=a.household_id AND c.connection_id=a.connection_id
       WHERE a.household_id=? AND c.state<>'disconnected'
         AND a.revision=(SELECT max(latest.revision) FROM provider_account_observations latest
           WHERE latest.household_id=a.household_id AND latest.connection_id=a.connection_id
             AND latest.provider_connection_id=a.provider_connection_id AND latest.provider_account_id=a.provider_account_id)
         AND NOT EXISTS (SELECT 1 FROM provider_account_mappings m
           WHERE m.household_id=a.household_id AND m.local_connection_id=a.connection_id
             AND m.provider_connection_id=a.provider_connection_id AND m.provider_account_id=a.provider_account_id
             AND m.revision=(SELECT max(current.revision) FROM provider_account_mappings current
               WHERE current.household_id=m.household_id AND current.local_connection_id=m.local_connection_id
                 AND current.provider_connection_id=m.provider_connection_id AND current.provider_account_id=m.provider_account_id))`,
      household,
    );

    const unreviewedTransactionCount = readCount(
      this.database,
      `SELECT count(*) AS count FROM provider_transaction_observations t
       JOIN provider_connections c ON c.household_id=t.household_id AND c.connection_id=t.connection_id
       WHERE t.household_id=? AND c.state<>'disconnected'
         AND t.revision=(SELECT max(latest.revision) FROM provider_transaction_observations latest
           WHERE latest.household_id=t.household_id AND latest.connection_id=t.connection_id
             AND latest.provider_connection_id=t.provider_connection_id AND latest.provider_account_id=t.provider_account_id
             AND latest.provider_transaction_id=t.provider_transaction_id)
         AND NOT EXISTS (SELECT 1 FROM provider_ledger_import_provenance p
           WHERE p.household_id=t.household_id AND p.local_connection_id=t.connection_id
             AND p.provider_connection_id=t.provider_connection_id AND p.provider_account_id=t.provider_account_id
             AND p.provider_transaction_id=t.provider_transaction_id AND p.observation_revision=t.revision)`,
      household,
    );

    const balances = this.balances.read(household, { nowMs });
    const activeConnectionIds = new Set(
      connectionRows
        .filter((connection) => connection.state !== "disconnected")
        .map((connection) => connection.connection_id),
    );
    const mapped = balances.accounts.filter(
      (account) =>
        account.mappingStatus === "mapped" &&
        account.provenance.some((source) => activeConnectionIds.has(source.localConnectionId)),
    );
    const latest = this.database
      .prepare(
        `SELECT max(s.observed_at) AS latest FROM provider_observation_snapshots s
         JOIN provider_connections c ON c.household_id=s.household_id AND c.connection_id=s.connection_id
         WHERE s.household_id=? AND c.state<>'disconnected'`,
      )
      .get(household) as { latest: string | null };

    return {
      connectedConnectionCount,
      attentionConnectionCount,
      unmappedAccountCount,
      unreviewedTransactionCount,
      mappedAccountCount: mapped.length,
      staleMappedAccountCount: mapped.filter((account) => account.freshness !== "fresh").length,
      latestSyncAt: latest.latest,
      evaluatedAt: new Date(nowMs).toISOString(),
    };
  }
}
