import { createHmac, randomUUID } from "node:crypto";
import type { ProviderConnectionRepository } from "../storage/provider-connections.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type { HouseholdRole, VerifiedAccessIdentity } from "../security/access.ts";
import { sealProviderSecret } from "./provider-secrets.ts";
import { SimpleFinTransport, validateSetupToken } from "./simplefin.ts";

export class ProviderConnectionAccessDeniedError extends Error {
  override name = "ProviderConnectionAccessDeniedError";
}
export class ProviderConnectionClaimUncertainError extends Error {
  override name = "ProviderConnectionClaimUncertainError";
}
export class ProviderConnectionClaimsDisabledError extends Error {
  override name = "ProviderConnectionClaimsDisabledError";
}
export class ProviderConnectionInvalidTokenError extends Error {
  override name = "ProviderConnectionInvalidTokenError";
}
export class ProviderConnectionNotFoundError extends Error {
  override name = "ProviderConnectionNotFoundError";
}

type Request = Readonly<{ accessToken: string; householdId: string }>;
type MembershipStore = {
  getMembership(input: {
    issuer: string;
    subject: string;
    householdId: string;
  }):
    | { householdId: string; role: HouseholdRole }
    | null
    | Promise<{ householdId: string; role: HouseholdRole } | null>;
};

/** Server-only orchestration. A durable claim marker always precedes the one-shot POST. */
export function createProviderConnectionService(options: {
  verifier: AccessIdentityVerifier;
  memberships: MembershipStore;
  connections: (actor: VerifiedAccessIdentity) => ProviderConnectionRepository;
  loadKey: () => Uint8Array;
  /** Disable one-shot provider claims in synthetic deployments. */
  claimsEnabled?: boolean;
  transport?: SimpleFinTransport;
  now?: () => string;
}) {
  const transport = options.transport ?? new SimpleFinTransport();
  const now = options.now ?? (() => new Date().toISOString());
  async function authorize(request: Request) {
    const identity = await options.verifier.authenticate(request.accessToken);
    const membership = await options.memberships.getMembership({
      issuer: identity.issuer,
      subject: identity.subject,
      householdId: request.householdId,
    });
    if (
      !membership ||
      membership.householdId !== request.householdId ||
      membership.role !== "owner"
    ) {
      throw new ProviderConnectionAccessDeniedError(
        "Household owner access is required to manage connections.",
      );
    }
    return identity;
  }
  return {
    async list(request: Request) {
      const scope = {
        accessToken: request.accessToken,
        householdId: request.householdId,
      };
      const actor = await authorize(scope);
      const connections = options.connections(actor);
      return connections.listConnections(scope.householdId);
    },
    async connect(request: Request & { setupToken: string }) {
      const scope = {
        accessToken: request.accessToken,
        householdId: request.householdId,
        setupToken: request.setupToken,
      };
      const actor = await authorize(scope);
      if (options.claimsEnabled === false) {
        throw new ProviderConnectionClaimsDisabledError(
          "SimpleFIN setup-token claims are disabled in this synthetic environment.",
        );
      }
      const connections = options.connections(actor);
      let claimUrl: URL;
      try {
        claimUrl = validateSetupToken(scope.setupToken);
      } catch {
        throw new ProviderConnectionInvalidTokenError("Invalid setup token.");
      }
      // Validate the key and identity before consuming a single-use setup token.
      const key = Buffer.from(options.loadKey());
      const connectionId = randomUUID();
      const identity = {
        householdId: scope.householdId,
        connectionId,
        provider: "simplefin" as const,
      };
      try {
        sealProviderSecret("preflight", identity, key);
        const fingerprint = createHmac("sha256", key)
          .update("simplefin-claim\0")
          .update(claimUrl.href)
          .digest("hex");
        connections.beginClaim(scope.householdId, connectionId, fingerprint, now());
        try {
          const credential = await transport.claimSetupToken(scope.setupToken);
          const encrypted = sealProviderSecret(JSON.stringify(credential), identity, key);
          return connections.completeClaim(scope.householdId, connectionId, encrypted, now());
        } catch {
          // A timeout can mean the provider consumed the token. Never retry this POST.
          connections.failClaim(scope.householdId, connectionId, now());
          throw new ProviderConnectionClaimUncertainError(
            "The connection could not be completed. Create a new SimpleFIN setup token to reconnect.",
          );
        }
      } finally {
        key.fill(0);
      }
    },
    async disconnect(request: Request & { connectionId: string }) {
      const scope = {
        accessToken: request.accessToken,
        householdId: request.householdId,
        connectionId: request.connectionId,
      };
      const actor = await authorize(scope);
      const connections = options.connections(actor);
      // Removes local access; provider-side revocation is a separate hosted action.
      if (
        !connections
          .listConnections(scope.householdId)
          .some((row) => row.connectionId === scope.connectionId)
      ) {
        throw new ProviderConnectionNotFoundError("Connection not found.");
      }
      return connections.disconnect(scope.householdId, scope.connectionId, now());
    },
    async linkingReadiness(
      request: Request,
    ): Promise<{ ready: boolean; reason?: "synthetic-environment" | "encryption-unavailable" }> {
      const scope = {
        accessToken: request.accessToken,
        householdId: request.householdId,
      };
      await authorize(scope);
      if (options.claimsEnabled === false) {
        return {
          ready: false,
          reason: "synthetic-environment",
        };
      }
      let key: Buffer | undefined;
      try {
        key = Buffer.from(options.loadKey());
        sealProviderSecret(
          "preflight",
          {
            householdId: scope.householdId,
            connectionId: "simplefin-linking-readiness",
            provider: "simplefin",
          },
          key,
        );
        return { ready: true };
      } catch {
        return { ready: false, reason: "encryption-unavailable" };
      } finally {
        key?.fill(0);
      }
    },
  };
}
