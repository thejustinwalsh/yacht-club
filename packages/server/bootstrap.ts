import type { AuditActor, HouseholdMembership, StorageDatabase } from "../storage/index.ts";

export type OperatorBootstrapConfig = Readonly<{
  householdId: string;
  ownerIssuer: string;
  ownerSubject: string;
}>;

function required(value: string, label: string): string {
  if (!value.trim()) throw new TypeError(`${label} is required.`);
  return value;
}

/**
 * The operator deliberately supplies this once during deployment. It never
 * derives an owner from a request, email claim, or development default.
 */
export function bootstrapConfiguredOwner(
  storage: Pick<StorageDatabase, "bootstrapMembership">,
  config: OperatorBootstrapConfig,
): HouseholdMembership {
  const householdId = required(config.householdId, "Household id");
  const issuer = required(config.ownerIssuer, "Bootstrap owner issuer");
  const subject = required(config.ownerSubject, "Bootstrap owner subject");
  const actor: AuditActor = { issuer, subject };
  return storage.bootstrapMembership({
    householdId,
    issuer,
    subject,
    role: "owner",
    actor,
  });
}
