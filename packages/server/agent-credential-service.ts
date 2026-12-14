import type { AccessIdentityVerifier } from "./access.ts";
import type {
  AgentCredential,
  CreateAgentCredentialInput,
  ListAgentCredentialsResult,
} from "../storage/agent-credentials.ts";
import { generateAgentCredential } from "../security/agent-credential.ts";
import { AgentGrantAuthorizationError } from "./agent-grant-service.ts";

export class AgentCredentialAuthorizationError extends Error {
  override name = "AgentCredentialAuthorizationError";
}

type Membership = Readonly<{ householdId: string; role: "owner" | "editor" | "read-only" }>;
type CredentialStore = Pick<AgentCredentialStorePort, "create" | "revoke" | "list">;
type GrantStore = Readonly<{ get(id: string): AgentGrant | null }>;
type AgentGrant = Readonly<{
  id: string;
  agentId: string;
  householdId: string;
  revokedAt: Date | null;
  expiresAt: Date | null;
}>;
type AgentCredentialStorePort = Readonly<{
  create(input: CreateAgentCredentialInput): AgentCredential;
  list(
    input: Readonly<{ householdId: string; grantId: string; cursor?: string }>,
  ): ListAgentCredentialsResult;
  revoke(
    input: Readonly<{
      id: string;
      householdId: string;
      revokedAt: string;
      actor: Readonly<{ issuer: string; subject: string }>;
    }>,
  ): AgentCredential;
}>;

export type AgentCredentialServiceStorage = Readonly<{
  transaction<T>(work: () => T): T;
  getMembership(
    input: Readonly<{
      householdId: string;
      issuer: string;
      subject: string;
    }>,
  ): Membership | null;
  agentCredentials(): CredentialStore;
  agentGrants(): GrantStore;
}>;

export type RevokeAgentCredentialServiceRequest = Readonly<{
  accessToken: string;
  householdId: string;
  credentialId: string;
}>;
export type IssueAgentCredentialServiceRequest = Readonly<{
  accessToken: string;
  householdId: string;
  grantId: string;
}>;
export type ListAgentCredentialServiceRequest = Readonly<{
  accessToken: string;
  householdId: string;
  grantId: string;
  cursor?: string;
}>;

export function createAgentCredentialService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    storage: AgentCredentialServiceStorage;
    now?: () => string | Date;
  }>,
) {
  const now = options.now ?? (() => new Date());
  return Object.freeze({
    async issue(
      request: IssueAgentCredentialServiceRequest,
    ): Promise<
      Readonly<{ token: string; credentialId: string; grantId: string; agentId: string }>
    > {
      const input = Object.freeze({
        accessToken: request.accessToken,
        householdId: request.householdId,
        grantId: request.grantId,
      });
      const identity = await options.verifier.authenticate(input.accessToken);
      return options.storage.transaction(() => {
        assertGrantOwner(options.storage, input.householdId, identity);
        const grant = options.storage.agentGrants().get(input.grantId);
        const current = new Date(nowIso(now));
        if (
          !grant ||
          grant.householdId !== input.householdId ||
          grant.revokedAt !== null ||
          (grant.expiresAt !== null &&
            (!Number.isFinite(grant.expiresAt.getTime()) || grant.expiresAt <= current))
        ) {
          throw new AgentGrantAuthorizationError("The agent grant is not available.");
        }
        const generated = generateAgentCredential();
        options.storage.agentCredentials().create({
          id: generated.id,
          grantId: grant.id,
          tokenDigest: generated.tokenDigest,
          createdAt: current.toISOString(),
          actor: identity,
        });
        return Object.freeze({
          token: generated.token,
          credentialId: generated.id,
          grantId: grant.id,
          agentId: grant.agentId,
        });
      });
    },
    async revoke(request: RevokeAgentCredentialServiceRequest): Promise<AgentCredential> {
      const input = Object.freeze({
        accessToken: request.accessToken,
        householdId: request.householdId,
        credentialId: request.credentialId,
      });
      const identity = await options.verifier.authenticate(input.accessToken);
      return options.storage.transaction(() => {
        assertOwner(options.storage, input.householdId, identity);
        return options.storage.agentCredentials().revoke({
          id: input.credentialId,
          householdId: input.householdId,
          revokedAt: nowIso(now),
          actor: identity,
        });
      });
    },
    async list(request: ListAgentCredentialServiceRequest): Promise<ListAgentCredentialsResult> {
      const input = Object.freeze({
        accessToken: request.accessToken,
        householdId: request.householdId,
        grantId: request.grantId,
        ...(request.cursor === undefined ? {} : { cursor: request.cursor }),
      });
      const identity = await options.verifier.authenticate(input.accessToken);
      return options.storage.transaction(() => {
        assertOwner(options.storage, input.householdId, identity);
        const grant = options.storage.agentGrants().get(input.grantId);
        if (!grant || grant.householdId !== input.householdId) {
          throw new AgentCredentialAuthorizationError("The agent grant is not available.");
        }
        return options.storage.agentCredentials().list({
          householdId: input.householdId,
          grantId: input.grantId,
          cursor: input.cursor,
        });
      });
    },
  });
}

function assertOwner(
  storage: AgentCredentialServiceStorage,
  householdId: string,
  identity: Readonly<{ issuer: string; subject: string }>,
): void {
  const membership = storage.getMembership({
    householdId,
    issuer: identity.issuer,
    subject: identity.subject,
  });
  if (!membership || membership.householdId !== householdId || membership.role !== "owner") {
    throw new AgentCredentialAuthorizationError(
      "Only a household owner may manage agent credentials.",
    );
  }
}

function assertGrantOwner(
  storage: AgentCredentialServiceStorage,
  householdId: string,
  identity: Readonly<{ issuer: string; subject: string }>,
): void {
  const membership = storage.getMembership({
    householdId,
    issuer: identity.issuer,
    subject: identity.subject,
  });
  if (!membership || membership.householdId !== householdId || membership.role !== "owner") {
    throw new AgentGrantAuthorizationError("Only a household owner may issue agent credentials.");
  }
}

function nowIso(clock: () => string | Date): string {
  const value = clock();
  return (value instanceof Date ? value : new Date(value)).toISOString();
}
