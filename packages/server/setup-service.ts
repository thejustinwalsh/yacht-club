import {
  evaluateSetupCompleteness,
  isSupportedHouseholdTimeZone,
  InvalidSetupInputError,
  type ObservedBalanceCandidate,
  type SetupDraftDto,
} from "../domain/src/setup.ts";
import { parseSetupDraft } from "../domain/src/setup-validation.ts";
import type { ProviderAccountBalancesProjection } from "../storage/provider-account-balances.ts";
import type {
  Account,
  CompleteSetupResult,
  CurrentPaycheckAllocation,
  HouseholdPlanSnapshot,
  ProviderDataHealth,
  SetupSaveReceipt,
} from "../storage/index.ts";
import { SetupDraftRevisionConflictError } from "../storage/index.ts";
import {
  householdRoles,
  type HouseholdRole,
  type VerifiedAccessIdentity,
} from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import { createHash } from "node:crypto";
import {
  parsePreparedBudgetImportDraft,
  type DiscardPreparedBudgetReviewInput,
  type PreparedBudgetReview,
  type PreparedBudgetStageUpdate,
} from "../domain/src/household-draft-preparation.ts";

export type { ObservedBalanceCandidate } from "../domain/src/setup.ts";

export type SetupActor = VerifiedAccessIdentity;

export type StoredSetupDraft = Readonly<{
  householdId: string;
  draft: SetupDraftDto;
  revision: number;
}>;

export type SetupDraftStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
  getSetupDraft(householdId: string): Promise<StoredSetupDraft | null> | StoredSetupDraft | null;
  getPreparedBudgetReview(householdId: string): PreparedBudgetReview | null;
  getPreparedBudgetReviewById(householdId: string, id: string): PreparedBudgetReview | null;
  getSetupSaveReceipt?(householdId: string, requestId: string): SetupSaveReceipt | null;
  saveSetupDraft(
    input: Readonly<{
      householdId: string;
      actor: SetupActor;
      expectedRevision: number;
      draft: SetupDraftDto;
      requestId?: string;
      preparedBudgetUpdate?: PreparedBudgetStageUpdate;
    }>,
  ):
    | Promise<
        StoredSetupDraft &
          Readonly<{ replayed?: boolean; preparedBudgetReview: PreparedBudgetReview | null }>
      >
    | (StoredSetupDraft &
        Readonly<{ replayed?: boolean; preparedBudgetReview: PreparedBudgetReview | null }>);
  discardPreparedBudgetReview(
    input: Readonly<{
      householdId: string;
      expectedStageId: string;
      requestId: string;
      actor: SetupActor;
    }>,
  ): boolean;
  getHouseholdPlan(
    householdId: string,
  ): Promise<HouseholdPlanSnapshot | null> | HouseholdPlanSnapshot | null;
  getCurrentPaycheckAllocation(
    householdId: string,
    setupRevision: number,
    asOfOn: string,
  ): Promise<CurrentPaycheckAllocation | null> | CurrentPaycheckAllocation | null;
  getProviderDataHealth?(
    householdId: string,
    nowMs?: number,
  ): Promise<ProviderDataHealth | null> | ProviderDataHealth | null;
  completeSetup(
    input: Readonly<{
      householdId: string;
      expectedRevision: number;
      actor: SetupActor;
    }>,
  ): Promise<CompleteSetupResult> | CompleteSetupResult;
  listAccounts?(householdId: string): readonly Account[];
  getProviderAccountBalances?(
    householdId: string,
    options?: Readonly<{ nowMs?: number }>,
  ): ProviderAccountBalancesProjection;
  transaction?<T>(work: () => T): T;
}>;

export type SetupServiceRequest = Readonly<{
  accessToken: string;
  householdId: string;
}>;

export type SaveSetupRequest = SetupServiceRequest &
  Readonly<{
    expectedRevision: number;
    draft: SetupDraftDto;
    requestId?: string;
    preparedBudgetUpdate?: PreparedBudgetStageUpdate;
  }>;

