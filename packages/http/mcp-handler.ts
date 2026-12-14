import {
  createMcpHandler,
  OAuthError,
  OAuthErrorCode,
  requireBearerAuth,
} from "@modelcontextprotocol/server";
import type { HouseholdFactAnswer, HouseholdFactIntent } from "../agent/household-facts.ts";
import { createYachtMcpServer } from "../server/mcp-tools.ts";
import { boundJsonRequest, privateResponse } from "./request-boundary.ts";

export function createYachtMcpHandler(
  options: Readonly<{
    applicationOrigin: string;
    authorize(token: string): Promise<
      Readonly<{
        agentId: string;
        expiresAt: number;
        canWriteGoalPolicy?: boolean;
        canReadProviderTransactions?: boolean;
        canImportProviderTransactions?: boolean;
      }>
    >;
    readPlan(token: string, intent: HouseholdFactIntent): Promise<HouseholdFactAnswer>;
    readGoalPolicy?(token: string): unknown | Promise<unknown>;
    saveGoalPolicy?(token: string, input: unknown): unknown | Promise<unknown>;
    listProviderTransactions?(token: string, input: unknown): unknown | Promise<unknown>;
    commitProviderTransactions?(token: string, input: unknown): unknown | Promise<unknown>;
  }>,
) {
  const origin = new URL(options.applicationOrigin);
  const gate = requireBearerAuth({
    requiredScopes: ["read"],
    verifier: {
      async verifyAccessToken(token) {
        try {
          const principal = await options.authorize(token);
          return {
            token,
            clientId: principal.agentId,
            scopes: [
              "read",
              ...(principal.canWriteGoalPolicy ? ["budget:write"] : []),
              ...(principal.canReadProviderTransactions ? ["provider:read"] : []),
              ...(principal.canImportProviderTransactions ? ["import:write"] : []),
            ],
            expiresAt: principal.expiresAt,
          };
        } catch {
          throw new OAuthError(OAuthErrorCode.InvalidToken, "Agent access denied.");
        }
      },
    },
  });
  const handler = createMcpHandler(
    ({ authInfo }) => {
      if (!authInfo) throw new Error("Agent authentication required.");
      return createYachtMcpServer({
        ...(options.listProviderTransactions && authInfo.scopes.includes("provider:read")
          ? {
              listProviderTransactions: (input: unknown) =>
                options.listProviderTransactions!(authInfo.token, input),
            }
          : {}),
        ...(options.commitProviderTransactions && authInfo.scopes.includes("import:write")
          ? {
              commitProviderTransactions: (input: unknown) =>
                options.commitProviderTransactions!(authInfo.token, input),
            }
          : {}),
        readPlan: (intent) => options.readPlan(authInfo.token, intent),
        ...(options.readGoalPolicy
          ? { readGoalPolicy: () => options.readGoalPolicy!(authInfo.token) }
          : {}),
        ...(options.saveGoalPolicy && authInfo.scopes.includes("budget:write")
          ? { saveGoalPolicy: (input: unknown) => options.saveGoalPolicy!(authInfo.token, input) }
          : {}),
      });
    },
    { responseMode: "json" },
  );

  return Object.freeze({
    close: () => handler.close(),
    async fetch(request: Request): Promise<Response> {
      const fail = (status: number, error: string) =>
        privateResponse(Response.json({ error }, { status }));
      if (
        new URL(request.url).host !== origin.host ||
        (request.headers.has("host") && request.headers.get("host") !== origin.host) ||
        (request.headers.has("origin") && request.headers.get("origin") !== origin.origin)
      ) {
        return fail(403, "Request origin not permitted.");
      }
      if (!["POST", "GET", "DELETE"].includes(request.method))
        return fail(405, "Method not allowed.");
      const authorization = request.headers.get("authorization");
      if (authorization && authorization.length > 128) return fail(401, "Agent access denied.");
      const authInfo = await gate(request);
      if (authInfo instanceof Response) return privateResponse(authInfo);
      let bounded = request;
      if (request.method === "POST") {
        if (
          request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
          "application/json"
        )
          return fail(415, "JSON required.");
        try {
          const result = await boundJsonRequest(request, 65_536);
          if (result instanceof Response) return privateResponse(result);
          bounded = new Request(result, { signal: request.signal });
        } catch {
          return fail(400, "Invalid request body.");
        }
      }
      try {
        return privateResponse(await handler.fetch(bounded, { authInfo }));
      } catch {
        return fail(503, "Agent service unavailable.");
      }
    },
  });
}
