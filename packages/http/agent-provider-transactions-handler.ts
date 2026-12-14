import { AgentWriteAuthorizationError } from "../security/agent-write-authorization.ts";
import { ProviderTransactionAccessDeniedError } from "../server/provider-transaction-service.ts";
import {
  ProviderLedgerImportConflictError,
  ProviderLedgerImportFenceError,
  ProviderLedgerImportMalformedError,
} from "../storage/provider-ledger-import.ts";
import {
  ProviderStagedTransactionsAccountNotFoundError,
  ProviderStagedTransactionsSnapshotNotFoundError,
  ProviderStagedTransactionsConflictError,
  ProviderStagedTransactionsCursorError,
} from "../storage/provider-staged-transactions.ts";
import { boundJsonRequest, privateResponse } from "./request-boundary.ts";

type Service = Readonly<{
  list(request: { accessToken: string; input: unknown }): unknown | Promise<unknown>;
  commit(request: { accessToken: string; input: unknown }): unknown | Promise<unknown>;
}>;

export function createAgentProviderTransactionsHandler(
  options: Readonly<{
    applicationOrigin: string;
    service: Service;
  }>,
) {
  const configured = new URL(options.applicationOrigin);
  const reject = (status: number, error: string) =>
    privateResponse(Response.json({ error }, { status }));
  return async (request: Request): Promise<Response> => {
    try {
      if (request.method !== "POST") return reject(405, "Method not allowed.");
      if (
        new URL(request.url).host !== configured.host ||
        (request.headers.has("host") && request.headers.get("host") !== configured.host) ||
        (request.headers.has("origin") && request.headers.get("origin") !== configured.origin)
      )
        return reject(403, "Request origin not permitted.");
      const authorization = request.headers.get("authorization");
      if (!authorization || !/^Bearer yca_[A-Za-z0-9_-]{43}$/.test(authorization))
        return reject(401, "Agent credential required.");
      if (
        request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
        "application/json"
      )
        return reject(415, "JSON required.");
      const bounded = await boundJsonRequest(request, 65_536);
      if (bounded instanceof Response) return privateResponse(bounded);
      let body: unknown;
      try {
        body = await bounded.json();
      } catch {
        return reject(400, "Invalid import request.");
      }
      if (!body || typeof body !== "object" || Array.isArray(body))
        return reject(422, "Invalid import request.");
      const value = body as Record<string, unknown>;
      if (
        Object.keys(value).sort().join(",") !== "action,input" ||
        (value.action !== "list" && value.action !== "commit") ||
        !value.input ||
        typeof value.input !== "object" ||
        Array.isArray(value.input)
      )
        return reject(422, "Only list or commit with input is accepted.");
      const input = { accessToken: authorization.slice(7), input: value.input };
      const result = await options.service[value.action](input);
      return privateResponse(Response.json(result));
    } catch (error) {
      if (
        error instanceof AgentWriteAuthorizationError ||
        error instanceof ProviderTransactionAccessDeniedError
      )
        return reject(403, "Agent access denied.");
      if (
        error instanceof ProviderLedgerImportConflictError ||
        error instanceof ProviderLedgerImportFenceError ||
        error instanceof ProviderStagedTransactionsConflictError ||
        error instanceof ProviderStagedTransactionsCursorError
      )
        return reject(
          409,
          "Import evidence changed. Read the current staging and reconcile before retrying.",
        );
      if (
        error instanceof ProviderStagedTransactionsAccountNotFoundError ||
        error instanceof ProviderStagedTransactionsSnapshotNotFoundError
      )
        return reject(404, "Staged provider records were not found.");
      if (
        error instanceof TypeError ||
        error instanceof RangeError ||
        error instanceof ProviderLedgerImportMalformedError
      )
        return reject(422, "The import request is invalid.");
      return reject(
        503,
        "Import service unavailable. Retry unchanged requests with the same request ID.",
      );
    }
  };
}