export type AuthorizedSetup = Readonly<{
  householdId: string;
  role: HouseholdRole;
  draft: SetupDraftDto | null;
  revision: number | null;
  completion: Readonly<{ setupRevision: number; completedAt: string }> | null;
  observedBalanceCandidates?: readonly ObservedBalanceCandidate[];
  preparedBudgetReview: PreparedBudgetReview | null;
}>;

export type DiscardPreparedBudgetRequest = SetupServiceRequest & DiscardPreparedBudgetReviewInput;

export type AuthorizedHouseholdPlan = Readonly<{
  householdId: string;
  role: HouseholdRole;
  plan: HouseholdPlanSnapshot | null;
  currentAllocation?: CurrentPaycheckAllocation | null;
  providerDataHealth?: ProviderDataHealth | null;
}>;

export class SetupAuthorizationError extends Error {
  override name = "SetupAuthorizationError";
}

export class SetupAccountsRequiredError extends Error {
  override name = "SetupAccountsRequiredError";
}

export class SetupObservedBalanceConflictError extends Error {
  override name = "SetupObservedBalanceConflictError";
}

export class SetupObservedBalanceUnavailableError extends Error {
  override name = "SetupObservedBalanceUnavailableError";
}

export type AdoptObservedBalanceRequest = SetupServiceRequest &
  Readonly<{
    expectedRevision: number;
    requestId: string;
    accountId: string;
    balanceKind: "available-balance" | "balance";
    expectedSnapshotId: string;
  }>;

function nonEmpty(value: string, label: string) {
  if (!value.trim()) throw new TypeError(`${label} is required.`);
  return value;
}

function rawHasSameObservedFundsContext(previous: SetupDraftDto, value: unknown): boolean {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    JSON.stringify(previous.availableFunds) === JSON.stringify(candidate.availableFunds) &&
    JSON.stringify(previous.asOfOn) === JSON.stringify(candidate.asOfOn) &&
    JSON.stringify(previous.baseCurrency) === JSON.stringify(candidate.baseCurrency) &&
    JSON.stringify(previous.householdTimeZone) === JSON.stringify(candidate.householdTimeZone)
  );
}

function withoutRawAvailableFundsEvidence(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const { availableFundsEvidence: _evidence, ...draft } = value as Record<string, unknown>;
  return draft;
}

function synchronous<T>(value: T | Promise<T>, label: string): T {
  if (value !== null && typeof value === "object" && "then" in value)
    throw new SetupObservedBalanceUnavailableError(
      `${label} must be read synchronously for an atomic observed-balance adoption.`,
    );
  return value as T;
}

function dateInTimeZone(dateTime: string, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(dateTime));
    const part = (name: string) => parts.find((entry) => entry.type === name)?.value;
    const year = part("year");
    const month = part("month");
    const day = part("day");
    return year && month && day ? `${year}-${month}-${day}` : null;
  } catch {
    return null;
  }
}

function adoptionReceiptId(requestId: string): string {
  return `observed-balance-${createHash("sha256").update(requestId).digest("hex").slice(0, 40)}`;
}

function observedBalanceCandidates(
  store: SetupDraftStore,
  householdId: string,
  draft: SetupDraftDto | null,
  nowMs: number,
): readonly ObservedBalanceCandidate[] {
  if (!draft || !store.listAccounts || !store.getProviderAccountBalances) return [];
  const currency = draft.baseCurrency;
  if (currency.status !== "known" || draft.householdTimeZone.status !== "known") return [];
  const accounts = new Map(
    store
      .listAccounts(householdId)
      .filter(
        (account) =>
          account.householdId === householdId &&
          (account.kind === "checking" || account.kind === "savings") &&
          account.currency === currency.value,
      )
      .map((account) => [account.id, account]),
  );
  return store.getProviderAccountBalances(householdId, { nowMs }).accounts.flatMap((balance) => {
    const account = accounts.get(balance.accountId);
    const source = balance.provenance.length === 1 ? balance.provenance[0] : undefined;
    if (
      !account ||
      balance.currency !== currency.value ||
      balance.mappingStatus !== "mapped" ||
      balance.connectionState !== "connected" ||
      balance.syncState !== "complete" ||
      balance.freshness !== "fresh" ||
      balance.reasons.length !== 0 ||
      balance.balanceObservedAt === null ||
      balance.receivedAt === null ||
      !source?.snapshotId
    )
      return [];
    return (
      [
        ["available-balance", balance.availableBalance],
        ["balance", balance.balance],
      ] as const
    ).flatMap(([balanceKind, amount]) =>
      amount !== null && amount.currency === currency.value && BigInt(amount.minor) >= 0n
        ? [
            {
              __typename: "ObservedBalanceCandidate" as const,
              accountId: account.id,
              accountName: account.name,
              balanceKind,
              currency: amount.currency,
              amountMinor: amount.minor,
              observedAt: balance.balanceObservedAt!,
              receivedAt: balance.receivedAt!,
              snapshotId: source.snapshotId!,
            },
          ]
        : [],
    );
  });
}

