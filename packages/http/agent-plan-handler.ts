import { householdFactIntents, type HouseholdFactIntent } from "../agent/household-facts.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import { AgentCredentialAuthenticationError } from "../security/agent-credential.ts";
import {
  AgentAuthorizationError,
  type createAgentPlanService,
} from "../server/agent-plan-service.ts";
import { boundJsonRequest, privateResponse } from "./request-boundary.ts";

/** Machine read API: a grant-bound bearer secret, never a household sign-in token. */
export function createAgentPlanHandler(
  options: Readonly<{
    householdId: string;
    service: ReturnType<typeof createAgentPlanService>;
  }>,
) {
  return async (request: Request): Promise<Response> => {
    const reply = (status: number, error: string) =>
      privateResponse(Response.json({ error }, { status }));
    if (request.method !== "POST") return reply(405, "Method not allowed.");
    const authorization = request.headers.get("authorization");
    if (!authorization || !/^Bearer yca_[A-Za-z0-9_-]{43}$/.test(authorization))
      return reply(401, "Agent credential required.");
    const token = authorization.slice(7);
    if (
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    ) {
      return reply(415, "JSON required.");
    }
    let body: unknown;
    try {
      const bounded = await boundJsonRequest(request, 2048);
      if (bounded instanceof Response) return privateResponse(bounded);
      body = await bounded.json();
    } catch {
      return reply(400, "Invalid agent request.");
    }
    if (!body || typeof body !== "object" || Array.isArray(body))
      return reply(400, "Invalid agent request.");
    const record = body as Record<string, unknown>;
    if (
      Object.keys(record).sort().join(",") !== "agentId,grantId,intent" ||
      typeof record.agentId !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(record.agentId) ||
      typeof record.grantId !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(record.grantId) ||
      !householdFactIntents.includes(record.intent as HouseholdFactIntent)
    )
      return reply(400, "Invalid agent request.");
    try {
      const result = await options.service.answer({
        accessToken: token,
        householdId: options.householdId,
        agentId: record.agentId,
        grantId: record.grantId,
        intent: record.intent as HouseholdFactIntent,
      });
      return privateResponse(Response.json(result));
    } catch (error) {
      if (
        error instanceof AccessTokenVerificationError ||
        error instanceof AgentCredentialAuthenticationError
      )
        return reply(401, "Agent credential required.");
      if (error instanceof AgentAuthorizationError) return reply(403, "Agent access denied.");
      return reply(503, "Plan unavailable.");
    }
  };
}
