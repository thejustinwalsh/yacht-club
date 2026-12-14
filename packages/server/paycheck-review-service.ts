import { CorrectedAttributionReviewRequiredError } from "../domain/src/corrected-attributions.ts";
import type { HouseholdRole, VerifiedAccessIdentity } from "../security/access.ts";
import { householdRoles } from "../security/access.ts";
import type { PayPeriodActivitySnapshot } from "../domain/src/pay-period-activity.ts";
import { CurrencyMismatchError } from "../domain/src/money.ts";
import type { SavePaycheckAttributionRequestInput } from "../domain/src/paycheck-review-validation.ts";
import type {
  AuditActor,
  CompletePaycheckReviewStorageInput,
  RebasePaycheckReviewStrategyInput,
  ConfigurePaycheckReviewInput,
  HouseholdPlanSnapshot,
  PendingPaycheckReviewInboxItem,
  StoredPaycheckReview,
  StoredPaycheckReviewProposal,
  CurrentPaycheckAllocation,
  PaycheckAttribution,
  SavePaycheckAttributionInput,
  LedgerSourceObservation,
} from "../storage/index.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";

export type PaycheckReviewServiceRequest = Readonly<{
  accessToken: string;
  householdId: string;
}>;

export type PaycheckReviewStore = Readonly<{
  transaction<T>(work: () => T): T;
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ): Readonly<{ householdId: string; role: HouseholdRole }> | null;
  getHouseholdPlan(
    householdId: string,
  ): Promise<HouseholdPlanSnapshot | null> | HouseholdPlanSnapshot | null;
  latestHouseholdStrategy?(
    householdId: string,
  ): Promise<HouseholdStrategy | null> | HouseholdStrategy | null;
  getCurrentPaycheckAllocation?(
    householdId: string,
    setupRevision: number,
    asOfOn: string,
  ): Promise<CurrentPaycheckAllocation | null> | CurrentPaycheckAllocation | null;
  listPendingPaycheckReviewInbox(
    householdId: string,
  ): Promise<readonly PendingPaycheckReviewInboxItem[]> | readonly PendingPaycheckReviewInboxItem[];
  listPaycheckReviews(
    householdId: string,
  ): Promise<readonly StoredPaycheckReview[]> | readonly StoredPaycheckReview[];
  listPaycheckReviewProposals(
    householdId: string,
  ): Promise<readonly StoredPaycheckReviewProposal[]> | readonly StoredPaycheckReviewProposal[];
  listLedgerSources(householdId: string): readonly LedgerSourceObservation[];
  configurePaycheckReview(input: ConfigurePaycheckReviewInput): unknown;
  completePaycheckReview(input: CompletePaycheckReviewStorageInput): unknown;
  rebasePaycheckReviewStrategy(input: RebasePaycheckReviewStrategyInput): unknown;
  listPaycheckAttributions(
    householdId: string,
    reviewId: string,
  ): Promise<readonly PaycheckAttribution[]> | readonly PaycheckAttribution[];
  savePaycheckAttribution(input: SavePaycheckAttributionInput): PaycheckAttribution;
  getPaycheckActivity(
    householdId: string,
    reviewId: string,
    proposal?: StoredPaycheckReviewProposal["proposal"],
  ): Promise<PayPeriodActivitySnapshot> | PayPeriodActivitySnapshot;
}>;

export type HouseholdPaycheckReviews = Readonly<{
  householdId: string;
  role: HouseholdRole;
  currentPlan: Readonly<{
    setupRevision: number;
    sourceDraft: HouseholdPlanSnapshot["sourceDraft"];
    strategy: HouseholdStrategy | null;
  }> | null;
  pendingInbox: readonly PendingPaycheckReviewInboxItem[];
  reviews: readonly StoredPaycheckReview[];
  proposals: readonly StoredPaycheckReviewProposal[];
  attributions: readonly PaycheckAttribution[];
  activities: readonly Readonly<{
    reviewId: string;
    activity: PayPeriodActivitySnapshot | null;
    unavailableReason?: "corrected-attribution" | "mixed-currencies" | null;
  }>[];
  strategyPreviews: readonly Readonly<{
    reviewId: string;
    allocation: CurrentPaycheckAllocation["strategyProjection"];
  }>[];
  activitySources: readonly LedgerSourceObservation[];
}>;

