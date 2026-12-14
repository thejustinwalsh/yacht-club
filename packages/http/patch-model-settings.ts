import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import {
  PatchModelSettingsAuthorizationError,
  type createPatchModelSettingsService,
} from "../server/patch-model-settings.ts";

export function createPatchModelSettingsHandler(options: {
  applicationOrigin: string;
  householdId: string;
  service: ReturnType<typeof createPatchModelSettingsService>;
}) {
  const reject = (status: number, error: string) =>
    privateResponse(Response.json({ error }, { status }));
  return async (request: Request): Promise<Response> => {
    try {
      const accessToken = accessTokenFromRequest(request);
      if (!accessToken) return reject(401, "Sign in to manage Patch model settings.");
      if (request.method === "GET")
        return privateResponse(
          Response.json(
            await options.service.read({ accessToken, householdId: options.householdId }),
          ),
        );
      if (request.method !== "POST") return reject(405, "Method not allowed.");
      const rejected = validateBrowserRequest(request, options.applicationOrigin);
      if (rejected) return privateResponse(rejected);
      const bounded = await boundJsonRequest(request, 12 * 1024);
      if (bounded instanceof Response) return privateResponse(bounded);
      let body: unknown;
      try {
        body = await bounded.json();
      } catch {
        return reject(400, "Malformed JSON.");
      }
      if (
        typeof body !== "object" ||
        body === null ||
        Array.isArray(body) ||
        typeof (body as Record<string, unknown>).action !== "string"
      )
        return reject(400, "Patch model settings request is invalid.");
      const input = body as Record<string, unknown>;
      if (
        input.action === "save" &&
        (Object.keys(input).some((key) => !["action", "settings", "apiKey"].includes(key)) ||
          !("settings" in input))
      )
        return reject(400, "Patch model settings request is invalid.");
      if (
        input.action === "discover" &&
        (Object.keys(input).some(
          (key) => !["action", "baseUrl", "allowPrivateHttp", "apiKey"].includes(key),
        ) ||
          !("baseUrl" in input) ||
          !("allowPrivateHttp" in input))
      )
        return reject(400, "Patch model settings request is invalid.");
      if (input.action === "clear" && Object.keys(input).length !== 1)
        return reject(400, "Patch model settings request is invalid.");
      if (input.action === "save")
        return privateResponse(
          Response.json(
            await options.service.save({
              accessToken,
              householdId: options.householdId,
              settings: input.settings,
              ...(input.apiKey === undefined ? {} : { apiKey: input.apiKey }),
            }),
          ),
        );
      if (input.action === "discover")
        return privateResponse(
          Response.json(
            await options.service.discover({
              accessToken,
              householdId: options.householdId,
              baseUrl: input.baseUrl,
              allowPrivateHttp: input.allowPrivateHttp,
              ...(input.apiKey === undefined ? {} : { apiKey: input.apiKey }),
            }),
          ),
        );
      if (input.action === "clear")
        return privateResponse(
          Response.json(
            await options.service.clear({ accessToken, householdId: options.householdId }),
          ),
        );
      return reject(400, "Patch model settings action is invalid.");
    } catch (error) {
      if (error instanceof AccessTokenVerificationError)
        return reject(401, "Sign in to manage Patch model settings.");
      if (error instanceof PatchModelSettingsAuthorizationError)
        return reject(403, "Only the household owner can manage Patch model settings.");
      if (error instanceof TypeError)
        return reject(400, "Patch model settings request is invalid.");
      if (error instanceof Error && error.message === "discovery-failed")
        return reject(502, "The model list could not be loaded.");
      return reject(503, "Patch model settings are temporarily unavailable.");
    }
  };
}
