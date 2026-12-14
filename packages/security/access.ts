import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from "jose";

export const capabilities = ["read", "import:write", "budget:write", "projection:write"] as const;
export type Capability = (typeof capabilities)[number];

export const householdRoles = ["owner", "editor", "read-only"] as const;
export type HouseholdRole = (typeof householdRoles)[number];

export type VerifiedAccessIdentity = Readonly<{
  issuer: string;
  subject: string;
}>;

export type HouseholdMembership = Readonly<{
  householdId: string;
  role: HouseholdRole;
}>;

export type AgentGrant = Readonly<{
  id: string;
  agentId: string;
  householdId: string;
  issuer: string;
  subject: string;
  capabilities: readonly Capability[];
  revokedAt: Date | null;
  expiresAt: Date | null;
}>;

export type AgentContext = Readonly<{
  agentId: string;
  grantId: string;
}>;

export type SecurityLookups = Readonly<{
  /** Server-side identity mapping. Email claims are deliberately not accepted. */
  findMembership(
    input: Readonly<{ identity: VerifiedAccessIdentity; householdId: string }>,
  ): Promise<HouseholdMembership | null>;
  /** Server-side agent grants are always re-read, making revocation immediate. */
  findAgentGrant(grantId: string): Promise<AgentGrant | null>;
}>;

export type AccessSecurityOptions = Readonly<{
  issuer: string;
  audience: string | readonly string[];
  jwks: JSONWebKeySet;
  lookups: SecurityLookups;
  now?: () => Date;
}>;

export type AccessAuthorizerOptions = Readonly<{
  lookups: SecurityLookups;
  now?: () => Date;
}>;

export type AuthorizationRequest = Readonly<{
  identity: VerifiedAccessIdentity;
  householdId: string;
  capability: Capability;
  agent?: AgentContext;
}>;

export type AuthorizationDecision =
  | Readonly<{ allowed: true; membership: HouseholdMembership }>
  | Readonly<{
      allowed: false;
      reason:
        | "lookup-failed"
        | "not-a-member"
        | "role-denied"
        | "grant-missing"
        | "grant-revoked"
        | "grant-expired"
        | "grant-mismatch"
        | "grant-denied";
    }>;

export class AccessAuthenticationError extends Error {
  override name = "AccessAuthenticationError";
}

const roleCapabilities: Readonly<Record<HouseholdRole, readonly Capability[]>> = {
  owner: capabilities,
  editor: capabilities,
  "read-only": ["read"],
};

function includesCapability(values: readonly Capability[], capability: Capability) {
  return Array.isArray(values) && values.includes(capability);
}

function validIdentityPart(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

/** Evaluates already-loaded membership and grant facts without performing I/O. */
export function evaluateAccessDecision(
  request: AuthorizationRequest,
  membership: HouseholdMembership | null,
  grant: AgentGrant | null,
  current: Date,
): AuthorizationDecision {
  if (!membership || membership.householdId !== request.householdId) {
    return { allowed: false, reason: "not-a-member" };
  }
  // A grant can narrow an agent, but it can never add a permission denied to
  // the verified human principal's household role.
  if (
    !householdRoles.includes(membership.role) ||
    !includesCapability(roleCapabilities[membership.role], request.capability)
  ) {
    return { allowed: false, reason: "role-denied" };
  }
  if (!request.agent) return { allowed: true, membership };
  if (!grant) return { allowed: false, reason: "grant-missing" };
  if (grant.revokedAt !== null) return { allowed: false, reason: "grant-revoked" };
  if (grant.expiresAt !== null && (!validDate(grant.expiresAt) || !validDate(current)))
    return { allowed: false, reason: "grant-expired" };
  if (grant.expiresAt !== null && grant.expiresAt <= current)
    return { allowed: false, reason: "grant-expired" };
  if (
    grant.id !== request.agent.grantId ||
    grant.agentId !== request.agent.agentId ||
    grant.householdId !== request.householdId ||
    grant.issuer !== request.identity.issuer ||
    grant.subject !== request.identity.subject
  ) {
    return { allowed: false, reason: "grant-mismatch" };
  }
  if (!includesCapability(grant.capabilities, request.capability)) {
    return { allowed: false, reason: "grant-denied" };
  }
  return { allowed: true, membership };
}

/** Evaluates an already verified identity against current household and grant records. */
export function createAccessAuthorizer(options: AccessAuthorizerOptions) {
  const now = options.now ?? (() => new Date());
  return Object.freeze({
    async authorize(request: AuthorizationRequest): Promise<AuthorizationDecision> {
      let membership: HouseholdMembership | null;
      try {
        membership = await options.lookups.findMembership({
          identity: request.identity,
          householdId: request.householdId,
        });
      } catch {
        return { allowed: false, reason: "lookup-failed" };
      }
      let grant: AgentGrant | null = null;
      const membershipDecision = evaluateAccessDecision(
        { ...request, agent: undefined },
        membership,
        null,
        now(),
      );
      if (!membershipDecision.allowed || !request.agent) return membershipDecision;
      try {
        grant = await options.lookups.findAgentGrant(request.agent.grantId);
      } catch {
        return { allowed: false, reason: "lookup-failed" };
      }
      return evaluateAccessDecision(request, membership, grant, now());
    },
  });
}

/**
 * Verifies a Cloudflare Access JWT and evaluates only server-side household and
 * grant records. It accepts a token string, never an untrusted request header.
 */
export function createAccessSecurity(options: AccessSecurityOptions) {
  if (!validIdentityPart(options.issuer)) throw new Error("Access issuer is required.");
  if (typeof options.audience === "string" && !validIdentityPart(options.audience)) {
    throw new Error("Access audience is required.");
  }
  if (Array.isArray(options.audience) && options.audience.length === 0) {
    throw new Error("At least one Access audience is required.");
  }
  const keySet = createLocalJWKSet(options.jwks);
  const audience =
    typeof options.audience === "string" ? options.audience : Array.from(options.audience);
  const authorizer = createAccessAuthorizer({ lookups: options.lookups, now: options.now });

  return Object.freeze({
    async authenticate(token: string): Promise<VerifiedAccessIdentity> {
      if (!validIdentityPart(token)) throw new AccessAuthenticationError("Missing Access token.");
      try {
        const { payload } = await jwtVerify(token, keySet, {
          issuer: options.issuer,
          audience,
          requiredClaims: ["exp", "iat", "sub"],
        });
        if (!validIdentityPart(payload.iss) || !validIdentityPart(payload.sub)) {
          throw new AccessAuthenticationError("Access token is missing its identity subject.");
        }
        return Object.freeze({ issuer: payload.iss, subject: payload.sub });
      } catch (error) {
        if (error instanceof AccessAuthenticationError) throw error;
        throw new AccessAuthenticationError("Access token verification failed.");
      }
    },

    authorize: authorizer.authorize,
  });
}
