import { AccessTokenVerificationError } from "../server/access.ts";
import { AgentGrantAuthorizationError } from "../server/agent-grant-service.ts";
import {
  AgentCredentialAuthorizationError,
  type createAgentCredentialService,
} from "../server/agent-credential-service.ts";
import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";

type Deps = Readonly<{
  service: ReturnType<typeof createAgentCredentialService>;
  householdId: string;
  applicationOrigin: string;
}>;

const reject = (status: number, error: string) =>
  privateResponse(Response.json({ error }, { status }));

function failure(error: unknown): Response {
  if (error instanceof AccessTokenVerificationError) return reject(401, "Sign in to continue.");
  if (
    error instanceof AgentCredentialAuthorizationError ||
    error instanceof AgentGrantAuthorizationError
  )
    return reject(403, "Household owner access is required.");
  if (error instanceof RangeError) return reject(404, "Credential not found.");
  if (error instanceof TypeError) return reject(422, "Credential request is invalid.");
  return reject(500, "The credential request failed.");
}

export function createAgentCredentialsApi(deps: Deps) {
  const api = {
    async handle(request: Request): Promise<Response> {
      try {
        const rejected = validateBrowserRequest(request, deps.applicationOrigin);
        if (rejected) return rejected;
        const accessToken = accessTokenFromRequest(request);
        if (!accessToken) return reject(401, "Sign in to continue.");
        const bounded = await boundJsonRequest(request, 1024);
        if (bounded instanceof Response) return bounded;
        let body: unknown;
        try {
          body = await bounded.json();
        } catch {
          return reject(422, "Malformed JSON.");
        }
        if (
          body !== null &&
          typeof body === "object" &&
          !Array.isArray(body) &&
          Object.keys(body).length >= 2 &&
          Object.keys(body).length <= 3 &&
          (body as Record<string, unknown>).action === "list" &&
          typeof (body as Record<string, unknown>).grantId === "string" &&
          ((body as Record<string, unknown>).cursor === undefined ||
            (typeof (body as Record<string, unknown>).cursor === "string" &&
              /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(
                (body as Record<string, unknown>).cursor as string,
              )))
        ) {
          const grantId = (body as Record<string, unknown>).grantId as string;
          if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(grantId))
            return reject(422, "grantId is invalid.");
          const result = await deps.service.list({
            accessToken,
            householdId: deps.householdId,
            grantId,
            ...((body as Record<string, unknown>).cursor === undefined
              ? {}
              : { cursor: (body as Record<string, unknown>).cursor as string }),
          });
          return privateResponse(Response.json(result));
        }
        if (
          body !== null &&
          typeof body === "object" &&
          !Array.isArray(body) &&
          Object.keys(body).length === 1 &&
          "grantId" in body &&
          typeof body.grantId === "string" &&
          /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(body.grantId)
        ) {
          const result = await deps.service.issue({
            accessToken,
            householdId: deps.householdId,
            grantId: body.grantId,
          });
          return privateResponse(Response.json(result));
        }
        if (
          body === null ||
          typeof body !== "object" ||
          Array.isArray(body) ||
          Object.keys(body).length !== 2 ||
          (body as Record<string, unknown>).action !== "revoke" ||
          typeof (body as Record<string, unknown>).credentialId !== "string"
        ) {
          return reject(422, "Only action and credentialId are required.");
        }
        const credentialId = (body as Record<string, unknown>).credentialId as string;
        if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(credentialId)) {
          return reject(422, "credentialId is invalid.");
        }
        const result = await deps.service.revoke({
          accessToken,
          householdId: deps.householdId,
          credentialId,
        });
        return privateResponse(
          Response.json({
            credentialId: result.id,
            revokedAt: result.revokedAt,
          }),
        );
      } catch (error) {
        return failure(error);
      }
    },
  };
  return { ...api, revoke: api.handle, list: api.handle };
}

export async function handleAgentCredentials(request: Request, deps: Deps): Promise<Response> {
  return privateResponse(await createAgentCredentialsApi(deps).handle(request));
}
