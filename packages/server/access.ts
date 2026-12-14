import { createRemoteJWKSet, jwtVerify } from "jose";
import type { VerifiedAccessIdentity } from "../security/access.ts";

export type AccessIdentityVerifier = Readonly<{
  authenticate(accessToken: string): Promise<VerifiedAccessIdentity>;
}>;

export type CloudflareAccessVerifierOptions = Readonly<{
  issuer: string;
  audience: string | readonly string[];
  /** Cloudflare Access certs endpoint, configured by the operator. */
  jwksUrl: string | URL;
}>;

export class AccessTokenVerificationError extends Error {
  override name = "AccessTokenVerificationError";
}

function required(value: string, label: string) {
  if (!value.trim()) throw new Error(`${label} is required.`);
  return value;
}

/**
 * Creates the production verifier. There is intentionally no development
 * bypass: a caller must provide an explicit verified identity in tests instead.
 */
export function createCloudflareAccessVerifier(options: CloudflareAccessVerifierOptions): AccessIdentityVerifier {
  required(options.issuer, "Cloudflare Access issuer");
  const audience = typeof options.audience === "string" ? required(options.audience, "Cloudflare Access audience") : Array.from(options.audience);
  if (Array.isArray(audience) && audience.length === 0) throw new Error("Cloudflare Access audience is required.");
  const jwksUrl = new URL(options.jwksUrl);
  if (jwksUrl.protocol !== "https:") throw new Error("Cloudflare Access JWKS must use HTTPS.");
  const keySet = createRemoteJWKSet(jwksUrl);

  return Object.freeze({
    async authenticate(accessToken) {
      if (!accessToken.trim()) throw new AccessTokenVerificationError("Missing Access token.");
      try {
        const { payload } = await jwtVerify(accessToken, keySet, {
          issuer: options.issuer,
          audience,
          // jose validates these claims only when they are present. Access
          // assertions without an expiry or issuance time are not usable.
          requiredClaims: ["exp", "iat", "iss", "aud", "sub"],
        });
        if (typeof payload.iss !== "string" || !payload.iss.trim() || typeof payload.sub !== "string" || !payload.sub.trim()) {
          throw new AccessTokenVerificationError("Access token is missing an issuer or subject.");
        }
        return Object.freeze({ issuer: payload.iss, subject: payload.sub });
      } catch (error) {
        if (error instanceof AccessTokenVerificationError) throw error;
        throw new AccessTokenVerificationError("Access token verification failed.");
      }
    },
  });
}
