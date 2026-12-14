import type { AuditActor, StorageDatabase } from "../storage/index.ts";
import type {
  ProviderLedgerImportApproval,
  ProviderLedgerImportResult,
} from "../storage/provider-ledger-import.ts";
import type {
  ProviderStagedTransactionsInput,
  ProviderStagedTransactionsPage,
} from "../storage/provider-staged-transactions.ts";
import {
  AgentWriteAuthorizationError,
  authorizeAgentWrite,
} from "../security/agent-write-authorization.ts";

const cursorPattern = /^[A-Za-z0-9_-]{1,2048}$/;
const classifications = [
  "purchase",
  "refund",
  "income",
  "paycheck",
  "transfer",
  "card-repayment",
] as const;

type Classification = (typeof classifications)[number];
type StoragePort = Pick<
  StorageDatabase,
  | "transaction"
  | "agentCredentials"
  | "agentGrants"
  | "getMembership"
  | "listStagedTransactions"
  | "commitProviderLedgerImport"
>;

export type AgentProviderTransactionListRequest = Readonly<{
  accessToken: string;
  input: unknown;
}>;

export type AgentProviderTransactionCommitRequest = Readonly<{
  accessToken: string;
  input: unknown;
}>;

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${label} is invalid.`);
  return value as Record<string, unknown>;
}

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
  label: string,
): void {
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(value);
  if (keys.some((key) => !allowed.has(key)) || required.some((key) => !Object.hasOwn(value, key)))
    throw new TypeError(`${label} contains unsupported fields.`);
}

function text(value: unknown, label: string, pattern: RegExp, max: number): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    Array.from(value).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    ) ||
    !pattern.test(value)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function boundedText(value: unknown, label: string, max: number): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    Array.from(value).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function replacementQuery(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 120 ||
    Array.from(value).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    throw new TypeError("Replacement query is invalid.");
  return value;
}

function listInput(value: unknown, householdId: string): ProviderStagedTransactionsInput {
  const input = record(value, "Provider transaction list input");
  exactKeys(
    input,
    ["localConnectionId", "providerConnectionId", "providerAccountId"],
    ["snapshotId", "cursor", "pageSize", "replacementQuery"],
    "Provider transaction list input",
  );
  const localConnectionId = boundedText(input.localConnectionId, "Local connection id", 128);
  const providerConnectionId = boundedText(
    input.providerConnectionId,
    "Provider connection id",
    256,
  );
  const providerAccountId = boundedText(input.providerAccountId, "Provider account id", 256);
  const snapshotId =
    input.snapshotId === undefined ? undefined : boundedText(input.snapshotId, "Snapshot id", 128);
  const cursor =
    input.cursor === undefined ? undefined : text(input.cursor, "Cursor", cursorPattern, 2048);
  const pageSizeValue = input.pageSize;
  let pageSize: number | undefined;
  if (
    pageSizeValue !== undefined &&
    (typeof pageSizeValue !== "number" ||
      !Number.isSafeInteger(pageSizeValue) ||
      pageSizeValue < 1 ||
      pageSizeValue > 100)
  )
    throw new RangeError("Page size must be between 1 and 100.");
  if (pageSizeValue !== undefined) pageSize = pageSizeValue;
  const query =
    input.replacementQuery === undefined ? undefined : replacementQuery(input.replacementQuery);
  return {
    householdId,
    localConnectionId,
    providerConnectionId,
    providerAccountId,
    ...(snapshotId === undefined ? {} : { snapshotId }),
    ...(cursor === undefined ? {} : { cursor }),
    ...(pageSize === undefined ? {} : { pageSize }),
    ...(query === undefined ? {} : { replacementQuery: query }),
  };
}

function approval(value: unknown): ProviderLedgerImportApproval {
  const input = record(value, "Provider transaction approval");
  exactKeys(
    input,
    ["providerTransactionId", "revision", "classification"],
    ["replacesSourceId", "confirmedSeparateEntry"],
    "Provider transaction approval",
  );
  const providerTransactionId = boundedText(
    input.providerTransactionId,
    "Provider transaction id",
    256,
  );
  if (!Number.isSafeInteger(input.revision) || Number(input.revision) < 1)
    throw new TypeError("Provider revision is invalid.");
  if (!classifications.includes(input.classification as Classification))
    throw new TypeError("Provider transaction classification is invalid.");
  const replacesSourceId =
    input.replacesSourceId === undefined
      ? undefined
      : boundedText(input.replacesSourceId, "Replacement source id", 256);
  if (
    (input.confirmedSeparateEntry !== undefined && input.confirmedSeparateEntry !== true) ||
    (input.confirmedSeparateEntry === true && replacesSourceId !== undefined)
  )
    throw new TypeError("Separate-entry confirmation is invalid.");
  return {
    providerTransactionId,
    revision: Number(input.revision),
    classification: input.classification as Classification,
    ...(replacesSourceId === undefined ? {} : { replacesSourceId }),
    ...(input.confirmedSeparateEntry === true ? { confirmedSeparateEntry: true } : {}),
  };
}

function commitInput(value: unknown, householdId: string) {
  const input = record(value, "Provider transaction commit input");
  exactKeys(
    input,
    [
      "localConnectionId",
      "providerConnectionId",
      "providerAccountId",
      "snapshotId",
      "mappingRevision",
      "requestId",
      "approvals",
    ],
    [],
    "Provider transaction commit input",
  );
  const localConnectionId = boundedText(input.localConnectionId, "Local connection id", 128);
  const providerConnectionId = boundedText(
    input.providerConnectionId,
    "Provider connection id",
    256,
  );
  const providerAccountId = boundedText(input.providerAccountId, "Provider account id", 256);
  const snapshotId = boundedText(input.snapshotId, "Snapshot id", 128);
  const requestId = boundedText(input.requestId, "Request id", 128);
  if (!Number.isSafeInteger(input.mappingRevision) || Number(input.mappingRevision) < 1)
    throw new TypeError("Mapping revision is invalid.");
  if (
    !Array.isArray(input.approvals) ||
    input.approvals.length === 0 ||
    input.approvals.length > 100
  )
    throw new RangeError("Approvals must contain between 1 and 100 items.");
  const approvals = input.approvals.map(approval);
  const keys = approvals.map((item) => `${item.providerTransactionId}\u0000${item.revision}`);
  if (new Set(keys).size !== keys.length)
    throw new TypeError("Provider transaction approvals must be unique.");
  return {
    householdId,
    localConnectionId,
    providerConnectionId,
    providerAccountId,
    snapshotId,
    mappingRevision: Number(input.mappingRevision),
    requestId,
    approvals,
  };
}

function auditActor(authorization: ReturnType<typeof authorizeAgentWrite>): AuditActor {
  return {
    ...authorization.identity,
    agentId: authorization.agentId,
    grantId: authorization.grantId,
    credentialId: authorization.credentialId,
  };
}

export function createAgentProviderTransactionService(
  options: Readonly<{
    storage: StoragePort;
    householdId: string;
    now?: () => Date;
  }>,
) {
  const now = options.now ?? (() => new Date());
  const authorize = (token: string, capability: "read" | "import:write") => {
    const authorization = authorizeAgentWrite({
      token,
      householdId: options.householdId,
      capability,
      now: now(),
      lookups: {
        getByDigest: (digest) => options.storage.agentCredentials().getByDigest(digest),
        getGrant: (id) => options.storage.agentGrants().get(id),
        getMembership: (input) => options.storage.getMembership(input),
      },
    });
    if (authorization.role !== "owner") throw new AgentWriteAuthorizationError();
    return authorization;
  };

  return Object.freeze({
    list(request: AgentProviderTransactionListRequest): ProviderStagedTransactionsPage {
      const input = listInput(request.input, options.householdId);
      return options.storage.transaction(() => {
        authorize(request.accessToken, "read");
        return options.storage.listStagedTransactions(input);
      });
    },
    commit(request: AgentProviderTransactionCommitRequest): ProviderLedgerImportResult {
      const input = commitInput(request.input, options.householdId);
      return options.storage.transaction(() => {
        const authorization = authorize(request.accessToken, "import:write");
        return options.storage.commitProviderLedgerImport(input, auditActor(authorization));
      });
    },
  });
}
