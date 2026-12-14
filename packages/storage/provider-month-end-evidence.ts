import type { DatabaseSync } from "node:sqlite";
import type { MoneyDto } from "../domain/src/money.ts";
import { SUPPORTED_PROVIDER_CURRENCY_EXPONENTS } from "../domain/src/provider-staging.ts";
import { assertCalendarDate, type CalendarDate } from "../domain/src/schedules.ts";

export type ProviderMonthEndEvidenceReason =
  | "no-current-mapping"
  | "ambiguous-current-mapping"
  | "no-prior-observation"
  | "invalid-observation"
  | "unsupported-currency"
  | "currency-mismatch"
  | "partial-snapshot";

export type ProviderMonthEndAccountStatus =
  | "same-day"
  | "earlier"
  | "missing"
  | "ambiguous"
  | "invalid"
  | "partial";

export type ProviderMonthEndEvidenceAccount = Readonly<{
  accountId: string;
  name: string;
  kind: "checking" | "savings" | "cash";
  currency: string;
  status: ProviderMonthEndAccountStatus;
  amount: MoneyDto | null;
  observedOn: CalendarDate | null;
  balanceObservedAt: string | null;
  receivedAt: string | null;
  provenance: Readonly<{
    snapshotId: string;
    localConnectionId: string;
    providerConnectionId: string;
    providerAccountId: string;
    mappingRevision: number;
  }> | null;
  reasons: readonly ProviderMonthEndEvidenceReason[];
}>;

export type ProviderMonthEndEvidenceProjection = Readonly<{
  month: string;
  closingOn: CalendarDate;
  timezone: string;
  accounts: readonly ProviderMonthEndEvidenceAccount[];
  candidateTotal: MoneyDto | null;
  candidateTotalStatus: "available" | "incomplete" | "mixed-currency";
}>;

type LocalAccountRow = {
  id: string;
  name: string;
  kind: "checking" | "savings" | "cash";
  currency: string;
};
type MappingRow = {
  ledger_account_id: string;
  ledger_currency: string;
  mapping_currency: string;
  local_connection_id: string;
  provider_connection_id: string;
  provider_account_id: string;
  revision: number;
};
type AccountSnapshotRow = {
  snapshot_id: string;
  observed_at: string;
  balance_date: number | null;
  balance: string | null;
  currency: string | null;
  error_count: number;
  attempt_state: string | null;
};

function closingDate(month: string): CalendarDate {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new TypeError("Month must use YYYY-MM format.");
  const [year, monthNumber] = month.split("-").map(Number);
  const end = new Date(0);
  end.setUTCHours(0, 0, 0, 0);
  end.setUTCFullYear(year!, monthNumber!, 0);
  const date = end.toISOString().slice(0, 10);
  assertCalendarDate(date);
  return date;
}

function validateTimezone(timezone: string): void {
  if (typeof timezone !== "string" || !timezone.trim())
    throw new TypeError("Household timezone is invalid.");
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(0);
  } catch {
    throw new TypeError("Household timezone is invalid.");
  }
}

function localDate(epochSeconds: number, timezone: string): CalendarDate | null {
  const milliseconds = epochSeconds * 1000;
  if (!Number.isSafeInteger(epochSeconds) || epochSeconds < 0 || !Number.isFinite(milliseconds))
    return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(milliseconds);
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    if (!year || !month || !day) return null;
    const value = `${year}-${month}-${day}`;
    assertCalendarDate(value);
    return value;
  } catch {
    return null;
  }
}

