import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { AgentGrant, VerifiedAccessIdentity } from "./access.ts";

export type AuthenticatedAgent = Readonly<{
  identity: VerifiedAccessIdentity;
  householdId: string;
  agentId: string;
  grantId: string;
}>;

export class AgentCredentialAuthenticationError extends Error {
  override name = "AgentCredentialAuthenticationError";
  constructor() {
    super("Agent authentication failed.");
  }
}

export function agentCredentialDigest(token: string): string {
  if (typeof token !== "string" || !/^yca_[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new AgentCredentialAuthenticationError();
  }
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** The raw secret is returned once to the issuer; only its digest belongs in storage. */
export function generateAgentCredential() {
  const token = `yca_${randomBytes(32).toString("base64url")}`;
  return Object.freeze({ id: randomUUID(), token, tokenDigest: agentCredentialDigest(token) });
}

/** A token is bound to one persisted grant, not to all permissions of its principal. */
export function createAgentCredentialAuthenticator(
  options: Readonly<{
    getByDigest(digest: string): Readonly<{ grantId: string; revokedAt: string | null }> | null;
    getGrant(id: string): AgentGrant | null;
  }>,
) {
  return Object.freeze({
    async authenticate(token: string): Promise<AuthenticatedAgent> {
      try {
        const credential = options.getByDigest(agentCredentialDigest(token));
        if (!credential || credential.revokedAt !== null)
          throw new AgentCredentialAuthenticationError();
        const grant = options.getGrant(credential.grantId);
        if (!grant || grant.id !== credential.grantId)
          throw new AgentCredentialAuthenticationError();
        return Object.freeze({
          identity: Object.freeze({ issuer: grant.issuer, subject: grant.subject }),
          householdId: grant.householdId,
          agentId: grant.agentId,
          grantId: grant.id,
        });
      } catch {
        throw new AgentCredentialAuthenticationError();
      }
    },
  });
}
