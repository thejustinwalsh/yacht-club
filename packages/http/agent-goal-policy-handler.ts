import { InvalidGoalPolicyError } from "../domain/src/goal-policy.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import { GoalPolicyAuthorizationError } from "../server/goal-policy-service.ts";
import {
  GoalPolicyRequestConflictError,
  GoalPolicyRevisionConflictError,
} from "../storage/goal-policies.ts";
import { AgentCredentialAuthenticationError } from "../security/agent-credential.ts";
import { AgentWriteAuthorizationError } from "../security/agent-write-authorization.ts";
import { boundJsonRequest, privateResponse } from "./request-boundary.ts";

type GoalPolicyService = Readonly<{
  getSnapshot(input: Readonly<{ accessToken: string }>): unknown | Promise<unknown>;
  save(input: Readonly<{ accessToken: string; input: unknown }>): unknown | Promise<unknown>;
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
  if (
    error instanceof AgentWriteAuthorizationError ||
    error instanceof GoalPolicyAuthorizationError
  )
    return response(403, "Agent goal policy access denied.");
  if (
    error instanceof GoalPolicyRequestConflictError ||
    error instanceof GoalPolicyRevisionConflictError
  )
    return response(409, "The goal policy changed. Reload the saved revision and try again.");
  if (error instanceof InvalidGoalPolicyError || error instanceof TypeError)
    return response(422, "The goal policy request is invalid.");
  return response(503, "Goal policy unavailable.");
}

export function createAgentGoalPolicyHandler(
  options: Readonly<{
    applicationOrigin: string;
    service: GoalPolicyService;
  }>,
) {
  const configured = new URL(options.applicationOrigin);

  return async function handle(request: Request): Promise<Response> {
    try {
      if (request.method !== "POST") return response(405, "Method not allowed.");
      if (new URL(request.url).host !== configured.host) {
        return response(403, "Request origin not permitted.");
      }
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
        return response(400, "Invalid goal policy request.");
      }
      if (!body || typeof body !== "object" || Array.isArray(body))
        return response(422, "Invalid goal policy request.");
      const record = body as Record<string, unknown>;
      const keys = Object.keys(record).sort().join(",");
      const token = match[1];
      if (keys === "action" && record.action === "get") {
        return privateResponse(
          Response.json(await options.service.getSnapshot({ accessToken: token })),
        );
      }
      if (
        keys === "action,input" &&
        record.action === "save" &&
        record.input !== null &&
        typeof record.input === "object" &&
        !Array.isArray(record.input)
      ) {
        return privateResponse(
          Response.json(await options.service.save({ accessToken: token, input: record.input })),
        );
      }
      return response(422, "Only action get or action save with input is accepted.");
    } catch (error) {
      return failure(error);
    }
  };
}
