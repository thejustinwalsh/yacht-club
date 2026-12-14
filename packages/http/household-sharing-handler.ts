import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import {
  createHouseholdSharingService,
  HouseholdInvitationAuthorizationError,
} from "../server/household-sharing-service.ts";

export function createHouseholdSharingHandler(options: {
  service: ReturnType<typeof createHouseholdSharingService>;
  householdId: string;
  applicationOrigin: string;
}) {
  return async (request: Request) => {
    const rejected = validateBrowserRequest(request, options.applicationOrigin);
    if (rejected) return privateResponse(rejected);
    const bounded = await boundJsonRequest(request, 8192);
    if (bounded instanceof Response) return privateResponse(bounded);
    try {
      const body = await bounded.json();
      if (!body || typeof body !== "object" || typeof body.action !== "string")
        throw new TypeError();
      if (body.householdId !== undefined && body.householdId !== options.householdId)
        throw new HouseholdInvitationAuthorizationError("Household mismatch.");
      const auth = {
        accessToken: accessTokenFromRequest(request),
        householdId: options.householdId,
      };
      let result: unknown;
      switch (body.action) {
        case "list":
          result = {
            members: await options.service.listMembers(auth),
            invitations: await options.service.listInvitations(auth),
          };
          break;
        case "create":
          result = await options.service.createInvite({ ...auth, role: body.role });
          break;
        case "accept":
          result = {
            member: await options.service.acceptInvite({
              accessToken: auth.accessToken,
              token: body.token,
            }),
          };
          break;
        case "change-role":
          result = {
            member: await options.service.changeRole({
              ...auth,
              target: body.target,
              role: body.role,
            }),
          };
          break;
        case "revoke-member":
          result = { member: await options.service.revokeMember({ ...auth, target: body.target }) };
          break;
        case "revoke-invite":
          await options.service.revokeInvitation({ ...auth, invitationId: body.invitationId });
          result = {};
          break;
        default:
          throw new TypeError();
      }
      return privateResponse(Response.json(result));
    } catch (error) {
      const status =
        error instanceof AccessTokenVerificationError
          ? 401
          : error instanceof HouseholdInvitationAuthorizationError
            ? 403
            : error instanceof TypeError || error instanceof RangeError
              ? 400
              : 409;
      return privateResponse(
        Response.json(
          {
            error:
              status === 401
                ? "Sign in to continue."
                : status === 403
                  ? "This invitation or access is unavailable."
                  : status === 400
                    ? "Check the invitation details."
                    : "This access changed. Refresh and try again.",
          },
          { status },
        ),
      );
    }
  };
}