export class PaycheckReviewAuthorizationError extends Error {
  override name = "PaycheckReviewAuthorizationError";
}

function required(value: string, label: string): string {
  if (!value.trim()) throw new TypeError(`${label} is required.`);
  return value;
}

function snapshot<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return Object.freeze(value.map((item) => snapshot(item))) as T;
  const copy: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    copy[key] = snapshot(item);
  }
  return Object.freeze(copy) as T;
}

async function authorize(
  verifier: AccessIdentityVerifier,
  store: PaycheckReviewStore,
  request: PaycheckReviewServiceRequest,
  write: boolean,
): Promise<Readonly<{ actor: VerifiedAccessIdentity; role: HouseholdRole }>> {
  required(request.householdId, "Household id");
  const actor = await verifier.authenticate(request.accessToken);
  return authorizeAuthenticated(store, request, actor, write);
}

function authorizeAuthenticated(
  store: PaycheckReviewStore,
  request: PaycheckReviewServiceRequest,
  actor: VerifiedAccessIdentity,
  write: boolean,
): Readonly<{ actor: VerifiedAccessIdentity; role: HouseholdRole }> {
  required(request.householdId, "Household id");
  const membership = store.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId: request.householdId,
  });
  if (
    !membership ||
    membership.householdId !== request.householdId ||
    !householdRoles.includes(membership.role)
  ) {
    throw new PaycheckReviewAuthorizationError(
      "The authenticated identity cannot access this household paycheck reviews.",
    );
  }
  if (write && membership.role === "read-only") {
    throw new PaycheckReviewAuthorizationError(
      "Read-only household access cannot configure or complete paycheck reviews.",
    );
  }
  return { actor, role: membership.role };
}

