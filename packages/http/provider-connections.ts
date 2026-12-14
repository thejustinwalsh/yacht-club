import {
  ProviderConnectionAlreadyExistsError,
  type ProviderConnectionMetadata,
} from "../storage/provider-connections.ts";
import {
  ProviderConnectionAccessDeniedError,
  ProviderConnectionClaimUncertainError,
  ProviderConnectionClaimsDisabledError,
  ProviderConnectionInvalidTokenError,
  ProviderConnectionNotFoundError,
  type createProviderConnectionService,
} from "../server/provider-connection-service.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";

type Deps = Readonly<{
  service: ReturnType<typeof createProviderConnectionService>;
  householdId: string;
  applicationOrigin: string;
}>;
const safe = (row: ProviderConnectionMetadata) => ({
  householdId: row.householdId,
  connectionId: row.connectionId,
  provider: row.provider,
  state: row.state,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  ...(row.disconnectedAt ? { disconnectedAt: row.disconnectedAt } : {}),
  ...(row.sync ? { sync: row.sync } : {}),
});
const reject = (status: number, error: string) => Response.json({ error }, { status });
function failure(error: unknown) {
  if (error instanceof AccessTokenVerificationError) return reject(401, "Sign in to continue.");
  if (error instanceof ProviderConnectionAccessDeniedError)
    return reject(403, "Household owner access is required.");
  if (error instanceof ProviderConnectionAlreadyExistsError)
    return reject(409, "This setup token has already been used. Check the connection status.");
  if (error instanceof ProviderConnectionInvalidTokenError)
    return reject(422, "The SimpleFIN setup token is invalid.");
  if (error instanceof ProviderConnectionNotFoundError) return reject(404, "Connection not found.");
  if (error instanceof ProviderConnectionClaimsDisabledError)
    return reject(503, "SimpleFIN linking is unavailable in this synthetic test environment.");
  if (error instanceof ProviderConnectionClaimUncertainError)
    return reject(
      502,
      "Check the connection status. A new SimpleFIN setup token may be required; do not retry this token.",
    );
  return reject(500, "The connection request failed.");
}
/** Shared boundary is exercised by tests and the thin route adapters alike. */
export function createProviderConnectionsApi(deps: Deps) {
  async function handle(
    request: Request,
    operation: "list" | "connect" | "disconnect",
  ): Promise<Response> {
    try {
      if (operation === "list") {
        if (request.method !== "GET") return reject(405, "Method not allowed.");
        const origin = request.headers.get("origin");
        if (
          (origin && origin !== deps.applicationOrigin) ||
          request.headers.get("sec-fetch-site") === "cross-site"
        )
          return reject(403, "Request origin not permitted.");
      } else {
        const rejected = validateBrowserRequest(request, deps.applicationOrigin);
        if (rejected) return rejected;
      }
      const accessToken = accessTokenFromRequest(request);
      if (!accessToken) return reject(401, "Sign in to continue.");
      const identity = { householdId: deps.householdId, accessToken };
      if (operation === "list")
        return Response.json({
          householdId: deps.householdId,
          connections: (await deps.service.list(identity)).map(safe),
          linking: await deps.service.linkingReadiness(identity),
        });
      const bounded = await boundJsonRequest(request, 8192);
      if (bounded instanceof Response) return bounded;
      let input: unknown;
      try {
        input = await bounded.json();
      } catch {
        return reject(422, "Malformed JSON.");
      }
      const key = operation === "connect" ? "setupToken" : "connectionId";
      if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).length !== 1 ||
        !Object.hasOwn(input, key)
      )
        return reject(422, `Only ${key} is required.`);
      const value = (input as Record<string, unknown>)[key];
      const limit = operation === "connect" ? 4096 : 128;
      if (
        typeof value !== "string" ||
        !value.length ||
        value.length > limit ||
        value.trim() !== value ||
        /[\u0000-\u001f\u007f]/.test(value)
      )
        return reject(422, `${key} is invalid.`);
      const row =
        operation === "connect"
          ? await deps.service.connect({ ...identity, setupToken: value })
          : await deps.service.disconnect({ ...identity, connectionId: value });
      return Response.json(safe(row), {
        status: operation === "connect" ? 201 : 200,
      });
    } catch (error) {
      return failure(error);
    }
  }
  return {
    list: async (request: Request) => privateResponse(await handle(request, "list")),
    connect: async (request: Request) => privateResponse(await handle(request, "connect")),
    disconnect: async (request: Request) => privateResponse(await handle(request, "disconnect")),
  };
}
