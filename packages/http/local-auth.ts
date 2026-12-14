import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import type { AccessIdentityVerifier } from "../server/access.ts";
import { LocalPasskeyError } from "../server/local-passkey-service.ts";
import type { LocalAuthService } from "../server/local-auth-service.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";

const ceremonyCookie = "__Host-yc-local-ceremony";
const enrollmentCookie = "__Host-yc-local-enrollment";
const authCookie = "CF_Authorization";
const maxBodyBytes = 65_536;

function cookie(request: Request, name: string): string {
  const matches = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`));
  return matches.length === 1 ? matches[0]!.slice(name.length + 1) : "";
}

function randomBinding(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

function secureCookie(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}

function clearCookie(name: string): string {
  return secureCookie(name, "", 0);
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function jsonBody(request: Request): Promise<Record<string, unknown> | Response> {
  const bounded = await boundJsonRequest(request, maxBodyBytes);
  if (bounded instanceof Response) return bounded;
  try {
    const parsed = record(await bounded.json());
    return parsed ?? Response.json({ error: "Invalid request." }, { status: 400 });
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
}

function exactKeys(body: Record<string, unknown>, keys: readonly string[]) {
  const actual = Object.keys(body).sort();
  return (
    actual.length === keys.length && actual.every((key, index) => key === [...keys].sort()[index])
  );
}

function registrationResponse(value: unknown): RegistrationResponseJSON {
  const body = record(value);
  const response = body && record(body.response);
  if (
    !body ||
    typeof body.id !== "string" ||
    typeof body.rawId !== "string" ||
    body.type !== "public-key" ||
    !response ||
    typeof response.clientDataJSON !== "string" ||
    typeof response.attestationObject !== "string"
  )
    throw new LocalPasskeyError("Passkey registration response is invalid.");
  return value as RegistrationResponseJSON;
}

function authenticationResponse(value: unknown): AuthenticationResponseJSON {
  const body = record(value);
  const response = body && record(body.response);
  if (
    !body ||
    typeof body.id !== "string" ||
    typeof body.rawId !== "string" ||
    body.type !== "public-key" ||
    !response ||
    typeof response.clientDataJSON !== "string" ||
    typeof response.authenticatorData !== "string" ||
    typeof response.signature !== "string"
  )
    throw new LocalPasskeyError("Passkey authentication response is invalid.");
  return value as AuthenticationResponseJSON;
}

export type LocalAuthHandler = Readonly<{
  handle(request: Request): Promise<Response>;
}>;

export function createLocalAuthHandler(
  options: Readonly<{
    origin: string;
    service: LocalAuthService;
    verifier: AccessIdentityVerifier;
    validateInviteCapability?: (token: string) => void | Promise<void>;
  }>,
): LocalAuthHandler {
  const { service } = options;
  const noStore = (response: Response) => privateResponse(response);
  const failure = (status: number, message: string) =>
    noStore(Response.json({ error: message }, { status }));

  return Object.freeze({
    async handle(request) {
      const path = new URL(request.url).pathname;
      if (request.method === "GET" && path === "/__local/auth/status") {
        return noStore(
          Response.json({
            enabled: true,
            protocol: "wrapped-v1",
            registered: service.passkeys.hasCredentials(),
            bootstrapAvailable: service.passkeys.hasBootstrapCapability(),
            enrollmentUnlocked: service.passkeys.hasEnrollmentCapability(
              cookie(request, enrollmentCookie),
            ),
          }),
        );
      }
      if (request.method !== "POST") return failure(405, "Method not allowed.");
      const invalid = validateBrowserRequest(request, options.origin);
      if (invalid) return noStore(invalid);
      const parsed = await jsonBody(request);
      if (parsed instanceof Response) return noStore(parsed);
      const body = parsed;
      const headers = new Headers({
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      try {
        if (path === "/__local/auth/invite/options") {
          if (
            !options.validateInviteCapability ||
            !exactKeys(body, ["token"]) ||
            typeof body.token !== "string"
          )
            return failure(400, "Invitation unavailable.");
          const binding = randomBinding();
          const generated = await service.passkeys.beginInviteEnrollment({
            browserBinding: binding,
            invitationToken: body.token,
            validateInviteCapability: options.validateInviteCapability,
          });
          headers.append("Set-Cookie", secureCookie(ceremonyCookie, binding, 5 * 60));
          return noStore(Response.json({ options: generated }, { headers }));
        }
        if (path === "/__local/auth/invite/verify") {
          if (
            !options.validateInviteCapability ||
            !exactKeys(body, ["token", "response"]) ||
            typeof body.token !== "string"
          )
            return failure(400, "Invitation unavailable.");
          const result = await service.passkeys.finishInviteEnrollment({
            browserBinding: cookie(request, ceremonyCookie),
            invitationToken: body.token,
            response: registrationResponse(body.response),
            validateInviteCapability: options.validateInviteCapability,
          });
          headers.append(
            "Set-Cookie",
            secureCookie(
              authCookie,
              await service.issueAccessToken(result.subject),
              7 * 24 * 60 * 60,
            ),
          );
          headers.append("Set-Cookie", clearCookie(ceremonyCookie));
          return noStore(Response.json({ ok: true }, { headers }));
        }
        if (path === "/__local/auth/bootstrap/unlock") {
          if (!exactKeys(body, ["capability"]) || typeof body.capability !== "string")
            return failure(400, "Invalid bootstrap request.");
          const capability = service.passkeys.unlockBootstrap(body.capability);
          headers.append("Set-Cookie", secureCookie(enrollmentCookie, capability, 5 * 60));
          return noStore(Response.json({ ok: true }, { headers }));
        }
        if (path === "/__local/auth/register/options") {
          if (!exactKeys(body, [])) return failure(400, "Invalid registration request.");
          const authToken = cookie(request, authCookie);
          let authenticatedSubject: string | undefined;
          if (authToken) {
            try {
              const identity = await options.verifier.authenticate(authToken);
              if (identity.issuer === options.origin && identity.subject === service.subject)
                authenticatedSubject = identity.subject;
            } catch {
              // Registration authorization is checked by the passkey service below.
            }
          }
          const binding = randomBinding();
          const generated = await service.passkeys.beginRegistration({
            browserBinding: binding,
            authenticatedSubject,
            enrollmentCapability: cookie(request, enrollmentCookie) || undefined,
          });
          headers.append("Set-Cookie", secureCookie(ceremonyCookie, binding, 5 * 60));
          return noStore(Response.json({ options: generated }, { headers }));
        }
        if (path === "/__local/auth/register/verify") {
          if (!exactKeys(body, ["response"])) return failure(400, "Invalid registration response.");
          const subject = await service.passkeys.finishRegistration({
            browserBinding: cookie(request, ceremonyCookie),
            response: registrationResponse(body.response),
          });
          if (subject.subject !== service.subject)
            throw new LocalPasskeyError("Local passkey identity did not match.");
          const token = await service.issueAccessToken();
          headers.append("Set-Cookie", secureCookie(authCookie, token, 7 * 24 * 60 * 60));
          headers.append("Set-Cookie", clearCookie(ceremonyCookie));
          headers.append("Set-Cookie", clearCookie(enrollmentCookie));
          return noStore(Response.json({ ok: true }, { headers }));
        }
        if (path === "/__local/auth/authenticate/options") {
          if (!exactKeys(body, [])) return failure(400, "Invalid authentication request.");
          const binding = randomBinding();
          const generated = await service.passkeys.beginAuthentication({ browserBinding: binding });
          headers.append("Set-Cookie", secureCookie(ceremonyCookie, binding, 5 * 60));
          return noStore(Response.json({ options: generated }, { headers }));
        }
        if (path === "/__local/auth/authenticate/verify") {
          if (!exactKeys(body, ["response"]))
            return failure(400, "Invalid authentication response.");
          const subject = await service.passkeys.finishAuthentication({
            browserBinding: cookie(request, ceremonyCookie),
            response: authenticationResponse(body.response),
          });
          const token = await service.issueAccessToken(subject.subject);
          headers.append("Set-Cookie", secureCookie(authCookie, token, 7 * 24 * 60 * 60));
          headers.append("Set-Cookie", clearCookie(ceremonyCookie));
          return noStore(Response.json({ ok: true }, { headers }));
        }
        if (path === "/__local/auth/logout") {
          if (!exactKeys(body, [])) return failure(400, "Invalid logout request.");
          headers.append("Set-Cookie", clearCookie(authCookie));
          headers.append("Set-Cookie", clearCookie(ceremonyCookie));
          headers.append("Set-Cookie", clearCookie(enrollmentCookie));
          return noStore(Response.json({ ok: true }, { headers }));
        }
        return failure(404, "Local authentication route not found.");
      } catch (error) {
        if (error instanceof LocalPasskeyError)
          return failure(400, "Local passkey verification could not be completed.");
        return failure(400, "Local authentication could not be completed.");
      }
    },
  });
}
