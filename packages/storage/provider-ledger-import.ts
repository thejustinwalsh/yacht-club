import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  stageProviderTransaction,
  type StagedProviderTransaction,
} from "../domain/src/provider-staging.ts";
import type { LedgerClassification } from "../domain/src/ledger-reconciliation.ts";
import type { AuditActor, ImportLedgerInput, LedgerImportResult } from "./index.ts";
import { hasActiveProviderReplacementCandidate } from "./provider-replacement-candidates.ts";

/** Migration registered by the storage owner in the next schema migration. */
export const PROVIDER_LEDGER_IMPORT_MIGRATION_SQL = `
CREATE TABLE provider_ledger_import_requests (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (household_id, request_id)
);
CREATE TABLE provider_ledger_import_provenance (
  household_id TEXT NOT NULL,
  local_connection_id TEXT NOT NULL,
  provider_connection_id TEXT NOT NULL,
  provider_account_id TEXT NOT NULL,
  provider_transaction_id TEXT NOT NULL,
  observation_revision INTEGER NOT NULL CHECK (observation_revision > 0),
  source_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  mapping_revision INTEGER NOT NULL CHECK (mapping_revision > 0),
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (household_id, local_connection_id, provider_connection_id, provider_account_id, provider_transaction_id, observation_revision),
  UNIQUE (household_id, source_id),
  FOREIGN KEY (household_id, source_id)
    REFERENCES ledger_source_observations(household_id, source_id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, local_connection_id, snapshot_id)
    REFERENCES provider_observation_snapshots(household_id, connection_id, snapshot_id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, request_id)
    REFERENCES provider_ledger_import_requests(household_id, request_id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, local_connection_id, provider_connection_id, provider_account_id, provider_transaction_id, observation_revision)
    REFERENCES provider_transaction_observations(household_id, connection_id, provider_connection_id, provider_account_id, provider_transaction_id, revision) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, local_connection_id, provider_connection_id, provider_account_id, mapping_revision)
    REFERENCES provider_account_mappings(household_id, local_connection_id, provider_connection_id, provider_account_id, revision) ON DELETE RESTRICT
);
CREATE TRIGGER provider_ledger_import_requests_immutable_update
  BEFORE UPDATE ON provider_ledger_import_requests
  BEGIN SELECT RAISE(ABORT, 'provider ledger import receipts are immutable'); END;
CREATE TRIGGER provider_ledger_import_requests_immutable_delete
  BEFORE DELETE ON provider_ledger_import_requests
  BEGIN SELECT RAISE(ABORT, 'provider ledger import receipts are immutable'); END;
CREATE TRIGGER provider_ledger_import_provenance_immutable_update
  BEFORE UPDATE ON provider_ledger_import_provenance
  BEGIN SELECT RAISE(ABORT, 'provider ledger provenance is immutable'); END;
CREATE TRIGGER provider_ledger_import_provenance_immutable_delete
  BEFORE DELETE ON provider_ledger_import_provenance
  BEGIN SELECT RAISE(ABORT, 'provider ledger provenance is immutable'); END;`;

export type ProviderLedgerImportApproval = Readonly<{
  providerTransactionId: string;
  revision: number;
  classification: Exclude<LedgerClassification, "opening-balance">;
  replacesSourceId?: string;
  confirmedSeparateEntry?: true;
}>;

export type ProviderLedgerImportInput = Readonly<{
  householdId: string;
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
  snapshotId: string;
  mappingRevision: number;
  requestId: string;
  actor: AuditActor;
  approvals: readonly ProviderLedgerImportApproval[];
}>;

export type ProviderLedgerImportResult = Readonly<{
  importedSourceIds: readonly string[];
  createdCount: number;
  replayed: boolean;
}>;

export type ProviderLedgerImportCallback = (input: ImportLedgerInput) => LedgerImportResult;

export class ProviderLedgerImportConflictError extends Error {
  override name = "ProviderLedgerImportConflictError";
}

