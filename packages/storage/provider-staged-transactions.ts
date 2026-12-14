import type { DatabaseSync } from "node:sqlite";
import type { LedgerClassification } from "../domain/src/ledger-reconciliation.ts";
import { ProviderAccountMappingStore } from "./provider-account-mappings.ts";
import { hasActiveProviderReplacementCandidate } from "./provider-replacement-candidates.ts";

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 50;
const CURSOR_VERSION = 1;

export class ProviderStagedTransactionsSnapshotNotFoundError extends Error {
  override name = "ProviderStagedTransactionsSnapshotNotFoundError";
}

export class ProviderStagedTransactionsAccountNotFoundError extends Error {
  override name = "ProviderStagedTransactionsAccountNotFoundError";
}

export class ProviderStagedTransactionsCursorError extends Error {
  override name = "ProviderStagedTransactionsCursorError";
}

export class ProviderStagedTransactionsConflictError extends Error {
  override name = "ProviderStagedTransactionsConflictError";
}

export class ProviderStagedTransactionsMalformedError extends Error {
  override name = "ProviderStagedTransactionsMalformedError";
}

export type ProviderStagedTransactionsInput = Readonly<{
  householdId: string;
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
  /** Optional source snapshot check. Transactions remain latest across snapshots. */
  snapshotId?: string;
  pageSize?: number;
  cursor?: string;
  /** Explicit search for possible prior imported sources; never matched automatically. */
  replacementQuery?: string;
}>;

export type ProviderReplacementCandidate = Readonly<{
  sourceId: string;
  providerTransactionId: string;
  description: string;
  postedAt: string;
  amount: Readonly<{ currency: string; minor: string }>;
  classification: Exclude<LedgerClassification, "opening-balance">;
  postingStatus: "pending" | "posted";
}>;

export type ProviderStagedTransaction = Readonly<{
  providerConnectionId: string;
  providerAccountId: string;
  providerTransactionId: string;
  revision: number;
  sourceSnapshotId: string;
  amount: string;
  currency: string;
  description: string;
  postedAt: string;
  pending: boolean;
  mappingRevision: number | null;
  ledgerAccountId: string | null;
  importedSourceId: string | null;
  priorImportedSources: readonly ProviderPriorImportedSource[];
  matchReviewRequired: boolean;
}>;

export type ProviderPriorImportedSource = Readonly<{
  sourceId: string;
  revision: number;
  postingStatus: "pending" | "posted";
  ledgerAccountId: string;
}>;

export type ProviderStagedTransactionsPage = Readonly<{
  transactions: readonly ProviderStagedTransaction[];
  nextCursor: string | null;
  snapshotId: string;
  mappingRevision: number | null;
  replacementCandidates?: readonly ProviderReplacementCandidate[];
  replacementCandidatesTruncated: boolean;
}>;

type Scope = Readonly<{
  householdId: string;
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
}>;

type Cursor = Scope &
  Readonly<{
    version: number;
    lastTransactionId: string;
    snapshotId: string;
    mappingRevision: number | null;
  }>;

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

function scope(input: ProviderStagedTransactionsInput): Scope {
  return {
    householdId: id(input.householdId, "Household id", 128),
    localConnectionId: id(input.localConnectionId, "Local connection id", 128),
    providerConnectionId: id(input.providerConnectionId, "Provider connection id"),
    providerAccountId: id(input.providerAccountId, "Provider account id"),
  };
}

function pageSize(value: unknown): number {
  if (value === undefined) return DEFAULT_PAGE_SIZE;
  if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) > MAX_PAGE_SIZE)
    throw new RangeError(`Page size must be between 1 and ${MAX_PAGE_SIZE}.`);
  return Number(value);
}

function replacementQuery(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length > 120 || /[\u0000-\u001f\u007f]/.test(value))
    throw new TypeError("Replacement search query is invalid.");
  return value;
}

function cursor(value: string | undefined): Cursor | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(value))
    throw new ProviderStagedTransactionsCursorError("Transaction cursor is invalid.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new ProviderStagedTransactionsCursorError("Transaction cursor is invalid.");
  }
  if (!parsed || typeof parsed !== "object")
    throw new ProviderStagedTransactionsCursorError("Transaction cursor is invalid.");
  const item = parsed as Record<string, unknown>;
  if (
    item.version !== CURSOR_VERSION ||
    typeof item.lastTransactionId !== "string" ||
    typeof item.snapshotId !== "string" ||
    (item.mappingRevision !== null &&
      (!Number.isSafeInteger(item.mappingRevision) || Number(item.mappingRevision) < 1))
  )
    throw new ProviderStagedTransactionsCursorError("Transaction cursor is invalid.");
  return {
    version: CURSOR_VERSION,
    lastTransactionId: id(item.lastTransactionId, "Transaction cursor", 512),
    snapshotId: id(item.snapshotId, "Cursor snapshot", 128),
    mappingRevision: item.mappingRevision === null ? null : Number(item.mappingRevision),
    householdId: id(item.householdId, "Cursor household", 128),
    localConnectionId: id(item.localConnectionId, "Cursor local connection", 128),
    providerConnectionId: id(item.providerConnectionId, "Cursor provider connection"),
    providerAccountId: id(item.providerAccountId, "Cursor provider account"),
  };
}

