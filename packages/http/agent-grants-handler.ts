import { capabilities, type Capability } from "../security/access.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import {
  AgentGrantAuthorizationError,
  type createAgentGrantService,
} from "../server/agent-grant-service.ts";
import { AgentGrantConflictError } from "../storage/agent-grants.ts";
import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";

const exact = (record: Record<string, unknown>, keys: string[]) =>
  Object.keys(record).sort().join(",") === keys.sort().join(",");
const id = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Owner settings boundary; agent callers cannot manufacture an audit actor. */
export function createAgentGrantsHandler(
  options: Readonly<{
    applicationOrigin: string;
    householdId: string;
    service: ReturnType<typeof createAgentGrantService>;
  }>,
) {
  return async (request: Request): Promise<Response> => {
    const reply = (status: number, error: string) =>
      privateResponse(Response.json({ error }, { status }));
    const rejected = validateBrowserRequest(request, options.applicationOrigin);
    if (rejected) return privateResponse(rejected);
    let body: unknown;
    try {
      const bounded = await boundJsonRequest(request, 4096);
      if (bounded instanceof Response) return privateResponse(bounded);
      body = await bounded.json();
    } catch {
      return reply(400, "Invalid grant request.");
    }
    if (!object(body)) return reply(400, "Invalid grant request.");
    const scope = {
      accessToken: accessTokenFromRequest(request),
      householdId: options.householdId,
    };
    try {
      if (body.action === "list" && exact(body, ["action"])) {
        return privateResponse(Response.json({ grants: await options.service.list(scope) }));
      }
      if (body.action === "revoke" && exact(body, ["action", "id"]) && id(body.id)) {
        return privateResponse(
          Response.json({ grant: await options.service.revoke({ ...scope, id: body.id }) }),
        );
      }
      if (
        body.action === "create" &&
        exact(body, ["action", "id", "agentId", "principal", "capabilities", "expiresAt"]) &&
        id(body.id) &&
        id(body.agentId) &&
        object(body.principal) &&
        exact(body.principal, ["issuer", "subject"]) &&
        typeof body.principal.issuer === "string" &&
        typeof body.principal.subject === "string" &&
        Array.isArray(body.capabilities) &&
        body.capabilities.length > 0 &&
        body.capabilities.length <= capabilities.length &&
        new Set(body.capabilities).size === body.capabilities.length &&
        body.capabilities.every((value) => capabilities.includes(value)) &&
        (body.expiresAt === null || typeof body.expiresAt === "string")
      ) {
        const grant = await options.service.create({
          ...scope,
          id: body.id,
          agentId: body.agentId,
          principal: { issuer: body.principal.issuer, subject: body.principal.subject },
          capabilities: body.capabilities as Capability[],
          expiresAt: body.expiresAt,
        });
        return privateResponse(Response.json({ grant }));
      }
      return reply(400, "Invalid grant request.");
    } catch (error) {
      if (error instanceof AccessTokenVerificationError)
        return reply(401, "Sign in to manage agents.");
      if (error instanceof AgentGrantAuthorizationError)
        return reply(403, "Owner access required.");
      if (error instanceof AgentGrantConflictError)
        return reply(409, "This grant request conflicts with an existing grant.");
      if (error instanceof TypeError) return reply(400, "Invalid grant request.");
      if (error instanceof RangeError) return reply(404, "Grant not found.");
      return reply(503, "Agent settings unavailable.");
    }
  };
}