export class ProviderLedgerImportFenceError extends Error {
  override name = "ProviderLedgerImportFenceError";
}

export class ProviderLedgerImportMalformedError extends Error {
  override name = "ProviderLedgerImportMalformedError";
}

function text(value: unknown, label: string, max = 256): string {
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

function revision(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1)
    throw new TypeError(`${label} is invalid.`);
  return Number(value);
}

function actor(value: unknown): AuditActor {
  if (!value || typeof value !== "object") throw new TypeError("Actor is invalid.");
  const item = value as Record<string, unknown>;
  const keys = Object.keys(item).sort().join(",");
  if (keys !== "issuer,subject" && keys !== "agentId,credentialId,grantId,issuer,subject")
    throw new TypeError("Actor is invalid.");
  const result = {
    issuer: text(item.issuer, "Actor issuer", 512),
    subject: text(item.subject, "Actor subject", 512),
  };
  if (keys === "issuer,subject") return result;
  return {
    ...result,
    agentId: text(item.agentId, "Actor agent id", 128),
    grantId: text(item.grantId, "Actor grant id", 128),
    credentialId: text(item.credentialId, "Actor credential id", 128),
  };
}

function approval(value: unknown): ProviderLedgerImportApproval {
  if (!value || typeof value !== "object") throw new TypeError("Approval is invalid.");
  const item = value as Record<string, unknown>;
  const keys = Object.keys(item).sort();
  if (
    keys.some(
      (key) =>
        ![
          "classification",
          "confirmedSeparateEntry",
          "providerTransactionId",
          "revision",
          "replacesSourceId",
        ].includes(key),
    )
  )
    throw new TypeError("Approval contains unsupported fields.");
  const classification = item.classification;
  if (
    !["purchase", "refund", "income", "paycheck", "transfer", "card-repayment"].includes(
      String(classification),
    )
  )
    throw new TypeError("Approval classification is invalid.");
  const replacesSourceId =
    item.replacesSourceId === undefined
      ? undefined
      : text(item.replacesSourceId, "Replacement source id", 256);
  if (
    (item.confirmedSeparateEntry !== undefined && item.confirmedSeparateEntry !== true) ||
    (item.confirmedSeparateEntry === true && replacesSourceId !== undefined)
  )
    throw new TypeError("Separate-entry confirmation is invalid.");
  return {
    providerTransactionId: text(item.providerTransactionId, "Provider transaction id"),
    revision: revision(item.revision, "Provider revision"),
    classification: classification as ProviderLedgerImportApproval["classification"],
    ...(replacesSourceId === undefined ? {} : { replacesSourceId }),
    ...(item.confirmedSeparateEntry === true ? { confirmedSeparateEntry: true } : {}),
  };
}

function parseInput(value: ProviderLedgerImportInput): ProviderLedgerImportInput {
  if (!value || typeof value !== "object")
    throw new TypeError("Provider ledger import is invalid.");
  const keys = Object.keys(value as object).sort();
  if (
    keys.join(",") !==
    "actor,approvals,householdId,localConnectionId,mappingRevision,providerAccountId,providerConnectionId,requestId,snapshotId"
  )
    throw new TypeError("Provider ledger import contains unsupported fields.");
  if (
    !Array.isArray(value.approvals) ||
    value.approvals.length === 0 ||
    value.approvals.length > 100
  )
    throw new RangeError("Provider ledger import requires between 1 and 100 approvals.");
  const approvals = value.approvals.map(approval);
  if (
    new Set(approvals.map((item) => `${item.providerTransactionId}\u0000${item.revision}`)).size !==
    approvals.length
  )
    throw new TypeError("Provider transaction approvals must be unique.");
  return {
    householdId: text(value.householdId, "Household id", 128),
    localConnectionId: text(value.localConnectionId, "Local connection id", 128),
    providerConnectionId: text(value.providerConnectionId, "Provider connection id"),
    providerAccountId: text(value.providerAccountId, "Provider account id"),
    snapshotId: text(value.snapshotId, "Snapshot id", 128),
    mappingRevision: revision(value.mappingRevision, "Mapping revision"),
    requestId: text(value.requestId, "Request id", 128),
    actor: actor(value.actor),
    approvals,
  };
}