function encodeCursor(value: Cursor): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function assertSameScope(left: Scope, right: Cursor): void {
  if (
    left.householdId !== right.householdId ||
    left.localConnectionId !== right.localConnectionId ||
    left.providerConnectionId !== right.providerConnectionId ||
    left.providerAccountId !== right.providerAccountId
  )
    throw new ProviderStagedTransactionsCursorError(
      "Transaction cursor scope does not match the query.",
    );
}

function assertCurrent(
  snapshotId: string,
  mappingRevision: number | null,
  cursorValue: Cursor,
): void {
  if (cursorValue.snapshotId !== snapshotId || cursorValue.mappingRevision !== mappingRevision)
    throw new ProviderStagedTransactionsConflictError(
      "Transaction continuation is stale; restart the review.",
    );
}

function postedAt(value: unknown): string {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > 8_640_000_000)
    throw new ProviderStagedTransactionsMalformedError("Staged transaction timestamp is invalid.");
  const date = new Date(Number(value) * 1000);
  if (!Number.isFinite(date.getTime()))
    throw new ProviderStagedTransactionsMalformedError("Staged transaction timestamp is invalid.");
  return date.toISOString();
}

function transaction(
  row: Record<string, unknown>,
  mapping: ReturnType<ProviderAccountMappingStore["getCurrent"]>,
  priorImportedSources: readonly ProviderPriorImportedSource[],
  matchReviewRequired: boolean,
): ProviderStagedTransaction {
  let payload: unknown;
  try {
    payload = JSON.parse(String(row.payload_json));
  } catch {
    throw new ProviderStagedTransactionsMalformedError("Staged transaction payload is invalid.");
  }
  if (!payload || typeof payload !== "object")
    throw new ProviderStagedTransactionsMalformedError("Staged transaction payload is invalid.");
  const value = payload as Record<string, unknown>;
  if (
    typeof value.amount !== "string" ||
    !/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value.amount) ||
    typeof value.currency !== "string" ||
    !/^[A-Z]{3}$/.test(value.currency) ||
    typeof value.description !== "string" ||
    typeof value.pending !== "boolean" ||
    value.id !== row.provider_transaction_id
  )
    throw new ProviderStagedTransactionsMalformedError("Staged transaction payload is incomplete.");
  return {
    providerConnectionId: String(row.provider_connection_id),
    providerAccountId: String(row.provider_account_id),
    providerTransactionId: String(row.provider_transaction_id),
    revision: Number(row.revision),
    sourceSnapshotId: String(row.snapshot_id),
    amount: value.amount,
    currency: value.currency,
    description: value.description,
    postedAt: postedAt(value.posted),
    pending: value.pending,
    mappingRevision: mapping?.revision ?? null,
    ledgerAccountId: mapping?.ledgerAccountId ?? null,
    importedSourceId: row.imported_source_id == null ? null : String(row.imported_source_id),
    priorImportedSources,
    matchReviewRequired,
  };
}

/** Read-only latest-revision transaction projection over immutable provider staging. */
export class ProviderStagedTransactionsStore {
  private readonly database: DatabaseSync;
  private readonly mappings: ProviderAccountMappingStore;

  constructor(database: DatabaseSync) {
    this.database = database;
    this.mappings = new ProviderAccountMappingStore(database);
  }

  list(input: ProviderStagedTransactionsInput): ProviderStagedTransactionsPage {
    this.database.exec("SAVEPOINT provider_staged_transactions_read");
    try {
      const result = this.listInternal(input);
      this.database.exec("RELEASE SAVEPOINT provider_staged_transactions_read");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK TO SAVEPOINT provider_staged_transactions_read");
      this.database.exec("RELEASE SAVEPOINT provider_staged_transactions_read");
      throw error;
    }
  }

