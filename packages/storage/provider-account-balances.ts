import type { DatabaseSync } from "node:sqlite";
import type { MoneyDto } from "../domain/src/money.ts";
import { SUPPORTED_PROVIDER_CURRENCY_EXPONENTS } from "../domain/src/provider-staging.ts";

/** Daily SimpleFIN syncs are treated as fresh for up to 36 hours. This is a
 * display freshness policy only; it does not imply ledger reconciliation. */
export const PROVIDER_ACCOUNT_BALANCE_FRESHNESS_MS = 36 * 60 * 60 * 1000;

export type ProviderBalanceReason =
  | "missing-observation"
  | "stale-observation"
  | "future-observation"
  | "invalid-observation"
  | "disconnected"
  | "partial-sync"
  | "currency-mismatch"
  | "ambiguous-mapping"
  | "unsupported-currency";

export type ProviderAccountBalanceProvenance = Readonly<{
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
  snapshotId: string | null;
}>;

export type ProviderAccountBalance = Readonly<{
  accountId: string;
  /** Currency configured on the canonical local account. */
  currency: string;
  /** Exact provider-observed value; null if missing, invalid, or ambiguous. */
  balance: MoneyDto | null;
  availableBalance: MoneyDto | null;
  /** Time supplied by the provider for this balance, distinct from receipt. */
  balanceObservedAt: string | null;
  /** Time this provider snapshot was received by Yacht Club. */
  receivedAt: string | null;
  provenance: readonly ProviderAccountBalanceProvenance[];
  connectionState: "claiming" | "connected" | "relink-required" | "disconnected" | "mixed";
  mappingStatus: "mapped" | "ambiguous";
  syncState: "none" | "partial" | "complete" | "mixed";
  freshness: "fresh" | "stale" | "unknown";
  reasons: readonly ProviderBalanceReason[];
}>;

export type ProviderAccountBalancesProjection = Readonly<{
  evaluatedAt: string;
  accounts: readonly ProviderAccountBalance[];
}>;

export type ProviderAccountBalancesOptions = Readonly<{
  /** Injectable clock for deterministic callers and tests. */
  nowMs?: number;
  /** Defaults to PROVIDER_ACCOUNT_BALANCE_FRESHNESS_MS. */
  maxAgeMs?: number;
}>;

type MappingRow = {
  ledger_account_id: string;
  ledger_currency: string;
  local_connection_id: string;
  provider_connection_id: string;
  provider_account_id: string;
  mapping_currency: string;
};
type SnapshotRow = {
  state: ProviderAccountBalance["connectionState"];
  snapshot_id: string | null;
  observed_at: string | null;
  payload_json: string | null;
  attempt_state: string | null;
};
type PayloadAccount = {
  id: string;
  connectionId: string;
  currency: string;
  balance: string;
  availableBalance?: string;
  balanceDate: number;
};

function decimalMoney(value: unknown, currencyValue: unknown): MoneyDto | null {
  if (typeof currencyValue !== "string") return null;
  const currency = currencyValue.toUpperCase();
  const exponent = Object.hasOwn(SUPPORTED_PROVIDER_CURRENCY_EXPONENTS, currency)
    ? SUPPORTED_PROVIDER_CURRENCY_EXPONENTS[currency as "USD"]
    : undefined;
  if (exponent === undefined || typeof value !== "string") return null;
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return null;
  if (value.replace("-", "").replace(".", "").length > 30) return null;
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = unsigned.split(".");
  if (fraction.length > exponent && /[1-9]/.test(fraction.slice(exponent))) return null;
  const minor =
    BigInt(whole) * 10n ** BigInt(exponent) +
    BigInt((fraction + "0".repeat(exponent)).slice(0, exponent) || "0");
  return { currency, minor: (negative && minor !== 0n ? -minor : minor).toString() };
}

function reasonList(values: Iterable<ProviderBalanceReason>): ProviderBalanceReason[] {
  return [...new Set(values)];
}

function parsePayload(value: string): { accounts: PayloadAccount[]; errors: unknown[] } {
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object") throw new TypeError("Invalid staged snapshot.");
  const record = parsed as { accounts?: unknown; errors?: unknown };
  return {
    accounts: Array.isArray(record.accounts) ? (record.accounts as PayloadAccount[]) : [],
    errors: Array.isArray(record.errors) ? record.errors : [],
  };
}

