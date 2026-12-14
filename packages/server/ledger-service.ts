import type { ProviderAccountBalancesProjection } from "../storage/provider-account-balances.ts";
import { createHash } from "node:crypto";
import type {
  LedgerPairDto,
  LedgerSourceTransactionDto,
} from "../domain/src/ledger-reconciliation.ts";
import type {
  Account,
  AuditActor,
  LedgerImportResult,
  LedgerReconciliationPair,
  LedgerSourceObservation,
} from "../storage/index.ts";
import {
  householdRoles,
  type HouseholdRole,
  type VerifiedAccessIdentity,
} from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";

export type LedgerActor = VerifiedAccessIdentity;

export type LedgerServiceRequest = Readonly<{
  accessToken: string;
  householdId: string;
}>;

export type LedgerStore = Readonly<{
  transaction<T>(work: () => T): T;
  getProviderAccountBalances?(householdId: string): ProviderAccountBalancesProjection;
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ): Readonly<{ householdId: string; role: HouseholdRole }> | null;
  listAccounts(householdId: string): Promise<readonly Account[]> | readonly Account[];
  createAccount(
    input: Readonly<{
      householdId: string;
      id: string;
      name: string;
      kind: string;
      currency: string;
      actor: AuditActor;
    }>,
  ): Account;
  listLedgerSources(
    householdId: string,
  ): Promise<readonly LedgerSourceObservation[]> | readonly LedgerSourceObservation[];
  listLedgerPairs(
    householdId: string,
  ): Promise<readonly LedgerReconciliationPair[]> | readonly LedgerReconciliationPair[];
  importLedger(
    input: Readonly<{
      householdId: string;
      actor: AuditActor;
      requestId?: string;
      transactions: readonly LedgerSourceTransactionDto[];
      pairs: readonly LedgerPairDto[];
    }>,
  ): LedgerImportResult;
}>;

export type HouseholdLedger = Readonly<{
  householdId: string;
  role: HouseholdRole;
  accounts: readonly Account[];
  sources: readonly LedgerSourceObservation[];
  pairs: readonly LedgerReconciliationPair[];
  balances?: ProviderAccountBalancesProjection;
}>;

export class LedgerAuthorizationError extends Error {
  override name = "LedgerAuthorizationError";
}

function required(value: string, label: string): string {
  if (!value.trim()) throw new TypeError(`${label} is required.`);
  return value;
}

async function authorize(
  verifier: AccessIdentityVerifier,
  store: LedgerStore,
  request: LedgerServiceRequest,
  write: boolean,
): Promise<Readonly<{ actor: LedgerActor; role: HouseholdRole }>> {
  const householdId = required(request.householdId, "Household id");
  const actor = await verifier.authenticate(request.accessToken);
  const membership = await store.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId,
  });
  if (
    !membership ||
    membership.householdId !== householdId ||
    !householdRoles.includes(membership.role)
  ) {
    throw new LedgerAuthorizationError(
      "The authenticated identity cannot access this household ledger.",
    );
  }
  if (write && membership.role === "read-only") {
    throw new LedgerAuthorizationError("Read-only household access cannot change the ledger.");
  }
  return { actor, role: membership.role };
}

function authorizeCurrent(
  store: LedgerStore,
  householdId: string,
  actor: LedgerActor,
  write: boolean,
): Readonly<{ actor: LedgerActor; role: HouseholdRole }> {
  const membership = store.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId,
  });
  if (
    !membership ||
    membership.householdId !== householdId ||
    !householdRoles.includes(membership.role)
  ) {
    throw new LedgerAuthorizationError(
      "The authenticated identity cannot access this household ledger.",
    );
  }
  if (write && membership.role === "read-only") {
    throw new LedgerAuthorizationError("Read-only household access cannot change the ledger.");
  }
  return { actor, role: membership.role };
}

function snapshot<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return Object.freeze(value.map((item) => snapshot(item))) as T;
  const copy: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>))
    copy[key] = snapshot(item);
  return Object.freeze(copy) as T;
}

/** Stable, non-guessable account identity derived from a client retry key. */
export function accountIdForRequest(householdId: string, requestId: string): string {
  required(householdId, "Household id");
  required(requestId, "Account request id");
  return `account-${createHash("sha256").update(householdId).update("\0").update(requestId).digest("hex").slice(0, 32)}`;
}

export function createLedgerService(
  options: Readonly<{ verifier: AccessIdentityVerifier; store: LedgerStore }>,
) {
  const getLedger = async (request: LedgerServiceRequest): Promise<HouseholdLedger> => {
    const input = { householdId: request.householdId, accessToken: request.accessToken };
    const authorized = await authorize(options.verifier, options.store, input, false);
    const [accounts, sources, pairs] = await Promise.all([
      options.store.listAccounts(input.householdId),
      options.store.listLedgerSources(input.householdId),
      options.store.listLedgerPairs(input.householdId),
    ]);
    return options.store.transaction(() => {
      const current = authorizeCurrent(options.store, input.householdId, authorized.actor, false);
      const balances = options.store.getProviderAccountBalances?.(input.householdId);
      return Object.freeze({
        householdId: input.householdId,
        role: current.role,
        accounts,
        sources,
        pairs,
        ...(balances ? { balances } : {}),
      });
    });
  };

  const createAccount = async (
    request: LedgerServiceRequest &
      Readonly<{
        requestId: string;
        name: string;
        kind: string;
        currency: string;
      }>,
  ): Promise<HouseholdLedger & Readonly<{ account: Account }>> => {
    const frozen = snapshot(request);
    const authorized = await authorize(options.verifier, options.store, frozen, true);
    const account = options.store.transaction(() => {
      const current = authorizeCurrent(options.store, frozen.householdId, authorized.actor, true);
      return options.store.createAccount({
        householdId: frozen.householdId,
        id: accountIdForRequest(frozen.householdId, frozen.requestId),
        name: frozen.name,
        kind: frozen.kind,
        currency: frozen.currency,
        actor: current.actor,
      });
    });
    const ledger = await getLedger(frozen);
    return Object.freeze({ ...ledger, account });
  };

  const importLedger = async (
    request: LedgerServiceRequest &
      Readonly<{
        requestId?: string;
        transactions: readonly LedgerSourceTransactionDto[];
        pairs: readonly LedgerPairDto[];
      }>,
  ): Promise<HouseholdLedger & Readonly<{ importResult: LedgerImportResult }>> => {
    const frozen = snapshot(request);
    const authorized = await authorize(options.verifier, options.store, frozen, true);
    const importResult = options.store.transaction(() => {
      const current = authorizeCurrent(options.store, frozen.householdId, authorized.actor, true);
      return options.store.importLedger({
        householdId: frozen.householdId,
        actor: current.actor,
        requestId: frozen.requestId,
        transactions: frozen.transactions,
        pairs: frozen.pairs,
      });
    });
    const ledger = await getLedger(frozen);
    return Object.freeze({ ...ledger, importResult });
  };

  const getAccountStatus = async (request: LedgerServiceRequest) => {
    const input = { householdId: request.householdId, accessToken: request.accessToken };
    const authorized = await authorize(options.verifier, options.store, input, false);
    const accounts = await options.store.listAccounts(input.householdId);
    return options.store.transaction(() => {
      const current = authorizeCurrent(options.store, input.householdId, authorized.actor, false);
      return {
        householdId: input.householdId,
        role: current.role,
        accountCount: accounts.length,
      };
    });
  };

  return Object.freeze({ getLedger, getAccountStatus, createAccount, importLedger });
}