  private listInternal(input: ProviderStagedTransactionsInput): ProviderStagedTransactionsPage {
    const value = scope(input);
    const size = pageSize(input.pageSize);
    const search = replacementQuery(input.replacementQuery);
    const after = cursor(input.cursor);
    if (after) assertSameScope(value, after);
    const account = this.database
      .prepare(
        `SELECT 1 AS present FROM provider_account_observations
         WHERE household_id=? AND connection_id=? AND provider_connection_id=? AND provider_account_id=? LIMIT 1`,
      )
      .get(
        value.householdId,
        value.localConnectionId,
        value.providerConnectionId,
        value.providerAccountId,
      );
    if (!account)
      throw new ProviderStagedTransactionsAccountNotFoundError(
        "Provider account was not found in staged observations.",
      );
    const latest = this.database
      .prepare(
        `SELECT snapshot_id FROM provider_observation_snapshots
         WHERE household_id=? AND connection_id=?
         ORDER BY observed_at DESC, snapshot_id DESC LIMIT 1`,
      )
      .get(value.householdId, value.localConnectionId) as { snapshot_id: string } | undefined;
    if (!latest)
      throw new ProviderStagedTransactionsAccountNotFoundError(
        "Provider account was not found in staged observations.",
      );
    const snapshotId = latest.snapshot_id;
    if (input.snapshotId !== undefined) {
      const requested = id(input.snapshotId, "Snapshot id", 128);
      const exists = this.database
        .prepare(
          "SELECT 1 AS present FROM provider_observation_snapshots WHERE household_id=? AND connection_id=? AND snapshot_id=?",
        )
        .get(value.householdId, value.localConnectionId, requested);
      if (!exists)
        throw new ProviderStagedTransactionsSnapshotNotFoundError(
          "Provider observation snapshot was not found.",
        );
      if (requested !== snapshotId)
        throw new ProviderStagedTransactionsConflictError(
          "Requested snapshot is no longer current; restart the review.",
        );
    }
    const mapping = this.mappings.getCurrent(
      value.householdId,
      value.localConnectionId,
      value.providerConnectionId,
      value.providerAccountId,
    );
    const mappingRevision = mapping?.revision ?? null;
    if (after) assertCurrent(snapshotId, mappingRevision, after);
    const afterClause = after ? " AND t.provider_transaction_id > ?" : "";
    const rows = this.database
      .prepare(
        `SELECT t.provider_connection_id,t.provider_account_id,t.provider_transaction_id,
                t.revision,t.snapshot_id,t.payload_json,
                (SELECT p.source_id FROM provider_ledger_import_provenance p
                 WHERE p.household_id=t.household_id AND p.local_connection_id=t.connection_id
                   AND p.provider_connection_id=t.provider_connection_id
                   AND p.provider_account_id=t.provider_account_id
                   AND p.provider_transaction_id=t.provider_transaction_id
                   AND p.observation_revision=t.revision) AS imported_source_id
         FROM provider_transaction_observations t
         JOIN (
           SELECT provider_transaction_id,MAX(revision) AS revision
           FROM provider_transaction_observations
           WHERE household_id=? AND connection_id=? AND provider_connection_id=? AND provider_account_id=?
           GROUP BY provider_transaction_id
         ) latest ON latest.provider_transaction_id=t.provider_transaction_id AND latest.revision=t.revision
         WHERE t.household_id=? AND t.connection_id=? AND t.provider_connection_id=? AND t.provider_account_id=?${afterClause}
         ORDER BY t.provider_transaction_id
         LIMIT ?`,
      )
      .all(
        ...[
          value.householdId,
          value.localConnectionId,
          value.providerConnectionId,
          value.providerAccountId,
          value.householdId,
          value.localConnectionId,
          value.providerConnectionId,
          value.providerAccountId,
          ...(after ? [after.lastTransactionId] : []),
          size + 1,
        ],
      ) as Record<string, unknown>[];
    const filtered = rows;
    const hasMore = filtered.length > size;
    const pageRows = filtered.slice(0, size);
    const priorRows = this.database
      .prepare(
        `SELECT p.provider_transaction_id,p.observation_revision,p.source_id,
                s.posting_status,s.account_id
         FROM provider_ledger_import_provenance p
         JOIN ledger_source_observations s
         ON s.household_id=p.household_id AND s.source_id=p.source_id
         WHERE p.household_id=? AND p.local_connection_id=?
           AND p.provider_connection_id=? AND p.provider_account_id=?
           AND NOT EXISTS (
             SELECT 1 FROM ledger_source_observations newer
             WHERE newer.household_id=s.household_id AND newer.supersedes_source_id=s.source_id
           )
         ORDER BY p.provider_transaction_id,p.observation_revision,p.source_id`,
      )
      .all(
        value.householdId,
        value.localConnectionId,
        value.providerConnectionId,
        value.providerAccountId,
      ) as Record<string, unknown>[];
    const priorByTransaction = new Map<string, ProviderPriorImportedSource[]>();
    for (const prior of priorRows) {
      const list = priorByTransaction.get(String(prior.provider_transaction_id)) ?? [];
      list.push({
        sourceId: String(prior.source_id),
        revision: Number(prior.observation_revision),
        postingStatus: String(prior.posting_status) as "pending" | "posted",
        ledgerAccountId: String(prior.account_id),
      });
      priorByTransaction.set(String(prior.provider_transaction_id), list);
    }
    let replacementCandidates: ProviderReplacementCandidate[] | undefined =
      search === undefined ? undefined : [];
    let replacementCandidatesTruncated = false;
    if (search !== undefined && mapping) {
      const candidateRows = this.database
        .prepare(
          `SELECT s.source_id,s.posted_at,s.amount_minor,s.currency,s.classification,s.posting_status,
                  p.provider_transaction_id,json_extract(t.payload_json,'$.description') AS description
           FROM provider_ledger_import_provenance p
           JOIN ledger_source_observations s ON s.household_id=p.household_id AND s.source_id=p.source_id
           JOIN provider_transaction_observations t
             ON t.household_id=p.household_id AND t.connection_id=p.local_connection_id
             AND t.provider_connection_id=p.provider_connection_id AND t.provider_account_id=p.provider_account_id
             AND t.provider_transaction_id=p.provider_transaction_id AND t.revision=p.observation_revision
           WHERE p.household_id=? AND p.local_connection_id=? AND p.provider_connection_id=?
             AND p.provider_account_id=? AND s.account_id=? AND s.currency=?
             AND NOT EXISTS (SELECT 1 FROM ledger_source_observations newer
               WHERE newer.household_id=s.household_id AND newer.supersedes_source_id=s.source_id)
             AND NOT EXISTS (SELECT 1 FROM ledger_reconciliation_pairs pair
               WHERE pair.household_id=s.household_id
               AND (pair.debit_source_id=s.source_id OR pair.credit_source_id=s.source_id))
             AND ( ?='' OR instr(lower(COALESCE(json_extract(t.payload_json,'$.description'),'')),lower(?))>0
                   OR instr(s.posted_at,?)>0 )
           ORDER BY s.posted_at DESC,s.source_id DESC LIMIT 51`,
        )
        .all(
          value.householdId,
          value.localConnectionId,
          value.providerConnectionId,
          value.providerAccountId,
          mapping.ledgerAccountId,
          mapping.currency,
          search,
          search,
          search,
        ) as Record<string, unknown>[];
      replacementCandidatesTruncated = candidateRows.length > 50;
      replacementCandidates = candidateRows.slice(0, 50).map((row) => ({
        sourceId: String(row.source_id),
        providerTransactionId: String(row.provider_transaction_id),
        description: String(row.description ?? ""),
        postedAt: String(row.posted_at),
        amount: { currency: String(row.currency), minor: String(row.amount_minor) },
        classification: String(
          row.classification,
        ) as ProviderReplacementCandidate["classification"],
        postingStatus: String(row.posting_status) as "pending" | "posted",
      }));
    }
    return {
      transactions: pageRows.map((row) => {
        const currentRevision = Number(row.revision);
        const prior = (priorByTransaction.get(String(row.provider_transaction_id)) ?? []).filter(
          (source) => source.revision !== currentRevision,
        );
        const stagedTransaction = transaction(row, mapping, prior, false);
        const isNewPostedSource =
          stagedTransaction.importedSourceId === null &&
          !stagedTransaction.pending &&
          prior.length === 0;
        const matchReviewRequired =
          isNewPostedSource &&
          mapping !== null &&
          hasActiveProviderReplacementCandidate(this.database, {
            ...value,
            ledgerAccountId: mapping.ledgerAccountId,
            currency: mapping.currency,
            providerTransactionId: String(row.provider_transaction_id),
          });
        return matchReviewRequired
          ? { ...stagedTransaction, matchReviewRequired: true }
          : stagedTransaction;
      }),
      snapshotId,
      mappingRevision,
      ...(replacementCandidates === undefined ? {} : { replacementCandidates }),
      replacementCandidatesTruncated,
      nextCursor: hasMore
        ? encodeCursor({
            ...value,
            version: CURSOR_VERSION,
            lastTransactionId: String(pageRows.at(-1)!.provider_transaction_id),
            snapshotId,
            mappingRevision,
          })
        : null,
    };
  }
}