function currentDateOn(plan: HouseholdPlanSnapshot, now: Date): string | null {
  const timeZone = plan.sourceDraft.householdTimeZone;
  if (timeZone.status !== "known" || !isSupportedHouseholdTimeZone(timeZone.value)) return null;
  const zone = timeZone.value;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function authorize(
  verifier: AccessIdentityVerifier,
  store: SetupDraftStore,
  request: SetupServiceRequest,
  write: boolean,
): Promise<Readonly<{ actor: SetupActor; role: HouseholdRole }>> {
  const householdId = nonEmpty(request.householdId, "Household id");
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
    throw new SetupAuthorizationError("The authenticated identity cannot access this household.");
  }
  if (write && membership.role === "read-only") {
    throw new SetupAuthorizationError("Read-only household access cannot change setup.");
  }
  return { actor, role: membership.role };
}

/**
 * Authorized boundary for resumable setup data. HTTP routing extracts the Access
 * JWT, but this service always verifies it before using any household scope.
 */
export function createSetupService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    store: SetupDraftStore;
    clock?: () => Date;
  }>,
) {
  return Object.freeze({
    async getSetup(request: SetupServiceRequest): Promise<AuthorizedSetup> {
      const authorized = await authorize(options.verifier, options.store, request, false);
      const stored = await options.store.getSetupDraft(request.householdId);
      const plan = await options.store.getHouseholdPlan(request.householdId);
      if (stored && stored.householdId !== request.householdId) {
        throw new SetupAuthorizationError("Setup draft scope mismatch.");
      }
      return Object.freeze({
        householdId: request.householdId,
        role: authorized.role,
        draft: stored?.draft ?? null,
        revision: stored?.revision ?? null,
        completion:
          plan === null
            ? null
            : { setupRevision: plan.setupRevision, completedAt: plan.completedAt },
        preparedBudgetReview:
          authorized.role === "owner"
            ? options.store.getPreparedBudgetReview(request.householdId)
            : null,
        observedBalanceCandidates: observedBalanceCandidates(
          options.store,
          request.householdId,
          stored?.draft ?? null,
          (options.clock ?? (() => new Date()))().getTime(),
        ),
      });
    },

    async saveSetup(
      request: SaveSetupRequest,
    ): Promise<AuthorizedSetup & Readonly<{ replayed: boolean }>> {
      if (!Number.isSafeInteger(request.expectedRevision) || request.expectedRevision < 0) {
        throw new TypeError("Expected setup revision must be a non-negative safe integer.");
      }
      const authorized = await authorize(options.verifier, options.store, request, true);
      const preparedBudgetUpdate = request.preparedBudgetUpdate;
      if (preparedBudgetUpdate !== undefined) {
        if (authorized.role !== "owner")
          throw new SetupAuthorizationError("Only an owner can stage a prepared budget review.");
        if (
          preparedBudgetUpdate.expectedStageId !== null &&
          !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(preparedBudgetUpdate.expectedStageId)
        )
          throw new TypeError("Prepared budget review identifier is invalid.");
        if (preparedBudgetUpdate.budget !== null)
          parsePreparedBudgetImportDraft(preparedBudgetUpdate.budget);
        if (!request.requestId?.trim())
          throw new TypeError("Prepared budget staging requires a stable setup request id.");
      }
      if (request.requestId && options.store.getSetupSaveReceipt) {
        const receipt = options.store.getSetupSaveReceipt(request.householdId, request.requestId);
        if (receipt) {
          const replayEvidence = request.draft.availableFundsEvidence;
          const preserveReceiptEvidence =
            replayEvidence !== undefined &&
            receipt.draft.availableFundsEvidence !== undefined &&
            JSON.stringify(replayEvidence) ===
              JSON.stringify(receipt.draft.availableFundsEvidence) &&
            rawHasSameObservedFundsContext(receipt.draft, request.draft);
          const replayDraft = parseSetupDraft(
            replayEvidence !== undefined && !preserveReceiptEvidence
              ? withoutRawAvailableFundsEvidence(request.draft)
              : request.draft,
          );
          if (
            receipt.expectedRevision === request.expectedRevision &&
            receipt.updatedBy.issuer === authorized.actor.issuer &&
            receipt.updatedBy.subject === authorized.actor.subject &&
            JSON.stringify(receipt.draft) === JSON.stringify(replayDraft) &&
            receipt.preparedBudgetUpdateJson ===
              JSON.stringify(preparedBudgetUpdate ?? { action: "preserve" })
          ) {
            const plan = await options.store.getHouseholdPlan(request.householdId);
            return Object.freeze({
              householdId: request.householdId,
              role: authorized.role,
              draft: receipt.draft,
              revision: receipt.revision,
              completion:
                plan === null
                  ? null
                  : { setupRevision: plan.setupRevision, completedAt: plan.completedAt },
              replayed: true,
              preparedBudgetReview:
                authorized.role === "owner" && receipt.preparedBudgetStageId
                  ? options.store.getPreparedBudgetReviewById(
                      request.householdId,
                      receipt.preparedBudgetStageId,
                    )
                  : null,
              observedBalanceCandidates: observedBalanceCandidates(
                options.store,
                request.householdId,
                receipt.draft,
                (options.clock ?? (() => new Date()))().getTime(),
              ),
            });
          }
        }
      }
      const previous = await options.store.getSetupDraft(request.householdId);
      const incomingEvidence = request.draft.availableFundsEvidence;
      const previousEvidence = previous?.draft.availableFundsEvidence;
      const preserveEvidence =
        incomingEvidence !== undefined &&
        previous !== null &&
        previousEvidence !== undefined &&
        JSON.stringify(incomingEvidence) === JSON.stringify(previousEvidence) &&
        rawHasSameObservedFundsContext(previous.draft, request.draft);
      const candidate = parseSetupDraft(
        incomingEvidence !== undefined && !preserveEvidence
          ? withoutRawAvailableFundsEvidence(request.draft)
          : request.draft,
      );
      const draft = candidate;
      if (
        draft.householdTimeZone.status !== "not-entered" &&
        !isSupportedHouseholdTimeZone(draft.householdTimeZone.value)
      )
        throw new InvalidSetupInputError("Enter a valid household time zone.");
      // Domain validation occurs before persistence; storage remains responsible
      // for atomic revision comparison and audit persistence.
      evaluateSetupCompleteness(draft);
      const stored = await options.store.saveSetupDraft({
        householdId: request.householdId,
        actor: authorized.actor,
        expectedRevision: request.expectedRevision,
        draft,
        requestId: request.requestId,
        preparedBudgetUpdate,
      });
      if (stored.householdId !== request.householdId)
        throw new SetupAuthorizationError("Setup draft scope mismatch.");
      const plan = await options.store.getHouseholdPlan(request.householdId);
      return Object.freeze({
        householdId: request.householdId,
        role: authorized.role,
        draft: stored.draft,
        revision: stored.revision,
        completion:
          plan === null
            ? null
            : { setupRevision: plan.setupRevision, completedAt: plan.completedAt },
        replayed: stored.replayed === true,
        preparedBudgetReview: authorized.role === "owner" ? stored.preparedBudgetReview : null,
        observedBalanceCandidates: observedBalanceCandidates(
          options.store,
          request.householdId,
          stored.draft,
          (options.clock ?? (() => new Date()))().getTime(),
        ),
      });
    },

    async discardPreparedBudgetReview(
      request: DiscardPreparedBudgetRequest,
    ): Promise<AuthorizedSetup> {
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(request.expectedStageId))
        throw new TypeError("Prepared budget review identifier is invalid.");
      if (!request.requestId.trim() || request.requestId.length > 128)
        throw new TypeError("Prepared budget discard requires a stable request id.");
      const authorized = await authorize(options.verifier, options.store, request, true);
      if (authorized.role !== "owner")
        throw new SetupAuthorizationError("Only an owner can discard a prepared budget review.");
      const discarded = options.store.discardPreparedBudgetReview({
        householdId: request.householdId,
        expectedStageId: request.expectedStageId,
        requestId: request.requestId,
        actor: authorized.actor,
      });
      const [stored, plan] = await Promise.all([
        options.store.getSetupDraft(request.householdId),
        options.store.getHouseholdPlan(request.householdId),
      ]);
      if (stored && stored.householdId !== request.householdId)
        throw new SetupAuthorizationError("Setup draft scope mismatch.");
      return Object.freeze({
        householdId: request.householdId,
        role: authorized.role,
        draft: stored?.draft ?? null,
        revision: stored?.revision ?? null,
        completion: plan
          ? { setupRevision: plan.setupRevision, completedAt: plan.completedAt }
          : null,
        preparedBudgetReview: discarded
          ? null
          : options.store.getPreparedBudgetReview(request.householdId),
        observedBalanceCandidates: observedBalanceCandidates(
          options.store,
          request.householdId,
          stored?.draft ?? null,
          (options.clock ?? (() => new Date()))().getTime(),
        ),
      });
    },

    async adoptObservedBalance(
      request: AdoptObservedBalanceRequest,
    ): Promise<AuthorizedSetup & Readonly<{ replayed: boolean }>> {
      if (!Number.isSafeInteger(request.expectedRevision) || request.expectedRevision < 0)
        throw new TypeError("Expected setup draft revision must be a non-negative safe integer.");
      if (!request.requestId.trim() || request.requestId.length > 128)
        throw new TypeError("Observed-balance request id must contain 1–128 characters.");
      if (!request.accountId.trim() || !request.expectedSnapshotId.trim())
        throw new TypeError("Observed account and snapshot are required.");
      if (request.balanceKind !== "available-balance" && request.balanceKind !== "balance")
        throw new TypeError("Observed balance kind is invalid.");
      const authorized = await authorize(options.verifier, options.store, request, true);
      const store = options.store;
      if (
        !store.listAccounts ||
        !store.getProviderAccountBalances ||
        !store.transaction ||
        !store.getSetupSaveReceipt
      )
        throw new SetupObservedBalanceUnavailableError(
          "Observed account balances are unavailable for this setup service.",
        );
      const now = (options.clock ?? (() => new Date()))();
      const nowMs = now.getTime();
      if (!Number.isFinite(nowMs)) throw new TypeError("Setup clock is invalid.");

      return store.transaction(() => {
        const membership = synchronous(
          store.getMembership({
            issuer: authorized.actor.issuer,
            subject: authorized.actor.subject,
            householdId: request.householdId,
          }),
          "Membership",
        );
        if (
          !membership ||
          membership.householdId !== request.householdId ||
          !householdRoles.includes(membership.role) ||
          membership.role === "read-only"
        )
          throw new SetupAuthorizationError("Household access changed while adopting a balance.");

        const receipt = store.getSetupSaveReceipt!(
          request.householdId,
          adoptionReceiptId(request.requestId),
        );
        if (receipt) {
          const evidence = receipt.draft.availableFundsEvidence;
          if (
            receipt.expectedRevision !== request.expectedRevision ||
            receipt.updatedBy.issuer !== authorized.actor.issuer ||
            receipt.updatedBy.subject !== authorized.actor.subject ||
            evidence?.kind !== "provider-account-balance" ||
            evidence.accountId !== request.accountId ||
            evidence.balanceKind !== request.balanceKind ||
            evidence.snapshotId !== request.expectedSnapshotId
          )
            throw new SetupObservedBalanceConflictError(
              "This request id was already used for a different observed-balance adoption.",
            );
          const currentPlan = synchronous(
            store.getHouseholdPlan(request.householdId),
            "Household plan",
          );
          return Object.freeze({
            householdId: request.householdId,
            role: membership.role,
            draft: receipt.draft,
            revision: receipt.revision,
            completion:
              currentPlan === null
                ? null
                : {
                    setupRevision: currentPlan.setupRevision,
                    completedAt: currentPlan.completedAt,
                  },
            replayed: true,
            preparedBudgetReview:
              membership.role === "owner"
                ? receipt.preparedBudgetStageId
                  ? store.getPreparedBudgetReviewById(
                      request.householdId,
                      receipt.preparedBudgetStageId,
                    )
                  : null
                : null,
            observedBalanceCandidates: observedBalanceCandidates(
              store,
              request.householdId,
              receipt.draft,
              nowMs,
            ),
          });
        }

        const current = synchronous(store.getSetupDraft(request.householdId), "Setup draft");
        if (current === null || current.revision !== request.expectedRevision)
          throw new SetupDraftRevisionConflictError(
            request.householdId,
            request.expectedRevision,
            current?.revision ?? null,
          );
        const baseCurrency = current.draft.baseCurrency;
        const timeZone = current.draft.householdTimeZone;
        if (baseCurrency.status !== "known" || timeZone.status !== "known")
          throw new SetupObservedBalanceUnavailableError(
            "Enter the household currency and time zone before adopting an account balance.",
          );
        const account = store.listAccounts!(request.householdId).find(
          (entry) => entry.id === request.accountId,
        );
        if (
          !account ||
          account.householdId !== request.householdId ||
          (account.kind !== "checking" && account.kind !== "savings") ||
          account.currency !== baseCurrency.value
        )
          throw new SetupObservedBalanceUnavailableError(
            "Choose a checking or savings account in the household currency.",
          );
        const projection = store.getProviderAccountBalances!(request.householdId, { nowMs });
        const observed = projection.accounts.find((entry) => entry.accountId === request.accountId);
        const source = observed?.provenance.length === 1 ? observed.provenance[0] : undefined;
        if (
          !observed ||
          observed.mappingStatus !== "mapped" ||
          observed.connectionState !== "connected" ||
          observed.syncState !== "complete" ||
          observed.freshness !== "fresh" ||
          observed.reasons.length !== 0 ||
          observed.balanceObservedAt === null ||
          observed.receivedAt === null ||
          !source?.snapshotId ||
          source.snapshotId !== request.expectedSnapshotId
        )
          throw new SetupObservedBalanceConflictError(
            "The selected account observation changed or is not current. Refresh account data and try again.",
          );
        const amount =
          request.balanceKind === "available-balance"
            ? observed.availableBalance
            : observed.balance;
        if (amount === null || amount.currency !== baseCurrency.value || BigInt(amount.minor) < 0n)
          throw new SetupObservedBalanceUnavailableError(
            "That observed balance is unavailable or cannot be used as available funds.",
          );
        const asOfOn = dateInTimeZone(observed.balanceObservedAt, timeZone.value);
        if (asOfOn === null)
          throw new SetupObservedBalanceUnavailableError(
            "The observed balance date cannot be read in the household time zone.",
          );
        const draft = parseSetupDraft({
          ...current.draft,
          asOfOn: { status: "known", value: asOfOn },
          availableFunds: { status: "known", value: amount },
          availableFundsEvidence: {
            kind: "provider-account-balance",
            accountId: account.id,
            balanceKind: request.balanceKind,
            amount,
            observedAt: observed.balanceObservedAt,
            receivedAt: observed.receivedAt,
            snapshotId: source.snapshotId,
            localConnectionId: source.localConnectionId,
            providerConnectionId: source.providerConnectionId,
            providerAccountId: source.providerAccountId,
          },
        });
        const saved = synchronous(
          store.saveSetupDraft({
            householdId: request.householdId,
            expectedRevision: request.expectedRevision,
            draft,
            actor: authorized.actor,
            requestId: adoptionReceiptId(request.requestId),
          }),
          "Setup save",
        );
        const plan = synchronous(store.getHouseholdPlan(request.householdId), "Household plan");
        return Object.freeze({
          householdId: request.householdId,
          role: membership.role,
          draft: saved.draft,
          revision: saved.revision,
          completion:
            plan === null
              ? null
              : { setupRevision: plan.setupRevision, completedAt: plan.completedAt },
          replayed: saved.replayed === true,
          preparedBudgetReview: membership.role === "owner" ? saved.preparedBudgetReview : null,
          observedBalanceCandidates: observedBalanceCandidates(
            store,
            request.householdId,
            saved.draft,
            nowMs,
          ),
        });
      });
    },

    async completeSetup(
      request: SetupServiceRequest & Readonly<{ expectedRevision: number }>,
    ): Promise<AuthorizedSetup & Readonly<{ replayed: boolean }>> {
      if (!Number.isSafeInteger(request.expectedRevision) || request.expectedRevision < 1) {
        throw new TypeError("Expected setup completion revision must be a positive safe integer.");
      }
      const authorized = await authorize(options.verifier, options.store, request, true);
      if (
        options.store.listAccounts &&
        (await options.store.getHouseholdPlan(request.householdId)) === null &&
        options.store.listAccounts(request.householdId).length === 0
      )
        throw new SetupAccountsRequiredError("Add an account before completing setup.");
      const plan = await options.store.completeSetup({
        householdId: request.householdId,
        expectedRevision: request.expectedRevision,
        actor: authorized.actor,
      });
      const stored = await options.store.getSetupDraft(request.householdId);
      if (stored === null || plan.householdId !== request.householdId) {
        throw new SetupAuthorizationError("Completed plan scope mismatch.");
      }
      return Object.freeze({
        householdId: request.householdId,
        role: authorized.role,
        draft: stored.draft,
        revision: stored.revision,
        completion: { setupRevision: plan.setupRevision, completedAt: plan.completedAt },
        replayed: plan.replayed,
        preparedBudgetReview:
          authorized.role === "owner"
            ? options.store.getPreparedBudgetReview(request.householdId)
            : null,
      });
    },

    async getPlan(request: SetupServiceRequest): Promise<AuthorizedHouseholdPlan> {
      const householdId = nonEmpty(request.householdId, "Household id");
      const scopedRequest = Object.freeze({
        accessToken: request.accessToken,
        householdId,
      });
      const authorized = await authorize(options.verifier, options.store, scopedRequest, false);
      const now = options.clock?.() ?? new Date();
      const [plan, providerDataHealth] = await Promise.all([
        options.store.getHouseholdPlan(householdId),
        options.store.getProviderDataHealth
          ? options.store.getProviderDataHealth(householdId, now.getTime())
          : null,
      ]);
      if (plan !== null && plan.householdId !== householdId) {
        throw new SetupAuthorizationError("Household plan scope mismatch.");
      }
      const currentOn = plan === null ? null : currentDateOn(plan, now);
      const currentAllocation =
        plan === null || currentOn === null
          ? null
          : await options.store.getCurrentPaycheckAllocation(
              householdId,
              plan.setupRevision,
              currentOn,
            );
      const currentMembership = await options.store.getMembership({
        issuer: authorized.actor.issuer,
        subject: authorized.actor.subject,
        householdId,
      });
      if (
        !currentMembership ||
        currentMembership.householdId !== householdId ||
        !householdRoles.includes(currentMembership.role)
      ) {
        throw new SetupAuthorizationError("Household access changed while reading the plan.");
      }
      return Object.freeze({
        householdId,
        role: currentMembership.role,
        plan,
        currentAllocation,
        providerDataHealth: providerDataHealth ?? null,
      });
    },
  });
}
