import type {
  ProviderAccountMapping,
  ProviderAccountMappingInput,
  SaveProviderAccountMappingResult,
} from "../storage/provider-account-mappings.ts";
import type { ProviderStagedStatus } from "../storage/provider-staged-status.ts";
import {
  householdRoles,
  type HouseholdRole,
  type VerifiedAccessIdentity,
} from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";

export class ProviderMappingAccessDeniedError extends Error {
  override name = "ProviderMappingAccessDeniedError";
}
export class ProviderMappingConnectionError extends Error {
  override name = "ProviderMappingConnectionError";
}
export class ProviderMappingSnapshotConflictError extends Error {
  override name = "ProviderMappingSnapshotConflictError";
}
export class ProviderMappingAccountNotFoundError extends Error {
  override name = "ProviderMappingAccountNotFoundError";
}

export type ProviderMappingRequest = Readonly<{
  accessToken: string;
  householdId: string;
  localConnectionId: string;
}>;
export type SaveProviderMappingRequest = ProviderMappingRequest &
  Readonly<{
    providerConnectionId: string;
    providerAccountId: string;
    snapshotId: string;
    ledgerAccountId: string;
    expectedRevision: number;
    requestId: string;
  }>;

type MembershipStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
}>;
type MappingRepository = Readonly<{
  listStaged(
    householdId: string,
    localConnectionId: string,
  ): Promise<ProviderStagedStatus> | ProviderStagedStatus;
  providerAccountMappings(actor: VerifiedAccessIdentity): Readonly<{
    getRequest(householdId: string, requestId: string): ProviderAccountMapping | null;
    saveMapping(
      input: Omit<ProviderAccountMappingInput, "actor">,
    ): Promise<SaveProviderAccountMappingResult> | SaveProviderAccountMappingResult;
  }>;
}>;

async function authorize(
  verifier: AccessIdentityVerifier,
  memberships: MembershipStore,
  request: ProviderMappingRequest,
): Promise<VerifiedAccessIdentity> {
  const actor = await verifier.authenticate(request.accessToken);
  const membership = await memberships.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId: request.householdId,
  });
  if (
    !membership ||
    membership.householdId !== request.householdId ||
    !householdRoles.includes(membership.role) ||
    membership.role !== "owner"
  ) {
    throw new ProviderMappingAccessDeniedError(
      "Household owner access is required for provider account mappings.",
    );
  }
  return actor;
}

export function createProviderMappingService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    memberships: MembershipStore;
    store: MappingRepository;
    now?: () => string;
  }>,
) {
  const now = options.now ?? (() => new Date().toISOString());
  async function staged(request: ProviderMappingRequest): Promise<ProviderStagedStatus> {
    await authorize(options.verifier, options.memberships, request);
    return options.store.listStaged(request.householdId, request.localConnectionId);
  }
  async function save(
    request: SaveProviderMappingRequest,
  ): Promise<SaveProviderAccountMappingResult> {
    const actor = await authorize(options.verifier, options.memberships, request);
    const mappings = options.store.providerAccountMappings(actor);
    const previous = mappings.getRequest(request.householdId, request.requestId);
    if (previous) {
      return mappings.saveMapping({
        householdId: request.householdId,
        localConnectionId: request.localConnectionId,
        providerConnectionId: request.providerConnectionId,
        providerAccountId: request.providerAccountId,
        ledgerAccountId: request.ledgerAccountId,
        currency: previous.currency,
        sourceSnapshotId: request.snapshotId,
        observedAt: previous.observedAt,
        mappedAt: now(),
        expectedRevision: request.expectedRevision,
        requestId: request.requestId,
      });
    }
    const status = await options.store.listStaged(request.householdId, request.localConnectionId);
    if (status.connectionState !== "connected")
      throw new ProviderMappingConnectionError("Provider connection is not connected.");
    if (!status.latestSnapshotId || request.snapshotId !== status.latestSnapshotId) {
      throw new ProviderMappingSnapshotConflictError(
        "Provider observations changed; review the latest staged snapshot before mapping.",
      );
    }
    const account = status.accounts.find(
      (candidate) =>
        candidate.providerConnectionId === request.providerConnectionId &&
        candidate.providerAccountId === request.providerAccountId,
    );
    if (!account)
      throw new ProviderMappingAccountNotFoundError(
        "Provider account is not present in the requested staged snapshot.",
      );
    return mappings.saveMapping({
      householdId: request.householdId,
      localConnectionId: request.localConnectionId,
      providerConnectionId: request.providerConnectionId,
      providerAccountId: request.providerAccountId,
      ledgerAccountId: request.ledgerAccountId,
      currency: account.currency,
      sourceSnapshotId: account.snapshotId,
      observedAt: account.observedAt,
      mappedAt: now(),
      expectedRevision: request.expectedRevision,
      requestId: request.requestId,
    });
  }
  return Object.freeze({ listStaged: staged, save });
}
