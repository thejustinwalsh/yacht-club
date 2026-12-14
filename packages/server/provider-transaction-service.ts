import type {
  ProviderLedgerImportApproval,
  ProviderLedgerImportInput,
  ProviderLedgerImportResult,
} from "../storage/provider-ledger-import.ts";
import type {
  ProviderStagedTransactionsInput,
  ProviderStagedTransactionsPage,
} from "../storage/provider-staged-transactions.ts";
import type { HouseholdRole, VerifiedAccessIdentity } from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";

export class ProviderTransactionAccessDeniedError extends Error {
  override name = "ProviderTransactionAccessDeniedError";
}

export type ProviderTransactionRequest = Readonly<{
  accessToken: string;
  householdId: string;
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
  snapshotId?: string;
  cursor?: string;
  pageSize?: number;
  replacementQuery?: string;
}>;

export type ProviderTransactionApproval = ProviderLedgerImportApproval;

export type ProviderTransactionCommitRequest = Omit<ProviderLedgerImportInput, "actor"> &
  Readonly<{ accessToken: string }>;

export type ProviderTransactionRepository = Readonly<{
  listStagedTransactions(
    input: ProviderStagedTransactionsInput,
  ): Promise<ProviderStagedTransactionsPage> | ProviderStagedTransactionsPage;
  commitProviderLedgerImport(
    input: Omit<ProviderLedgerImportInput, "actor">,
    actor: VerifiedAccessIdentity,
  ): Promise<ProviderLedgerImportResult> | ProviderLedgerImportResult;
}>;

type MembershipStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
}>;

async function authorize(
  verifier: AccessIdentityVerifier,
  memberships: MembershipStore,
  householdId: string,
  accessToken: string,
): Promise<VerifiedAccessIdentity> {
  const actor = await verifier.authenticate(accessToken);
  const membership = await memberships.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId,
  });
  if (!membership || membership.householdId !== householdId || membership.role !== "owner") {
    throw new ProviderTransactionAccessDeniedError(
      "Household owner access is required to review provider transactions.",
    );
  }
  return actor;
}

export function createProviderTransactionService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    memberships: MembershipStore;
    repository: ProviderTransactionRepository;
  }>,
) {
  async function listStagedTransactions(
    request: ProviderTransactionRequest,
  ): Promise<ProviderStagedTransactionsPage> {
    await authorize(
      options.verifier,
      options.memberships,
      request.householdId,
      request.accessToken,
    );
    const { accessToken: _accessToken, ...input } = request;
    return options.repository.listStagedTransactions(input);
  }

  async function commitProviderLedgerImport(
    request: ProviderTransactionCommitRequest,
  ): Promise<ProviderLedgerImportResult> {
    const actor = await authorize(
      options.verifier,
      options.memberships,
      request.householdId,
      request.accessToken,
    );
    const { accessToken: _accessToken, ...input } = request;
    return options.repository.commitProviderLedgerImport(input, actor);
  }

  return Object.freeze({
    listStagedTransactions,
    commitProviderLedgerImport,
  });
}
