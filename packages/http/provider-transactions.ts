import {
  ProviderLedgerImportConflictError,
  ProviderLedgerImportFenceError,
  ProviderLedgerImportMalformedError,
} from "../storage/provider-ledger-import.ts";
import {
  ProviderStagedTransactionsAccountNotFoundError,
  ProviderStagedTransactionsConflictError,
  ProviderStagedTransactionsCursorError,
  ProviderStagedTransactionsMalformedError,
  ProviderStagedTransactionsSnapshotNotFoundError,
} from "../storage/provider-staged-transactions.ts";
import {
  ProviderTransactionAccessDeniedError,
  type ProviderTransactionApproval,
  type createProviderTransactionService,
} from "../server/provider-transaction-service.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";

type Deps = Readonly<{
  service: ReturnType<typeof createProviderTransactionService>;
  householdId: string;
  applicationOrigin: string;
}>;

const classifications = new Set([
  "purchase",
  "refund",
  "income",
  "paycheck",
  "transfer",
  "card-repayment",
]);

const reject = (status: number, error: string) => Response.json({ error }, { status });

function boundedId(value: unknown, label: string, max = 256): string | null {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    return null;
  return value;
}

function safePage(page: Awaited<ReturnType<Deps["service"]["listStagedTransactions"]>>) {
  return {
    snapshotId: page.snapshotId,
    mappingRevision: page.mappingRevision,
    nextCursor: page.nextCursor,
    transactions: page.transactions.map((transaction) => ({
      providerConnectionId: transaction.providerConnectionId,
      providerAccountId: transaction.providerAccountId,
      providerTransactionId: transaction.providerTransactionId,
      revision: transaction.revision,
      sourceSnapshotId: transaction.sourceSnapshotId,
      amount: transaction.amount,
      currency: transaction.currency,
      description: transaction.description,
      postedAt: transaction.postedAt,
      pending: transaction.pending,
      mappingRevision: transaction.mappingRevision,
      ledgerAccountId: transaction.ledgerAccountId,
      importedSourceId: transaction.importedSourceId,
      priorImportedSources: transaction.priorImportedSources,
      matchReviewRequired: transaction.matchReviewRequired,
    })),
    ...(page.replacementCandidates === undefined
      ? {}
      : {
          replacementCandidates: page.replacementCandidates.map((candidate) => ({
            sourceId: candidate.sourceId,
            providerTransactionId: candidate.providerTransactionId,
            description: candidate.description,
            postedAt: candidate.postedAt,
            amount: { currency: candidate.amount.currency, minor: candidate.amount.minor },
            classification: candidate.classification,
            postingStatus: candidate.postingStatus,
          })),
        }),
    replacementCandidatesTruncated: page.replacementCandidatesTruncated,
  };
}

function sameOrigin(request: Request, applicationOrigin: string): boolean {
  const origin = request.headers.get("origin");
  return (
    !(origin && origin !== applicationOrigin) &&
    request.headers.get("sec-fetch-site") !== "cross-site"
  );
}

function failure(error: unknown): Response {
  if (error instanceof AccessTokenVerificationError) return reject(401, "Sign in to continue.");
  if (error instanceof ProviderTransactionAccessDeniedError)
    return reject(403, "Household owner access is required.");
  if (
    error instanceof ProviderStagedTransactionsAccountNotFoundError ||
    error instanceof ProviderStagedTransactionsSnapshotNotFoundError
  )
    return reject(404, "Provider transaction staging was not found.");
  if (
    error instanceof ProviderStagedTransactionsConflictError ||
    error instanceof ProviderStagedTransactionsCursorError ||
    error instanceof ProviderLedgerImportConflictError ||
    error instanceof ProviderLedgerImportFenceError
  )
    return reject(409, "Provider transaction review is stale. Refresh and try again.");
  if (
    error instanceof TypeError ||
    error instanceof RangeError ||
    error instanceof ProviderLedgerImportMalformedError
  )
    return reject(422, "The provider transaction request is invalid.");
  if (error instanceof ProviderStagedTransactionsMalformedError)
    return reject(500, "Provider transaction staging could not be read.");
  return reject(500, "The provider transaction request failed.");
}

