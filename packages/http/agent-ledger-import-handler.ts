import {
  DuplicateLedgerPairConflictError,
  DuplicateLedgerSourceConflictError,
  InvalidLedgerReconciliationInputError,
} from "../domain/src/ledger-reconciliation.ts";
import { InvalidLedgerRequestError } from "../domain/src/ledger-validation.ts";
import { AgentCredentialAuthenticationError } from "../security/agent-credential.ts";
import { AgentWriteAuthorizationError } from "../security/agent-write-authorization.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import { LedgerImportRequestConflictError } from "../storage/index.ts";
import { boundJsonRequest, privateResponse } from "./request-boundary.ts";

type Service = Readonly<{
  import(request: { accessToken: string; input: unknown }): unknown | Promise<unknown>;
}>;

const tokenPattern = /^Bearer (yca_[A-Za-z0-9_-]{43})$/;

function response(status: number, error: string): Response {
  return privateResponse(Response.json({ error }, { status }));
}

function failure(error: unknown): Response {
  if (
    error instanceof AccessTokenVerificationError ||
    error instanceof AgentCredentialAuthenticationError
  )
    return response(401, "Agent credential required.");
  if (error instanceof AgentWriteAuthorizationError)
    return response(403, "Agent ledger import access denied.");
  if (
    error instanceof LedgerImportRequestConflictError ||
    error instanceof DuplicateLedgerSourceConflictError ||
    error instanceof DuplicateLedgerPairConflictError
  )
    return response(409, "The ledger import request conflicts with saved records.");
  if (
    error instanceof InvalidLedgerRequestError ||
    error instanceof InvalidLedgerReconciliationInputError ||
    error instanceof TypeError ||
    error instanceof RangeError
  )
    return response(422, "The ledger import request is invalid.");
  return response(
    503,
    "Ledger import unavailable. Retry unchanged requests with the same request ID.",
  );
}

export function createAgentLedgerImportHandler(
  options: Readonly<{
    applicationOrigin: string;
    service: Service;
  }>,
) {
  const configured = new URL(options.applicationOrigin);
  return async function handle(request: Request): Promise<Response> {
    try {
      if (request.method !== "POST") return response(405, "Method not allowed.");
      if (new URL(request.url).host !== configured.host)
        return response(403, "Request origin not permitted.");
      const host = request.headers.get("host");
      if (host && host !== configured.host) return response(403, "Request origin not permitted.");
      const origin = request.headers.get("origin");
      if (origin && origin !== configured.origin)
        return response(403, "Request origin not permitted.");
      const match = tokenPattern.exec(request.headers.get("authorization") ?? "");
      if (!match) return response(401, "Agent credential required.");
      if (
        request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
        "application/json"
      )
        return response(415, "JSON required.");
      const bounded = await boundJsonRequest(request, 65_536);
      if (bounded instanceof Response) return privateResponse(bounded);
      let body: unknown;
      try {
        body = await bounded.json();
      } catch {
        return response(400, "Invalid ledger import request.");
      }
      if (!body || typeof body !== "object" || Array.isArray(body))
        return response(422, "Invalid ledger import request.");
      const input = body as Record<string, unknown>;
      if (
        Object.keys(input).sort().join(",") !== "pairs,requestId,transactions" ||
        !Array.isArray(input.transactions) ||
        !Array.isArray(input.pairs)
      )
        return response(422, "Only requestId, transactions, and pairs are accepted.");
      return privateResponse(
        Response.json(await options.service.import({ accessToken: match[1], input })),
      );
    } catch (error) {
      return failure(error);
    }
  };
}