function now(): string {
  return new Date().toISOString();
}

function payloadHash(input: ProviderLedgerImportInput): string {
  // Human receipts retain their historical hash byte-for-byte. Agent credential
  // rotation is replay-safe by binding the receipt to grant identity, not a key.
  const actor =
    input.actor.agentId === undefined
      ? input.actor
      : {
          issuer: input.actor.issuer,
          subject: input.actor.subject,
          agentId: input.actor.agentId,
          grantId: input.actor.grantId,
        };
  return createHash("sha256")
    .update(JSON.stringify({ ...input, actor }))
    .digest("hex");
}

function sourceIdentity(
  input: ProviderLedgerImportInput,
  transactionId: string,
  revisionValue: number,
): string {
  const tuple = JSON.stringify([
    input.localConnectionId,
    input.providerConnectionId,
    input.providerAccountId,
    transactionId,
    revisionValue,
  ]);
  return `provider-source:${createHash("sha256").update(tuple).digest("hex")}`;
}

type ReplacementRow = Readonly<{
  source_id: string;
  account_id: string;
  posting_status: string;
  classification: string;
  amount_minor: string;
  currency: string;
}>;

function replacementSource(
  database: DatabaseSync,
  input: ProviderLedgerImportInput,
  sourceId: string,
): ReplacementRow | undefined {
  const row = database
    .prepare(
      `SELECT s.source_id,s.account_id,s.posting_status,s.classification,s.amount_minor,s.currency
       FROM provider_ledger_import_provenance p
       JOIN ledger_source_observations s
        ON s.household_id=p.household_id AND s.source_id=p.source_id
       WHERE p.household_id=? AND p.local_connection_id=? AND p.provider_connection_id=?
        AND p.provider_account_id=? AND p.source_id=?`,
    )
    .get(
      input.householdId,
      input.localConnectionId,
      input.providerConnectionId,
      input.providerAccountId,
      sourceId,
    ) as ReplacementRow | undefined;
  if (!row) return undefined;
  const superseder = database
    .prepare(
      "SELECT 1 AS present FROM ledger_source_observations WHERE household_id=? AND supersedes_source_id=? LIMIT 1",
    )
    .get(input.householdId, sourceId);
  return superseder ? undefined : row;
}

function validateReplacement(
  source: StagedProviderTransaction,
  replacement: ReplacementRow,
  classification: ProviderLedgerImportApproval["classification"],
  mapping: Readonly<{ ledger_account_id: string; currency: string }>,
): void {
  if (replacement.account_id !== mapping.ledger_account_id)
    throw new ProviderLedgerImportConflictError(
      "Replacement source does not belong to the current mapped ledger account.",
    );
  if (source.pending && replacement.posting_status === "posted")
    throw new ProviderLedgerImportConflictError(
      "A pending provider observation cannot replace a posted source.",
    );
  const priorAmount = BigInt(replacement.amount_minor);
  const nextAmount = BigInt(source.amount.minor);
  if (replacement.currency !== source.amount.currency || replacement.currency !== mapping.currency)
    throw new ProviderLedgerImportConflictError(
      "Replacement source currency does not match the provider mapping.",
    );
  if (replacement.classification !== classification)
    throw new ProviderLedgerImportConflictError("Replacement source classification cannot change.");
  if (priorAmount !== 0n && nextAmount !== 0n && priorAmount < 0n !== nextAmount < 0n)
    throw new ProviderLedgerImportConflictError(
      "Provider replacement cannot reverse the signed movement direction.",
    );
}