function query(request: Request):
  | {
      localConnectionId: string;
      providerConnectionId: string;
      providerAccountId: string;
      snapshotId?: string;
      cursor?: string;
      pageSize?: number;
      replacementQuery?: string;
    }
  | Response {
  const url = new URL(request.url);
  const allowed = new Set([
    "localConnectionId",
    "providerConnectionId",
    "providerAccountId",
    "snapshotId",
    "cursor",
    "pageSize",
    "replacementQuery",
  ]);
  if (
    url.searchParams.size < 3 ||
    url.searchParams.size > allowed.size ||
    new Set(url.searchParams.keys()).size !== url.searchParams.size ||
    [...url.searchParams.keys()].some((key) => !allowed.has(key))
  )
    return reject(422, "The provider transaction query is invalid.");
  const localConnectionId = boundedId(
    url.searchParams.get("localConnectionId"),
    "localConnectionId",
    128,
  );
  const providerConnectionId = boundedId(
    url.searchParams.get("providerConnectionId"),
    "providerConnectionId",
  );
  const providerAccountId = boundedId(
    url.searchParams.get("providerAccountId"),
    "providerAccountId",
  );
  if (!localConnectionId || !providerConnectionId || !providerAccountId)
    return reject(422, "Provider transaction identifiers are invalid.");
  const snapshotValue = url.searchParams.get("snapshotId");
  const cursorValue = url.searchParams.get("cursor");
  const pageValue = url.searchParams.get("pageSize");
  const replacementSearch = url.searchParams.get("replacementQuery");
  if (replacementSearch !== null && replacementSearch.length > 120)
    return reject(422, "replacementQuery is invalid.");
  if (snapshotValue !== null && !boundedId(snapshotValue, "snapshotId", 128))
    return reject(422, "snapshotId is invalid.");
  if (cursorValue !== null && (!/^[A-Za-z0-9_-]+$/.test(cursorValue) || cursorValue.length > 2048))
    return reject(422, "cursor is invalid.");
  let pageSize: number | undefined;
  if (pageValue !== null) {
    pageSize = Number(pageValue);
    if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100)
      return reject(422, "pageSize is invalid.");
  }
  return {
    localConnectionId,
    providerConnectionId,
    providerAccountId,
    ...(snapshotValue === null ? {} : { snapshotId: snapshotValue }),
    ...(cursorValue === null ? {} : { cursor: cursorValue }),
    ...(pageSize === undefined ? {} : { pageSize }),
    ...(replacementSearch === null ? {} : { replacementQuery: replacementSearch }),
  };
}

function parseApproval(value: unknown): ProviderTransactionApproval | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const keys = Object.keys(item);
  if (
    keys.some(
      (key) =>
        ![
          "providerTransactionId",
          "revision",
          "classification",
          "replacesSourceId",
          "confirmedSeparateEntry",
        ].includes(key),
    ) ||
    !Object.hasOwn(item, "providerTransactionId") ||
    !Object.hasOwn(item, "revision") ||
    !Object.hasOwn(item, "classification")
  )
    return null;
  const providerTransactionId = boundedId(item.providerTransactionId, "providerTransactionId");
  const replacesSourceId =
    item.replacesSourceId === undefined
      ? undefined
      : boundedId(item.replacesSourceId, "replacesSourceId");
  if (
    (item.confirmedSeparateEntry !== undefined && item.confirmedSeparateEntry !== true) ||
    (item.confirmedSeparateEntry === true && replacesSourceId !== undefined)
  )
    return null;
  if (
    !providerTransactionId ||
    (item.replacesSourceId !== undefined && !replacesSourceId) ||
    !Number.isSafeInteger(item.revision) ||
    Number(item.revision) < 1 ||
    typeof item.classification !== "string" ||
    !classifications.has(item.classification)
  )
    return null;
  return {
    providerTransactionId,
    revision: Number(item.revision),
    classification: item.classification as ProviderTransactionApproval["classification"],
    ...(typeof replacesSourceId === "string" ? { replacesSourceId } : {}),
    ...(item.confirmedSeparateEntry === true ? { confirmedSeparateEntry: true } : {}),
  };
}

