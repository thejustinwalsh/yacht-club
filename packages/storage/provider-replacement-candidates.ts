import type { DatabaseSync } from "node:sqlite";

export type ProviderReplacementCandidateScope = Readonly<{
  householdId: string;
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
  ledgerAccountId: string;
  currency: string;
  providerTransactionId: string;
}>;

/** Checks the exact active, unpaired source scope exposed by replacement search. */
export function hasActiveProviderReplacementCandidate(
  database: DatabaseSync,
  scope: ProviderReplacementCandidateScope,
): boolean {
  const row = database
    .prepare(
      `SELECT 1 AS present
       FROM provider_ledger_import_provenance p
       JOIN ledger_source_observations s
         ON s.household_id=p.household_id AND s.source_id=p.source_id
       WHERE p.household_id=? AND p.local_connection_id=? AND p.provider_connection_id=?
         AND p.provider_account_id=? AND p.provider_transaction_id<>?
         AND s.account_id=? AND s.currency=?
         AND NOT EXISTS (
           SELECT 1 FROM ledger_source_observations newer
           WHERE newer.household_id=s.household_id AND newer.supersedes_source_id=s.source_id
         )
         AND NOT EXISTS (
           SELECT 1 FROM ledger_reconciliation_pairs pair
           WHERE pair.household_id=s.household_id
             AND (pair.debit_source_id=s.source_id OR pair.credit_source_id=s.source_id)
         )
       LIMIT 1`,
    )
    .get(
      scope.householdId,
      scope.localConnectionId,
      scope.providerConnectionId,
      scope.providerAccountId,
      scope.providerTransactionId,
      scope.ledgerAccountId,
      scope.currency,
    );
  return row !== undefined;
}