function staged(
  row: Record<string, unknown>,
  input: ProviderLedgerImportInput,
  approvalValue: ProviderLedgerImportApproval,
  mappingCurrency: string,
): StagedProviderTransaction {
  let payload: unknown;
  try {
    payload = JSON.parse(String(row.payload_json));
  } catch {
    throw new ProviderLedgerImportMalformedError("Staged transaction payload is invalid.");
  }
  if (!payload || typeof payload !== "object")
    throw new ProviderLedgerImportMalformedError("Staged transaction payload is invalid.");
  const value = payload as Record<string, unknown>;
  if (
    value.id !== approvalValue.providerTransactionId ||
    typeof value.amount !== "string" ||
    typeof value.currency !== "string" ||
    typeof value.description !== "string" ||
    typeof value.pending !== "boolean" ||
    !Number.isSafeInteger(value.posted)
  )
    throw new ProviderLedgerImportMalformedError("Staged transaction payload is incomplete.");
  const date = new Date(Number(value.posted) * 1000).toISOString();
  if (value.currency !== mappingCurrency)
    throw new ProviderLedgerImportConflictError(
      "Provider currency does not match the mapped ledger account.",
    );
  const source = stageProviderTransaction(
    {
      provider: "simplefin",
      providerConnectionId: input.providerConnectionId,
      providerAccountId: input.providerAccountId,
      providerTransactionId: approvalValue.providerTransactionId,
      revision: approvalValue.revision,
      postedAt: date,
      amountMajor: value.amount,
      currency: value.currency,
      pending: value.pending,
      description: value.description,
    },
    undefined,
  );
  const sourceId = sourceIdentity(
    input,
    approvalValue.providerTransactionId,
    approvalValue.revision,
  );
  return approvalValue.replacesSourceId === undefined
    ? { ...source, sourceId }
    : { ...source, sourceId, supersedesSourceId: approvalValue.replacesSourceId };
}

export class ProviderLedgerImportStore {
  private readonly database: DatabaseSync;
  private readonly importLedger: ProviderLedgerImportCallback;

  constructor(database: DatabaseSync, importLedger: ProviderLedgerImportCallback) {
    this.database = database;
    this.importLedger = importLedger;
  }

