import { randomUUID } from "node:crypto";
import type { createPatchPlanningService } from "../server/patch-planning-service.ts";
import type {
  PatchPlanningAuth,
  PatchPlanningHumanAuth,
} from "../agent/patch-planning-contract.ts";
import {
  PatchPlanningAuthorizationError,
  PatchPlanningConflictError,
} from "../server/patch-planning-service.ts";
import { PatchPlanningConflictError as StorageConflict } from "../storage/patch-planning.ts";
import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";

type Service = ReturnType<typeof createPatchPlanningService>;
export function createPatchPlanningHandler(options: {
  service: Service;
  householdId: string;
  applicationOrigin: string;
  humanControls: WeakSet<object>;
}) {
  return async (request: Request): Promise<Response> => {
    const reject = validateBrowserRequest(request, options.applicationOrigin);
    if (reject) return privateResponse(reject);
    const bounded = await boundJsonRequest(request, 32_768);
    if (bounded instanceof Response) return privateResponse(bounded);
    try {
      const body: unknown = await bounded.json();
      if (
        !body ||
        typeof body !== "object" ||
        !("action" in body) ||
        typeof body.action !== "string"
      )
        throw new TypeError("Invalid planning request.");
      const allowed = ["action", "conversationId", "input", "grantId"];
      if (Object.keys(body).some((key) => !allowed.includes(key)))
        throw new TypeError("Invalid planning request.");
      const accessToken = accessTokenFromRequest(request);
      const human: PatchPlanningHumanAuth = { accessToken, householdId: options.householdId };
      const conversationId = "conversationId" in body ? body.conversationId : undefined;
      let session: PatchPlanningAuth | undefined;
      if (conversationId !== undefined) {
        if (typeof conversationId !== "string" || !/^[1-9]\d{0,15}$/.test(conversationId))
          throw new TypeError("Invalid Patch session.");
        session = { accessToken, conversationId };
      }
      const input = "input" in body ? body.input : undefined;
      options.humanControls.add(human);
      if (session) options.humanControls.add(session);
      let result: unknown;
      switch (body.action) {
        case "context":
          result = await options.service.context(session ?? human);
          break;
        case "review-count": {
          const context = await options.service.context(human);
          const count = context.pendingProposals.reduce(
            (total, proposal) => total + (context.canReview[proposal.action.kind] ? 1 : 0),
            0,
          );
          result = { count };
          break;
        }
        case "apply": {
          const control = { ...human, input };
          options.humanControls.add(control);
          result = await options.service.apply(control);
          break;
        }
        case "reject": {
          const control = { ...human, input };
          options.humanControls.add(control);
          result = await options.service.reject(control);
          break;
        }
        case "elevate":
          if (!session) throw new TypeError("Open a Patch conversation first.");
          {
            const control = { ...session, input };
            options.humanControls.add(control);
            result = await options.service.elevate(control);
          }
          break;
        case "revoke":
          if (!session || !("grantId" in body) || typeof body.grantId !== "string")
            throw new TypeError("Invalid edit access.");
          {
            const control = { ...session, grantId: body.grantId, requestId: randomUUID() };
            options.humanControls.add(control);
            result = await options.service.revoke(control);
          }
          break;
        default:
          throw new TypeError("Unknown planning action.");
      }
      return privateResponse(Response.json(result));
    } catch (error) {
      const denied = error instanceof PatchPlanningAuthorizationError;
      const conflict =
        error instanceof PatchPlanningConflictError || error instanceof StorageConflict;
      const invalid = error instanceof TypeError;
      return privateResponse(
        Response.json(
          {
            error: denied
              ? "Your access does not allow this change."
              : conflict
                ? "The plan changed. Refresh and review again."
                : invalid
                  ? "That plan needs valid amounts and dates."
                  : "Planning is temporarily unavailable.",
          },
          { status: denied ? 403 : conflict ? 409 : invalid ? 422 : 503 },
        ),
      );
    }
  };
}