export function createPaycheckReviewService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    store: PaycheckReviewStore;
  }>,
) {
  const getReviews = async (
    request: PaycheckReviewServiceRequest,
  ): Promise<HouseholdPaycheckReviews> => {
    const authorized = await authorize(options.verifier, options.store, request, false);
    const [plan, pendingInbox, reviews, proposals, strategy] = await Promise.all([
      options.store.getHouseholdPlan(request.householdId),
      options.store.listPendingPaycheckReviewInbox(request.householdId),
      options.store.listPaycheckReviews(request.householdId),
      options.store.listPaycheckReviewProposals(request.householdId),
      options.store.latestHouseholdStrategy?.(request.householdId) ?? null,
    ]);
    const completedReviews = reviews.filter(
      (item) =>
        item.review.status === "completed" &&
        plan !== null &&
        item.planSetupRevision === plan.setupRevision,
    );
    const strategyPreviews = options.store.getCurrentPaycheckAllocation
      ? await Promise.all(
          completedReviews.map(async (item) => {
            const current = await options.store.getCurrentPaycheckAllocation!(
              request.householdId,
              item.planSetupRevision,
              item.review.period!.startsOn,
            );
            return { reviewId: item.review.id, allocation: current?.strategyProjection };
          }),
        )
      : [];
    const [attributionsByReview, activities] = await Promise.all([
      Promise.all(
        completedReviews.map(async (item) => {
          const rows = await options.store.listPaycheckAttributions(
            request.householdId,
            item.review.id,
          );
          return rows;
        }),
      ),
      Promise.all(
        completedReviews.map(async (item) => ({
          reviewId: item.review.id,
          ...(await (async () => {
            try {
              const proposal = proposals
                .filter((candidate) => candidate.proposal.sourceReviewId === item.review.id)
                .sort((left, right) =>
                  right.proposedAt.localeCompare(left.proposedAt),
                )[0]?.proposal;
              return {
                activity: await options.store.getPaycheckActivity(
                  request.householdId,
                  item.review.id,
                  proposal,
                ),
              };
            } catch (error) {
              if (error instanceof CurrencyMismatchError) {
                return { activity: null, unavailableReason: "mixed-currencies" as const };
              }
              if (error instanceof CorrectedAttributionReviewRequiredError)
                return { activity: null, unavailableReason: "corrected-attribution" as const };
              throw error;
            }
          })()),
        })),
      ),
    ]);
    const attributions = attributionsByReview.flat();
    const sourceIds = new Set(activities.flatMap((item) => item.activity?.sourceIds ?? []));
    const ledgerSources = options.store.listLedgerSources(request.householdId);
    for (const attribution of attributions)
      if (attribution.splits.length) sourceIds.add(attribution.sourceId);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const source of ledgerSources) {
        if (
          source.supersedesSourceId &&
          sourceIds.has(source.supersedesSourceId) &&
          !sourceIds.has(source.sourceId)
        ) {
          sourceIds.add(source.sourceId);
          expanded = true;
        }
      }
    }
    const activitySources = ledgerSources.filter((source) => sourceIds.has(source.sourceId));
    return Object.freeze({
      householdId: request.householdId,
      role: authorized.role,
      currentPlan:
        plan === null
          ? null
          : Object.freeze({
              setupRevision: plan.setupRevision,
              sourceDraft: plan.sourceDraft,
              strategy,
            }),
      pendingInbox,
      reviews,
      proposals,
      attributions,
      activities,
      strategyPreviews,
      activitySources,
    });
  };

  const configure = async (
    request: PaycheckReviewServiceRequest &
      Omit<ConfigurePaycheckReviewInput, "householdId" | "actor">,
  ): Promise<HouseholdPaycheckReviews> => {
    const frozen = snapshot(request);
    const actor = await options.verifier.authenticate(frozen.accessToken);
    const { accessToken: _accessToken, ...input } = frozen;
    options.store.transaction(() => {
      const authorized = authorizeAuthenticated(options.store, frozen, actor, true);
      options.store.configurePaycheckReview({
        ...input,
        actor: authorized.actor as AuditActor,
      });
    });
    return getReviews(frozen);
  };

  const complete = async (
    request: PaycheckReviewServiceRequest &
      Omit<CompletePaycheckReviewStorageInput, "householdId" | "actor">,
  ): Promise<HouseholdPaycheckReviews> => {
    const frozen = snapshot(request);
    const actor = await options.verifier.authenticate(frozen.accessToken);
    const { accessToken: _accessToken, ...input } = frozen;
    options.store.transaction(() => {
      const authorized = authorizeAuthenticated(options.store, frozen, actor, true);
      options.store.completePaycheckReview({
        ...input,
        actor: authorized.actor as AuditActor,
      });
    });
    return getReviews(frozen);
  };

  const assignPayment = async (
    request: PaycheckReviewServiceRequest &
      Omit<SavePaycheckAttributionRequestInput, "householdId">,
  ): Promise<HouseholdPaycheckReviews> => {
    const frozen = snapshot(request);
    const actor = await options.verifier.authenticate(frozen.accessToken);
    const { accessToken: _accessToken, ...input } = frozen;
    options.store.transaction(() => {
      const authorized = authorizeAuthenticated(options.store, frozen, actor, true);
      options.store.savePaycheckAttribution({
        ...input,
        splits: frozen.splits,
        actor: authorized.actor as AuditActor,
      });
    });
    return getReviews(frozen);
  };

  const rebaseStrategy = async (
    request: PaycheckReviewServiceRequest &
      Omit<RebasePaycheckReviewStrategyInput, "householdId" | "actor">,
  ): Promise<HouseholdPaycheckReviews> => {
    const frozen = snapshot(request);
    const actor = await options.verifier.authenticate(frozen.accessToken);
    const { accessToken: _accessToken, ...input } = frozen;
    options.store.transaction(() => {
      const authorized = authorizeAuthenticated(options.store, frozen, actor, true);
      options.store.rebasePaycheckReviewStrategy({
        ...input,
        actor: authorized.actor as AuditActor,
      });
    });
    return getReviews(frozen);
  };

  return Object.freeze({ getReviews, configure, complete, rebaseStrategy, assignPayment });
}