function money(value: unknown, currencyValue: unknown): MoneyDto | null {
  if (typeof currencyValue !== "string") return null;
  const currency = currencyValue.toUpperCase();
  if (!Object.hasOwn(SUPPORTED_PROVIDER_CURRENCY_EXPONENTS, currency)) return null;
  const exponent =
    SUPPORTED_PROVIDER_CURRENCY_EXPONENTS[
      currency as keyof typeof SUPPORTED_PROVIDER_CURRENCY_EXPONENTS
    ];
  if (typeof value !== "string" || !/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return null;
  if (value.replace("-", "").replace(".", "").length > 30) return null;
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = unsigned.split(".");
  if (fraction.length > exponent && /[1-9]/.test(fraction.slice(exponent))) return null;
  const minor =
    BigInt(whole!) * 10n ** BigInt(exponent) +
    BigInt((fraction + "0".repeat(exponent)).slice(0, exponent) || "0");
  return { currency, minor: (negative && minor !== 0n ? -minor : minor).toString() };
}

function unique<T extends string>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function newestMappingRows(database: DatabaseSync, householdId: string): MappingRow[] {
  return database
    .prepare(
      `SELECT m.ledger_account_id,m.currency AS mapping_currency,m.local_connection_id,
              m.provider_connection_id,m.provider_account_id,m.revision,a.currency AS ledger_currency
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
}

function snapshots(
  database: DatabaseSync,
  householdId: string,
  mapping: MappingRow,
): Iterable<AccountSnapshotRow> {
  const statement = database.prepare(
    `SELECT s.snapshot_id,s.observed_at,
              json_extract(account.value,'$.balanceDate') AS balance_date,
              json_extract(account.value,'$.balance') AS balance,
              json_extract(account.value,'$.currency') AS currency,
              CASE WHEN json_valid(s.payload_json)
                THEN COALESCE(json_array_length(s.payload_json,'$.errors'),0) ELSE 1 END AS error_count,
              attempt.state AS attempt_state
       FROM provider_observation_snapshots s
       JOIN json_each(CASE WHEN json_valid(s.payload_json) THEN s.payload_json ELSE '{"accounts":[]}' END,'$.accounts') account
       LEFT JOIN provider_sync_attempts attempt ON attempt.household_id=s.household_id
        AND attempt.connection_id=s.connection_id AND attempt.attempt_id=s.snapshot_id
       WHERE s.household_id=? AND s.connection_id=?
        AND json_extract(account.value,'$.connectionId')=?
        AND json_extract(account.value,'$.id')=?
       ORDER BY s.observed_at,s.snapshot_id`,
  );
  return statement.iterate(
    householdId,
    mapping.local_connection_id,
    mapping.provider_connection_id,
    mapping.provider_account_id,
  ) as Iterable<AccountSnapshotRow>;
}

type Candidate = Readonly<{
  balanceDate: number;
  observedOn: CalendarDate;
  amount: unknown;
  currency: unknown;
  snapshotId: string;
  receivedAt: string;
  partial: boolean;
}>;

/** Read-only month-end provider balance candidates for owner review assistance. */
export class ProviderMonthEndEvidenceStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }

  read(householdId: string, month: string, timezone: string): ProviderMonthEndEvidenceProjection {
    if (typeof householdId !== "string" || !householdId || householdId.trim() !== householdId)
      throw new TypeError("Household id is invalid.");
    const closingOn = closingDate(month);
    validateTimezone(timezone);
    const localAccounts = this.database
      .prepare(
        `SELECT id,name,kind,currency FROM accounts
         WHERE household_id=? AND kind IN ('checking','savings','cash') ORDER BY id`,
      )
      .all(householdId) as LocalAccountRow[];
    const mappingRows = newestMappingRows(this.database, householdId);
    const mappingsByAccount = new Map<string, MappingRow[]>();
    for (const mapping of mappingRows) {
      const accountMappings = mappingsByAccount.get(mapping.ledger_account_id) ?? [];
      accountMappings.push(mapping);
      mappingsByAccount.set(mapping.ledger_account_id, accountMappings);
    }
    const candidateCache = new Map<string, Candidate | null>();
    const malformedCache = new Map<string, boolean>();

    const accounts = localAccounts.map((account): ProviderMonthEndEvidenceAccount => {
      const mappings = mappingsByAccount.get(account.id) ?? [];
      if (mappings.length === 0)
        return {
          accountId: account.id,
          name: account.name,
          kind: account.kind,
          currency: account.currency,
          status: "missing",
          amount: null,
          observedOn: null,
          balanceObservedAt: null,
          receivedAt: null,
          provenance: null,
          reasons: ["no-current-mapping"],
        };
      if (mappings.length !== 1)
        return {
          accountId: account.id,
          name: account.name,
          kind: account.kind,
          currency: account.currency,
          status: "ambiguous",
          amount: null,
          observedOn: null,
          balanceObservedAt: null,
          receivedAt: null,
          provenance: null,
          reasons: ["ambiguous-current-mapping"],
        };

      const mapping = mappings[0]!;
      const provenance = (snapshotId: string) => ({
        snapshotId,
        localConnectionId: mapping.local_connection_id,
        providerConnectionId: mapping.provider_connection_id,
        providerAccountId: mapping.provider_account_id,
        mappingRevision: mapping.revision,
      });
      let candidate: Candidate | undefined;
      let malformed = false;
      const key = JSON.stringify([
        mapping.local_connection_id,
        mapping.provider_connection_id,
        mapping.provider_account_id,
        timezone,
        closingOn,
      ]);
      if (candidateCache.has(key)) {
        const cached = candidateCache.get(key);
        if (cached) candidate = cached;
        malformed = malformedCache.get(key) ?? false;
      } else {
        for (const snapshot of snapshots(this.database, householdId, mapping)) {
          if (typeof snapshot.balance_date !== "number") {
            malformed = true;
            continue;
          }
          const observedOn = localDate(snapshot.balance_date, timezone);
          if (!observedOn) {
            malformed = true;
            continue;
          }
          if (observedOn > closingOn) continue;
          const next: Candidate = {
            balanceDate: snapshot.balance_date,
            observedOn,
            amount: snapshot.balance,
            currency: snapshot.currency,
            snapshotId: snapshot.snapshot_id,
            receivedAt: snapshot.observed_at,
            partial:
              snapshot.error_count > 0 ||
              (snapshot.attempt_state !== null && snapshot.attempt_state !== "succeeded"),
          };
          if (
            !candidate ||
            next.balanceDate > candidate.balanceDate ||
            (next.balanceDate === candidate.balanceDate &&
              (next.receivedAt > candidate.receivedAt ||
                (next.receivedAt === candidate.receivedAt &&
                  next.snapshotId > candidate.snapshotId)))
          )
            candidate = next;
        }
        candidateCache.set(key, candidate ?? null);
        malformedCache.set(key, malformed);
      }
      if (!candidate) {
        const reasons: ProviderMonthEndEvidenceReason[] = malformed
          ? ["invalid-observation"]
          : ["no-prior-observation"];
        return {
          accountId: account.id,
          name: account.name,
          kind: account.kind,
          currency: account.currency,
          status: malformed ? "invalid" : "missing",
          amount: null,
          observedOn: null,
          balanceObservedAt: null,
          receivedAt: null,
          provenance: null,
          reasons,
        };
      }

      const observedCurrency =
        typeof candidate.currency === "string" ? candidate.currency.toUpperCase() : null;
      const reasons: ProviderMonthEndEvidenceReason[] = [];
      if (
        !observedCurrency ||
        observedCurrency !== account.currency.toUpperCase() ||
        observedCurrency !== mapping.ledger_currency.toUpperCase() ||
        observedCurrency !== mapping.mapping_currency.toUpperCase()
      )
        reasons.push("currency-mismatch");
      const parsedAmount = money(candidate.amount, observedCurrency);
      if (
        !observedCurrency ||
        !Object.hasOwn(SUPPORTED_PROVIDER_CURRENCY_EXPONENTS, observedCurrency)
      )
        reasons.push("unsupported-currency");
      else if (!parsedAmount) reasons.push("invalid-observation");
      if (candidate.partial) reasons.push("partial-snapshot");
      const status: ProviderMonthEndAccountStatus =
        reasons.includes("currency-mismatch") ||
        reasons.includes("unsupported-currency") ||
        reasons.includes("invalid-observation")
          ? "invalid"
          : candidate.partial
            ? "partial"
            : candidate.observedOn === closingOn
              ? "same-day"
              : "earlier";
      const balanceObservedAt = new Date(candidate.balanceDate * 1000).toISOString();
      return {
        accountId: account.id,
        name: account.name,
        kind: account.kind,
        currency: account.currency,
        status,
        amount: status === "invalid" ? null : parsedAmount,
        observedOn: candidate.observedOn,
        balanceObservedAt,
        receivedAt: candidate.receivedAt,
        provenance: provenance(candidate.snapshotId),
        reasons: unique(reasons),
      };
    });

    const sameDay = accounts.filter((account) => account.status === "same-day");
    const currencies = new Set(accounts.map((account) => account.currency.toUpperCase()));
    const allSameDay = accounts.length > 0 && sameDay.length === accounts.length;
    const allClosingEvidence =
      accounts.length > 0 &&
      accounts.every(
        (account) =>
          account.observedOn === closingOn &&
          (account.status === "same-day" ||
            (account.status === "invalid" &&
              account.reasons.length === 1 &&
              account.reasons[0] === "unsupported-currency")),
      );
    const candidateTotalStatus =
      allClosingEvidence && currencies.size > 1
        ? "mixed-currency"
        : allSameDay && currencies.size === 1
          ? "available"
          : "incomplete";
    const candidateTotal =
      candidateTotalStatus === "available"
        ? {
            currency: sameDay[0]!.currency.toUpperCase(),
            minor: sameDay
              .reduce((sum, account) => sum + BigInt(account.amount!.minor), 0n)
              .toString(),
          }
        : null;
    return { month, closingOn, timezone, accounts, candidateTotal, candidateTotalStatus };
  }
}
