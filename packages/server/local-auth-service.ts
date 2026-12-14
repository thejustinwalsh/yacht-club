import { createPrivateKey } from "node:crypto";
import { SignJWT, type JWK } from "jose";
import { createLocalPasskeyService, type LocalPasskeyService } from "./local-passkey-service.ts";

export type LocalAuthService = Readonly<{
  enabled: true;
  subject: string;
  audience: string;
  passkeys: LocalPasskeyService;
  publicJwks(): Readonly<{ keys: readonly JWK[] }>;
  /** Omitted keeps the existing bootstrap-owner session behavior. Other subjects must belong to a verified credential. */
  issueAccessToken(subject?: string): Promise<string>;
  close(): void;
}>;

export type LocalAuthServiceOptions = Readonly<{
  databasePath: string;
  origin: string;
  audience: string;
  subject: string;
  bootstrapCapability: string;
  signingJwk: JWK;
}>;

function publicJwk(jwk: JWK): JWK {
  if (jwk.kty !== "RSA" || typeof jwk.n !== "string" || typeof jwk.e !== "string")
    throw new TypeError("Local auth requires an RSA signing key.");
  if (typeof jwk.d !== "string" || typeof jwk.kid !== "string" || !jwk.kid.trim())
    throw new TypeError("Local auth signing key is incomplete.");
  return Object.freeze({
    kty: "RSA",
    n: jwk.n,
    e: jwk.e,
    kid: jwk.kid,
    alg: "RS256",
    use: "sig",
  });
}

/** Local passkey adapter that issues assertions consumed by the normal JWT verifier. */
export function createLocalAuthService(options: LocalAuthServiceOptions): LocalAuthService {
  const origin = new URL(options.origin);
  if (
    origin.protocol !== "https:" ||
    !origin.hostname.endsWith(".localhost") ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw new TypeError("Local auth requires an HTTPS localhost origin.");
  if (!options.audience.trim() || !options.subject.trim())
    throw new TypeError("Local auth audience and subject are required.");
  const publicKey = publicJwk(options.signingJwk);
  const signingKey = createPrivateKey({ key: options.signingJwk, format: "jwk" });
  if (signingKey.asymmetricKeyType !== "rsa")
    throw new TypeError("Local auth requires an RSA signing key.");
  const passkeys = createLocalPasskeyService({
    databasePath: options.databasePath,
    origin: origin.origin,
    rpID: origin.hostname,
    subject: options.subject,
    rpName: "Yacht Club",
    bootstrapCapability: options.bootstrapCapability,
  });

  return Object.freeze({
    enabled: true as const,
    subject: options.subject,
    audience: options.audience,
    passkeys,
    publicJwks() {
      return Object.freeze({ keys: Object.freeze([publicKey]) });
    },
    async issueAccessToken(subject = options.subject) {
      if (subject !== options.subject && !passkeys.hasSubject(subject))
        throw new Error("Local passkey identity is not registered.");
      const kid = publicKey.kid;
      if (typeof kid !== "string") throw new Error("Local auth signing key id is missing.");
      return new SignJWT({})
        .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
        .setIssuer(origin.origin)
        .setAudience(options.audience)
        .setSubject(subject)
        .setIssuedAt()
        .setExpirationTime("7d")
        .sign(signingKey);
    },
    close() {
      passkeys.close();
    },
  });
}
