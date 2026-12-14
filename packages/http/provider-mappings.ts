import {
  ProviderAccountMappingConflictError,
  ProviderAccountMappingRevisionConflictError,
  ProviderAccountMappingSourceConflictError,
  type ProviderAccountMapping,
} from "../storage/provider-account-mappings.ts";
import {
  ProviderMappingAccessDeniedError,
  ProviderMappingAccountNotFoundError,
  ProviderMappingConnectionError,
  ProviderMappingSnapshotConflictError,
  type createProviderMappingService,
} from "../server/provider-mapping-service.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";

type Deps = Readonly<{
  service: ReturnType<typeof createProviderMappingService>;
  householdId: string;
  applicationOrigin: string;
}>;

const reject = (status: number, error: string) => Response.json({ error }, { status });
const boundedId = (value: unknown, label: string, max = 128): string | null => {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    return null;
  return value;
};

function safeMapping(mapping: ProviderAccountMapping) {
  return {
    householdId: mapping.householdId,
    localConnectionId: mapping.localConnectionId,
    providerConnectionId: mapping.providerConnectionId,
    providerAccountId: mapping.providerAccountId,
    revision: mapping.revision,
    ledgerAccountId: mapping.ledgerAccountId,
    currency: mapping.currency,
    sourceSnapshotId: mapping.sourceSnapshotId,
    observedAt: mapping.observedAt,
    mappedAt: mapping.mappedAt,
    requestId: mapping.requestId,
    ...(mapping.supersedesRevision === undefined
      ? {}
      : { supersedesRevision: mapping.supersedesRevision }),
  };
}

function safeStatus(status: Awaited<ReturnType<Deps["service"]["listStaged"]>>) {
  return {
    householdId: status.householdId,
    localConnectionId: status.localConnectionId,
    connectionState: status.connectionState,
    latestSnapshotId: status.latestSnapshotId,
    latestObservedAt: status.latestObservedAt,
    sync: status.sync,
    errors: status.errors.map((error) => ({
      code: error.code,
      ...(error.accountId === undefined ? {} : { accountId: error.accountId }),
    })),
    accounts: status.accounts.map((account) => ({
      providerConnectionId: account.providerConnectionId,
      providerAccountId: account.providerAccountId,
      name: account.name,
      currency: account.currency,
      balance: account.balance,
      ...(account.availableBalance === undefined
        ? {}
        : { availableBalance: account.availableBalance }),
      balanceDate: account.balanceDate,
      snapshotId: account.snapshotId,
      observedAt: account.observedAt,
      mapping: account.mapping ? safeMapping(account.mapping) : null,
    })),
  };
}

function failure(error: unknown) {
  if (error instanceof AccessTokenVerificationError) return reject(401, "Sign in to continue.");
  if (error instanceof ProviderMappingAccessDeniedError)
    return reject(403, "Household owner access is required.");
  if (error instanceof ProviderMappingAccountNotFoundError)
    return reject(404, "Provider account not found in the staged snapshot.");
  if (error instanceof ProviderMappingConnectionError)
    return reject(409, "The provider connection is not available for mapping.");
  if (
    error instanceof ProviderMappingSnapshotConflictError ||
    error instanceof ProviderAccountMappingSourceConflictError
  )
    return reject(409, "Review the latest staged provider snapshot before mapping.");
  if (error instanceof ProviderAccountMappingRevisionConflictError)
    return reject(409, "The provider account mapping changed. Review it and try again.");
  if (error instanceof ProviderAccountMappingConflictError)
    return reject(409, "This mapping request conflicts with an existing request.");
  if (error instanceof TypeError || error instanceof RangeError)
    return reject(422, "The provider mapping request is invalid.");
  return reject(500, "The provider mapping request failed.");
}

function sameOrigin(request: Request, applicationOrigin: string): boolean {
  const origin = request.headers.get("origin");
  return (
    !(origin && origin !== applicationOrigin) &&
    request.headers.get("sec-fetch-site") !== "cross-site"
  );
}

export function createProviderMappingsApi(deps: Deps) {
  async function list(request: Request): Promise<Response> {
    try {
      if (request.method !== "GET") return reject(405, "Method not allowed.");
      if (!sameOrigin(request, deps.applicationOrigin))
        return reject(403, "Request origin not permitted.");
      const url = new URL(request.url);
      if (url.searchParams.size !== 1 || !url.searchParams.has("localConnectionId"))
        return reject(422, "Only localConnectionId is required.");
      const localConnectionId = boundedId(
        url.searchParams.get("localConnectionId"),
        "localConnectionId",
      );
      if (!localConnectionId) return reject(422, "localConnectionId is invalid.");
      const accessToken = accessTokenFromRequest(request);
      if (!accessToken) return reject(401, "Sign in to continue.");
      return Response.json(
        safeStatus(
          await deps.service.listStaged({
            accessToken,
            householdId: deps.householdId,
            localConnectionId,
          }),
        ),
      );
    } catch (error) {
      return failure(error);
    }
  }

  async function save(request: Request): Promise<Response> {
    try {
      const rejected = validateBrowserRequest(request, deps.applicationOrigin);
      if (rejected) return rejected;
      const accessToken = accessTokenFromRequest(request);
      if (!accessToken) return reject(401, "Sign in to continue.");
      const bounded = await boundJsonRequest(request, 16384);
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
        "ledgerAccountId",
        "expectedRevision",
        "requestId",
      ];
      if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        Object.keys(value).length !== keys.length ||
        keys.some((key) => !Object.hasOwn(value, key))
      )
        return reject(422, "Only provider mapping fields are required.");
      const input = value as Record<string, unknown>;
      const maxLengths: Record<string, number> = {
        localConnectionId: 128,
        providerConnectionId: 256,
        providerAccountId: 256,
        snapshotId: 128,
        ledgerAccountId: 128,
        requestId: 128,
      };
      const ids = Object.fromEntries(
        keys
          .filter((key) => key !== "expectedRevision")
          .map((key) => [key, boundedId(input[key], key, maxLengths[key])]),
      );
      if (Object.values(ids).some((id) => id === null))
        return reject(422, "Provider mapping identifiers are invalid.");
      if (!Number.isSafeInteger(input.expectedRevision) || Number(input.expectedRevision) < 0)
        return reject(422, "expectedRevision is invalid.");
      const result = await deps.service.save({
        accessToken,
        householdId: deps.householdId,
        localConnectionId: ids.localConnectionId!,
        providerConnectionId: ids.providerConnectionId!,
        providerAccountId: ids.providerAccountId!,
        snapshotId: ids.snapshotId!,
        ledgerAccountId: ids.ledgerAccountId!,
        expectedRevision: input.expectedRevision as number,
        requestId: ids.requestId!,
      });
      return Response.json(
        { ...safeMapping(result.mapping), replayed: result.replayed },
        { status: result.replayed ? 200 : 201 },
      );
    } catch (error) {
      return failure(error);
    }
  }
  return {
    list: async (request: Request) => privateResponse(await list(request)),
    save: async (request: Request) => privateResponse(await save(request)),
  };
}