export function createProviderTransactionsApi(deps: Deps) {
  async function list(request: Request): Promise<Response> {
    try {
      if (request.method !== "GET") return reject(405, "Method not allowed.");
      if (!sameOrigin(request, deps.applicationOrigin))
        return reject(403, "Request origin not permitted.");
      const parsed = query(request);
      if (parsed instanceof Response) return parsed;
      const accessToken = accessTokenFromRequest(request);
      if (!accessToken) return reject(401, "Sign in to continue.");
      return Response.json(
        safePage(
          await deps.service.listStagedTransactions({
            accessToken,
            householdId: deps.householdId,
            ...parsed,
          }),
        ),
      );
    } catch (error) {
      return failure(error);
    }
  }

  async function commit(request: Request): Promise<Response> {
    try {
      const rejected = validateBrowserRequest(request, deps.applicationOrigin);
      if (rejected) return rejected;
      const accessToken = accessTokenFromRequest(request);
      if (!accessToken) return reject(401, "Sign in to continue.");
      const bounded = await boundJsonRequest(request, 65536);
      if (bounded instanceof Response) return bounded;
      let value: unknown;
      try {
        value = await bounded.json();
      } catch {
        return reject(422, "Malformed JSON.");
      }
      const keys = [
        "localConnectionId",
        "providerConnectionId",
        "providerAccountId",
        "snapshotId",
        "mappingRevision",
        "requestId",
        "approvals",
      ];
      if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        Object.keys(value).length !== keys.length ||
        keys.some((key) => !Object.hasOwn(value, key))
      )
        return reject(422, "Only provider transaction approval fields are required.");
      const input = value as Record<string, unknown>;
      const localConnectionId = boundedId(input.localConnectionId, "localConnectionId", 128);
      const providerConnectionId = boundedId(input.providerConnectionId, "providerConnectionId");
      const providerAccountId = boundedId(input.providerAccountId, "providerAccountId");
      const snapshotId = boundedId(input.snapshotId, "snapshotId", 128);
      const requestId = boundedId(input.requestId, "requestId", 128);
      if (
        !localConnectionId ||
        !providerConnectionId ||
        !providerAccountId ||
        !snapshotId ||
        !requestId
      )
        return reject(422, "Provider transaction identifiers are invalid.");
      if (!Number.isSafeInteger(input.mappingRevision) || Number(input.mappingRevision) < 1)
        return reject(422, "mappingRevision is invalid.");
      if (
        !Array.isArray(input.approvals) ||
        input.approvals.length === 0 ||
        input.approvals.length > 100
      )
        return reject(422, "approvals must contain between 1 and 100 items.");
      const approvals = input.approvals.map(parseApproval);
      if (approvals.some((approval) => approval === null))
        return reject(422, "Provider transaction approvals are invalid.");
      const result = await deps.service.commitProviderLedgerImport({
        accessToken,
        householdId: deps.householdId,
        localConnectionId,
        providerConnectionId,
        providerAccountId,
        snapshotId,
        mappingRevision: Number(input.mappingRevision),
        requestId,
        approvals: approvals as NonNullable<(typeof approvals)[number]>[],
      });
      return Response.json(result, { status: result.replayed ? 200 : 201 });
    } catch (error) {
      return failure(error);
    }
  }

  return {
    list: async (request: Request) => privateResponse(await list(request)),
    commit: async (request: Request) => privateResponse(await commit(request)),
  };
}