/** Read-only projection of current provider mappings and latest staged snapshots. */
export class ProviderAccountBalancesStore {
  private readonly database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.database = database;
  }

  read(
    householdId: string,
    options: ProviderAccountBalancesOptions = {},
  ): ProviderAccountBalancesProjection {
    if (!householdId || householdId.trim() !== householdId)
      throw new TypeError("Household id is invalid.");
    const nowMs = options.nowMs ?? Date.now();
    const maxAgeMs = options.maxAgeMs ?? PROVIDER_ACCOUNT_BALANCE_FRESHNESS_MS;
    if (!Number.isFinite(nowMs) || nowMs < 0 || nowMs > 8.64e15)
      throw new TypeError("Evaluation time is invalid.");
    if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0)
      throw new TypeError("Freshness age is invalid.");

    const rows = this.database
      .prepare(
        `SELECT m.ledger_account_id,m.currency AS mapping_currency,m.local_connection_id,
              m.provider_connection_id,m.provider_account_id,a.currency AS ledger_currency
       FROM provider_account_mappings m
       JOIN (SELECT household_id,local_connection_id,provider_connection_id,provider_account_id,MAX(revision) AS revision
             FROM provider_account_mappings WHERE household_id=?
             GROUP BY household_id,local_connection_id,provider_connection_id,provider_account_id) current
         ON current.household_id=m.household_id AND current.local_connection_id=m.local_connection_id
        AND current.provider_connection_id=m.provider_connection_id AND current.provider_account_id=m.provider_account_id
        AND current.revision=m.revision
       JOIN accounts a ON a.id=m.ledger_account_id AND a.household_id=m.household_id
       WHERE m.household_id=? ORDER BY m.ledger_account_id,m.local_connection_id,m.provider_connection_id,m.provider_account_id`,
      )
      .all(householdId, householdId) as MappingRow[];

    const byAccount = new Map<string, MappingRow[]>();
    for (const row of rows) {
      const list = byAccount.get(row.ledger_account_id) ?? [];
      list.push(row);
      byAccount.set(row.ledger_account_id, list);
    }

    const accountResults: ProviderAccountBalance[] = [];
    for (const [accountId, mappings] of byAccount) {
      const sources = mappings.map((mapping) =>
        this.readSource(householdId, mapping, nowMs, maxAgeMs),
      );
      const reasons = reasonList(sources.flatMap((source) => source.reasons));
      const ambiguous = sources.length !== 1;
      if (ambiguous) reasons.push("ambiguous-mapping");
      const source = sources.length === 1 ? sources[0]! : null;
      const localCurrency = mappings[0]!.ledger_currency.toUpperCase();
      if (
        mappings.some(
          (mapping) =>
            mapping.ledger_currency.toUpperCase() !== localCurrency ||
            mapping.mapping_currency.toUpperCase() !== localCurrency,
        )
      )
        reasons.push("currency-mismatch");
      const balance = source && !ambiguous ? source.balance : null;
      const availableBalance = source && !ambiguous ? source.availableBalance : null;
      const sourceCurrencies = sources
        .map((item) => item.sourceCurrency)
        .filter((item): item is string => item !== null);
      const connectionStates = new Set(sources.map((item) => item.connectionState));
      const syncStates = new Set(sources.map((item) => item.syncState));
      const freshnessStates = new Set(sources.map((item) => item.freshness));
      accountResults.push({
        accountId,
        currency: localCurrency,
        balance,
        availableBalance,
        balanceObservedAt: source?.balanceObservedAt ?? null,
        receivedAt: source?.receivedAt ?? null,
        provenance: sources.map((item) => item.provenance),
        connectionState: connectionStates.size === 1 ? sources[0]!.connectionState : "mixed",
        mappingStatus: ambiguous ? "ambiguous" : "mapped",
        syncState: syncStates.size === 1 ? sources[0]!.syncState : "mixed",
        freshness: freshnessStates.size === 1 ? sources[0]!.freshness : "unknown",
        reasons: reasonList([
          ...reasons,
          ...(sourceCurrencies.some((currency) => currency !== localCurrency)
            ? ["currency-mismatch" as const]
            : []),
        ]),
      });
    }

    return { evaluatedAt: new Date(nowMs).toISOString(), accounts: accountResults };
  }

  private readSource(householdId: string, mapping: MappingRow, nowMs: number, maxAgeMs: number) {
    const snapshot = this.database
      .prepare(
        `SELECT c.state,s.snapshot_id,s.observed_at,s.payload_json,a.state AS attempt_state
       FROM provider_connections c
       LEFT JOIN provider_observation_snapshots s ON s.household_id=c.household_id AND s.connection_id=c.connection_id
       LEFT JOIN provider_sync_attempts a ON a.household_id=s.household_id AND a.connection_id=s.connection_id AND a.attempt_id=s.snapshot_id
       WHERE c.household_id=? AND c.connection_id=?
       ORDER BY s.observed_at DESC,s.snapshot_id DESC LIMIT 1`,
      )
      .get(householdId, mapping.local_connection_id) as SnapshotRow | undefined;
    const provenance = {
      localConnectionId: mapping.local_connection_id,
      providerConnectionId: mapping.provider_connection_id,
      providerAccountId: mapping.provider_account_id,
      snapshotId: snapshot?.snapshot_id ?? null,
    };
    const connectionState = snapshot?.state ?? "disconnected";
    const reasons: ProviderBalanceReason[] = [];
    if (connectionState !== "connected") reasons.push("disconnected");
    if (!snapshot || !snapshot.snapshot_id || !snapshot.observed_at || !snapshot.payload_json) {
      reasons.push("missing-observation");
      return {
        provenance,
        connectionState,
        syncState: "none" as const,
        freshness: "unknown" as const,
        balance: null,
        availableBalance: null,
        balanceObservedAt: null,
        receivedAt: null,
        sourceCurrency: null,
        reasons,
      };
    }
    let payload: ReturnType<typeof parsePayload>;
    try {
      payload = parsePayload(snapshot.payload_json);
    } catch {
      reasons.push("invalid-observation");
      return {
        provenance,
        connectionState,
        syncState: "none" as const,
        freshness: "unknown" as const,
        balance: null,
        availableBalance: null,
        balanceObservedAt: null,
        receivedAt: snapshot.observed_at,
        sourceCurrency: null,
        reasons,
      };
    }
    const observed = payload.accounts.find(
      (account) =>
        !!account &&
        typeof account === "object" &&
        account.connectionId === mapping.provider_connection_id &&
        account.id === mapping.provider_account_id,
    );
    const syncState: "none" | "partial" | "complete" =
      payload.errors.length > 0
        ? "partial"
        : snapshot.attempt_state === "succeeded"
          ? "complete"
          : "none";
    if (syncState === "partial") reasons.push("partial-sync");
    if (!observed) {
      reasons.push("missing-observation");
      return {
        provenance,
        connectionState,
        syncState,
        freshness: "unknown" as const,
        balance: null,
        availableBalance: null,
        balanceObservedAt: null,
        receivedAt: snapshot.observed_at,
        sourceCurrency: null,
        reasons,
      };
    }
    const sourceCurrency =
      typeof observed.currency === "string" ? observed.currency.toUpperCase() : null;
    const balance = decimalMoney(observed.balance, sourceCurrency);
    const availableBalance =
      observed.availableBalance === undefined
        ? null
        : decimalMoney(observed.availableBalance, sourceCurrency);
    if (
      !sourceCurrency ||
      sourceCurrency !== mapping.ledger_currency.toUpperCase() ||
      sourceCurrency !== mapping.mapping_currency.toUpperCase()
    )
      reasons.push("currency-mismatch");
    if (!balance || (observed.availableBalance !== undefined && !availableBalance))
      reasons.push(
        sourceCurrency && !Object.hasOwn(SUPPORTED_PROVIDER_CURRENCY_EXPONENTS, sourceCurrency)
          ? "unsupported-currency"
          : "invalid-observation",
      );
    let balanceObservedAt: string | null = null;
    let freshness: "fresh" | "stale" | "unknown" = "unknown";
    if (
      typeof observed.balanceDate === "number" &&
      Number.isSafeInteger(observed.balanceDate) &&
      observed.balanceDate >= 0
    ) {
      const dateMs = observed.balanceDate * 1000;
      if (Number.isFinite(dateMs) && dateMs <= 8.64e15) {
        balanceObservedAt = new Date(dateMs).toISOString();
        if (dateMs > nowMs) reasons.push("future-observation");
        else if (nowMs - dateMs > maxAgeMs) {
          freshness = "stale";
          reasons.push("stale-observation");
        } else freshness = "fresh";
      } else reasons.push("invalid-observation");
    } else reasons.push("invalid-observation");
    return {
      provenance,
      connectionState,
      syncState,
      freshness,
      balance,
      availableBalance,
      balanceObservedAt,
      receivedAt: snapshot.observed_at,
      sourceCurrency,
      reasons,
    };
  }
}
