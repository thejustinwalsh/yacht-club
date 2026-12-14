import type { AccessIdentityVerifier } from "./access.ts";
import type { StorageDatabase } from "../storage/index.ts";
import { householdRoles } from "../security/access.ts";
import { alpacaCredentialsConfigured, saveAlpacaCredentials } from "./alpaca-credentials.ts";

export class AlpacaCredentialAuthorizationError extends Error {
  override name = "AlpacaCredentialAuthorizationError";
}

export function createAlpacaCredentialService(options: {
  verifier: AccessIdentityVerifier;
  storage: Pick<StorageDatabase, "getMembership">;
  filePath: string | undefined;
  environment: Record<string, string | undefined>;
}) {
  async function authorize(accessToken: string, householdId: string) {
    const actor = await options.verifier.authenticate(accessToken);
    const membership = options.storage.getMembership({ ...actor, householdId });
    if (!membership || !householdRoles.includes(membership.role) || membership.role !== "owner")
      throw new AlpacaCredentialAuthorizationError("Household owner access is required.");
  }
  return Object.freeze({
    async read(input: { accessToken: string; householdId: string }) {
      await authorize(input.accessToken, input.householdId);
      return Object.freeze({
        configured: alpacaCredentialsConfigured({
          filePath: options.filePath,
          environment: options.environment,
        }),
      });
    },
    async save(input: { accessToken: string; householdId: string; credentials: unknown }) {
      await authorize(input.accessToken, input.householdId);
      saveAlpacaCredentials({
        filePath: options.filePath,
        environment: options.environment,
        credentials: input.credentials,
      });
      return Object.freeze({ configured: true });
    },
  });
}