  commit(rawInput: ProviderLedgerImportInput): ProviderLedgerImportResult {
    const input = parseInput(rawInput);
    const hash = payloadHash(input);
    this.database.exec("SAVEPOINT provider_ledger_import");
    try {
      const prior = this.database
        .prepare(
          "SELECT payload_hash,actor_issuer,actor_subject,result_json FROM provider_ledger_import_requests WHERE household_id=? AND request_id=?",
        )
        .get(input.householdId, input.requestId) as
        | { payload_hash: string; actor_issuer: string; actor_subject: string; result_json: string }
        | undefined;
      if (prior) {
        if (
          prior.payload_hash !== hash ||
          prior.actor_issuer !== input.actor.issuer ||
          prior.actor_subject !== input.actor.subject
        )
          throw new ProviderLedgerImportConflictError(
            "Provider ledger request conflicts with its prior receipt.",
          );
        const result = JSON.parse(prior.result_json) as ProviderLedgerImportResult;
        this.database.exec("RELEASE SAVEPOINT provider_ledger_import");
        return { ...result, replayed: true };
      }
      const connection = this.database
        .prepare("SELECT state FROM provider_connections WHERE household_id=? AND connection_id=?")
        .get(input.householdId, input.localConnectionId) as { state: string } | undefined;
      if (!connection || connection.state !== "connected")
        throw new ProviderLedgerImportFenceError("Provider connection is not connected.");
      const snapshot = this.database
        .prepare(
          "SELECT snapshot_id FROM provider_observation_snapshots WHERE household_id=? AND connection_id=? ORDER BY observed_at DESC,snapshot_id DESC LIMIT 1",
        )
        .get(input.householdId, input.localConnectionId) as { snapshot_id: string } | undefined;
      if (!snapshot || snapshot.snapshot_id !== input.snapshotId)
        throw new ProviderLedgerImportFenceError("Provider snapshot is stale.");
      const mapping = this.database
        .prepare(
          "SELECT revision,ledger_account_id,currency FROM provider_account_mappings WHERE household_id=? AND local_connection_id=? AND provider_connection_id=? AND provider_account_id=? ORDER BY revision DESC LIMIT 1",
        )
        .get(
          input.householdId,
          input.localConnectionId,
          input.providerConnectionId,
          input.providerAccountId,
        ) as { revision: number; ledger_account_id: string; currency: string } | undefined;
      if (!mapping || Number(mapping.revision) !== input.mappingRevision)
        throw new ProviderLedgerImportFenceError("Provider account mapping is stale.");
      const sources: StagedProviderTransaction[] = [];
      const replacedSourceIds = new Set<string>();
      for (const item of input.approvals) {
        const current = this.database
          .prepare(
            `SELECT MAX(revision) AS revision FROM provider_transaction_observations
             WHERE household_id=? AND connection_id=? AND provider_connection_id=?
              AND provider_account_id=? AND provider_transaction_id=?`,
          )
          .get(
            input.householdId,
            input.localConnectionId,
            input.providerConnectionId,
            input.providerAccountId,
            item.providerTransactionId,
          ) as { revision: number | null };
        if (Number(current.revision) !== item.revision)
          throw new ProviderLedgerImportFenceError(
            "Approved provider revision is no longer current.",
          );
        const row = this.database
          .prepare(
            "SELECT payload_json FROM provider_transaction_observations WHERE household_id=? AND connection_id=? AND provider_connection_id=? AND provider_account_id=? AND provider_transaction_id=? AND revision=?",
          )
          .get(
            input.householdId,
            input.localConnectionId,
            input.providerConnectionId,
            input.providerAccountId,
            item.providerTransactionId,
            item.revision,
          ) as Record<string, unknown> | undefined;
        if (!row)
          throw new ProviderLedgerImportFenceError("Approved provider revision is unavailable.");
        const source = staged(row, input, item, mapping.currency);
        const sameRevision = this.database
          .prepare(
            `SELECT request_id FROM provider_ledger_import_provenance
             WHERE household_id=? AND local_connection_id=? AND provider_connection_id=?
              AND provider_account_id=? AND provider_transaction_id=? AND observation_revision=?`,
          )
          .get(
            input.householdId,
            input.localConnectionId,
            input.providerConnectionId,
            input.providerAccountId,
            item.providerTransactionId,
            item.revision,
          ) as { request_id: string } | undefined;
        if (sameRevision && sameRevision.request_id !== input.requestId)
          throw new ProviderLedgerImportConflictError(
            "Provider revision was already imported by another request.",
          );
        const priorRows = this.database
          .prepare(
            `SELECT p.source_id
             FROM provider_ledger_import_provenance p
             JOIN ledger_source_observations s
              ON s.household_id=p.household_id AND s.source_id=p.source_id
             WHERE p.household_id=? AND p.local_connection_id=? AND p.provider_connection_id=?
              AND p.provider_account_id=? AND p.provider_transaction_id=? AND p.observation_revision<?
              AND NOT EXISTS (
                SELECT 1 FROM ledger_source_observations newer
                WHERE newer.household_id=s.household_id AND newer.supersedes_source_id=s.source_id
              )`,
          )
          .all(
            input.householdId,
            input.localConnectionId,
            input.providerConnectionId,
            input.providerAccountId,
            item.providerTransactionId,
            item.revision,
          ) as Record<string, unknown>[];
        if (item.confirmedSeparateEntry === true && (source.pending || priorRows.length > 0))
          throw new ProviderLedgerImportConflictError(
            "Separate-entry confirmation applies only to new posted provider sources.",
          );
        if (
          priorRows.length === 0 &&
          !source.pending &&
          item.replacesSourceId === undefined &&
          item.confirmedSeparateEntry !== true &&
          hasActiveProviderReplacementCandidate(this.database, {
            householdId: input.householdId,
            localConnectionId: input.localConnectionId,
            providerConnectionId: input.providerConnectionId,
            providerAccountId: input.providerAccountId,
            ledgerAccountId: mapping.ledger_account_id,
            currency: mapping.currency,
            providerTransactionId: item.providerTransactionId,
          })
        )
          throw new ProviderLedgerImportConflictError(
            "Confirm this posted provider transaction as separate or select its replacement source.",
          );
        if (priorRows.length > 0) {
          if (source.pending)
            throw new ProviderLedgerImportConflictError(
              "A pending provider transaction revision was already imported.",
            );
          if (item.replacesSourceId === undefined)
            throw new ProviderLedgerImportConflictError(
              "A provider transaction revision requires an explicit replacement source.",
            );
          const replacement = priorRows.find((prior) => prior.source_id === item.replacesSourceId);
          if (!replacement)
            throw new ProviderLedgerImportConflictError(
              "Replacement source is not an active prior import for this provider transaction.",
            );
          const prior = replacementSource(this.database, input, item.replacesSourceId);
          if (!prior)
            throw new ProviderLedgerImportConflictError("Replacement source is no longer active.");
          validateReplacement(source, prior, item.classification, mapping);
        } else if (item.replacesSourceId !== undefined) {
          const replacement = replacementSource(this.database, input, item.replacesSourceId);
          if (!replacement)
            throw new ProviderLedgerImportConflictError(
              "Replacement source does not belong to this provider account or is no longer active.",
            );
          validateReplacement(source, replacement, item.classification, mapping);
        }
        if (item.replacesSourceId !== undefined) {
          if (replacedSourceIds.has(item.replacesSourceId))
            throw new ProviderLedgerImportConflictError(
              "A provider source can be replaced only once per import.",
            );
          replacedSourceIds.add(item.replacesSourceId);
        }
        sources.push(source);
      }
      const transactions = sources.map((source) => ({
        sourceId: source.sourceId,
        accountId: mapping.ledger_account_id,
        postedAt: source.postedAt,
        amount: source.amount,
        status: source.status,
        classification: input.approvals.find(
          (item) =>
            item.providerTransactionId === source.providerTransactionId &&
            item.revision === source.revision,
        )!.classification,
        ...(source.supersedesSourceId ? { supersedesSourceId: source.supersedesSourceId } : {}),
      }));
      const imported = this.importLedger({
        householdId: input.householdId,
        transactions,
        pairs: [],
        actor: input.actor,
        requestId: input.requestId,
      });
      const createdAt = now();
      const result: ProviderLedgerImportResult = {
        importedSourceIds: sources.map((source) => source.sourceId),
        createdCount: imported.created.length,
        replayed: false,
      };
      this.database
        .prepare(
          "INSERT INTO provider_ledger_import_requests(household_id,request_id,payload_hash,actor_issuer,actor_subject,result_json,created_at) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          input.householdId,
          input.requestId,
          hash,
          input.actor.issuer,
          input.actor.subject,
          JSON.stringify(result),
          createdAt,
        );
      for (const source of sources)
        this.database
          .prepare(
            "INSERT INTO provider_ledger_import_provenance(household_id,local_connection_id,provider_connection_id,provider_account_id,provider_transaction_id,observation_revision,source_id,snapshot_id,mapping_revision,request_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
          )
          .run(
            input.householdId,
            input.localConnectionId,
            input.providerConnectionId,
            input.providerAccountId,
            source.providerTransactionId,
            source.revision,
            source.sourceId,
            input.snapshotId,
            input.mappingRevision,
            input.requestId,
            createdAt,
          );
      this.database.exec("RELEASE SAVEPOINT provider_ledger_import");
      return result;
    } catch (error) {
      if (this.database.isTransaction)
        this.database.exec("ROLLBACK TO SAVEPOINT provider_ledger_import");
      if (this.database.isTransaction)
        this.database.exec("RELEASE SAVEPOINT provider_ledger_import");
      throw error;
    }
  }
}
