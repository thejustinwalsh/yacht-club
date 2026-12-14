import type { AccessIdentityVerifier } from "./access.ts";
import type {
  AgentGrant,
  Capability,
  HouseholdRole,
  VerifiedAccessIdentity,
} from "../security/access.ts";
import { AgentGrantConflictError, type AgentGrantStore } from "../storage/agent-grants.ts";

export { AgentGrantConflictError } from "../storage/agent-grants.ts";

export class AgentGrantAuthorizationError extends Error {
  override name = "AgentGrantAuthorizationError";
}

type Membership = Readonly<{ householdId: string; role: HouseholdRole }>;
type GrantStore = Pick<AgentGrantStore, "create" | "get" | "list" | "revoke">;

export type AgentGrantServiceStorage = Readonly<{
  transaction<T>(work: () => T): T;
  getMembership(
    input: Readonly<{
      householdId: string;
      issuer: string;
      subject: string;
    }>,
  ): Membership | null;
  agentGrants(): GrantStore;
}>;

export type CreateAgentGrantServiceRequest = Readonly<{
  accessToken: string;
  householdId: string;
  id: string;
  agentId: string;
  principal: Readonly<{ issuer: string; subject: string }>;
  capabilities: readonly Capability[];
  expiresAt: string | null;
}>;
export type AgentGrantServiceListRequest = Readonly<{
  accessToken: string;
  householdId: string;
}>;
export type AgentGrantServiceRevokeRequest = Readonly<{
  accessToken: string;
  householdId: string;
  id: string;
}>;

export function createAgentGrantService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    storage: AgentGrantServiceStorage;
    now?: () => string;
  }>,
) {
  const now = options.now ?? (() => new Date().toISOString());

  return Object.freeze({
    async create(request: CreateAgentGrantServiceRequest): Promise<AgentGrant> {
      const input = snapshotCreate(request);
      const identity = await options.verifier.authenticate(input.accessToken);
      return options.storage.transaction(() => {
        assertOwner(options.storage, input.householdId, identity);
        const target = options.storage.getMembership({
          householdId: input.householdId,
          issuer: input.principal.issuer,
          subject: input.principal.subject,
        });
        if (
          !target ||
          target.householdId !== input.householdId ||
          !allows(target.role, input.capabilities)
        ) {
          throw new AgentGrantAuthorizationError(
            "The grant exceeds the target household membership.",
          );
        }
        const grants = options.storage.agentGrants();
        const existing = grants.get(input.id);
        if (existing !== null) {
          if (!sameGrant(existing, input)) {
            throw new AgentGrantConflictError(
              "Agent grant id is already used by a different grant.",
            );
          }
          return existing;
        }
        return grants.create({
          id: input.id,
          agentId: input.agentId,
          householdId: input.householdId,
          issuer: input.principal.issuer,
          subject: input.principal.subject,
          capabilities: input.capabilities,
          expiresAt: input.expiresAt,
          createdAt: instant(now()),
          actor: identity,
        });
      });
    },

    async list(request: AgentGrantServiceListRequest): Promise<readonly AgentGrant[]> {
      const input = snapshotScope(request);
      const identity = await options.verifier.authenticate(input.accessToken);
      return options.storage.transaction(() => {
        assertOwner(options.storage, input.householdId, identity);
        return options.storage.agentGrants().list(input.householdId);
      });
    },

    async revoke(request: AgentGrantServiceRevokeRequest): Promise<AgentGrant> {
      const input = snapshotRevoke(request);
      const identity = await options.verifier.authenticate(input.accessToken);
      return options.storage.transaction(() => {
        assertOwner(options.storage, input.householdId, identity);
        const grants = options.storage.agentGrants();
        const existing = grants.get(input.id);
        if (existing === null || existing.householdId !== input.householdId) {
          throw new AgentGrantAuthorizationError(
            "The agent grant is not available in this household.",
          );
        }
        if (existing.revokedAt !== null) return existing;
        return grants.revoke({
          id: input.id,
          householdId: input.householdId,
          revokedAt: instant(now()),
          actor: identity,
        });
      });
    },
  });
}

function assertOwner(
  storage: AgentGrantServiceStorage,
  householdId: string,
  identity: VerifiedAccessIdentity,
): void {
  const membership = storage.getMembership({
    householdId,
    issuer: identity.issuer,
    subject: identity.subject,
  });
  if (!membership || membership.householdId !== householdId || membership.role !== "owner") {
    throw new AgentGrantAuthorizationError("Only a household owner may manage agent grants.");
  }
}

function allows(role: HouseholdRole, values: readonly Capability[]): boolean {
  if (role === "read-only") return values.every((value) => value === "read");
  return role === "owner" || role === "editor";
}

function snapshotCreate(request: CreateAgentGrantServiceRequest) {
  return Object.freeze({
    accessToken: request.accessToken,
    householdId: request.householdId,
    id: request.id,
    agentId: request.agentId,
    principal: Object.freeze({ ...request.principal }),
    capabilities: Object.freeze([...request.capabilities]),
    expiresAt: request.expiresAt,
  });
}

function snapshotScope(request: AgentGrantServiceListRequest) {
  return Object.freeze({ accessToken: request.accessToken, householdId: request.householdId });
}

function snapshotRevoke(request: AgentGrantServiceRevokeRequest) {
  return Object.freeze({
    accessToken: request.accessToken,
    householdId: request.householdId,
    id: request.id,
  });
}

function sameGrant(existing: AgentGrant, input: ReturnType<typeof snapshotCreate>): boolean {
  return (
    existing.agentId === input.agentId &&
    existing.householdId === input.householdId &&
    existing.issuer === input.principal.issuer &&
    existing.subject === input.principal.subject &&
    JSON.stringify(existing.capabilities) === JSON.stringify([...input.capabilities].sort()) &&
    (existing.expiresAt?.toISOString() ?? null) === input.expiresAt
  );
}

function instant(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()))
    throw new TypeError("Grant clock returned an invalid timestamp.");
  return date.toISOString();
}
