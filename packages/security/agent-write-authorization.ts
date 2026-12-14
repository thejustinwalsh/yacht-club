import { agentCredentialDigest } from "./agent-credential.ts";
import {
  evaluateAccessDecision,
  type AgentGrant,
  type Capability,
  type HouseholdMembership,
  type VerifiedAccessIdentity,
} from "./access.ts";

export class AgentWriteAuthorizationError extends Error {
  override name = "AgentWriteAuthorizationError";

  constructor() {
    super("Agent write access denied.");
  }
}

export type AgentWriteCredential = Readonly<{
  id: string;
  grantId: string;
  revokedAt: string | null;
}>;

export type AgentWriteAuthorizationLookups = Readonly<{
  getByDigest(digest: string): AgentWriteCredential | null;
  getGrant(id: string): AgentGrant | null;
  getMembership(
    input: Readonly<{
      issuer: string;
      subject: string;
      householdId: string;
    }>,
  ): HouseholdMembership | null;
}>;

export type AgentWriteAuthorizationResult = Readonly<{
  identity: VerifiedAccessIdentity;
  agentId: string;
  grantId: string;
  credentialId: string;
  role: HouseholdMembership["role"];
}>;

const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * Performs all credential, grant, membership, capability, and expiry checks
 * synchronously so callers can invoke it inside their SQLite transaction.
 */
export function authorizeAgentWrite(
  input: Readonly<{
    token: string;
    householdId: string;
    capability: Capability;
    now?: Date;
    lookups: AgentWriteAuthorizationLookups;
  }>,
): AgentWriteAuthorizationResult {
  try {
    if (!identifier.test(input.householdId)) throw new AgentWriteAuthorizationError();
    const credential = input.lookups.getByDigest(agentCredentialDigest(input.token));
    if (
      !credential ||
      !identifier.test(credential.id) ||
      !identifier.test(credential.grantId) ||
      credential.revokedAt !== null
    )
      throw new AgentWriteAuthorizationError();
    const grant = input.lookups.getGrant(credential.grantId);
    if (!grant || grant.id !== credential.grantId || !identifier.test(grant.agentId))
      throw new AgentWriteAuthorizationError();
    const identity = Object.freeze({ issuer: grant.issuer, subject: grant.subject });
    const membership = input.lookups.getMembership({
      issuer: identity.issuer,
      subject: identity.subject,
      householdId: input.householdId,
    });
    const decision = evaluateAccessDecision(
      {
        identity,
        householdId: input.householdId,
        capability: input.capability,
        agent: { agentId: grant.agentId, grantId: grant.id },
      },
      membership,
      grant,
      input.now ?? new Date(),
    );
    if (!decision.allowed) throw new AgentWriteAuthorizationError();
    return Object.freeze({
      identity,
      agentId: grant.agentId,
      grantId: grant.id,
      credentialId: credential.id,
      role: decision.membership.role,
    });
  } catch (error) {
    if (error instanceof AgentWriteAuthorizationError) throw error;
    throw new AgentWriteAuthorizationError();
  }
}
