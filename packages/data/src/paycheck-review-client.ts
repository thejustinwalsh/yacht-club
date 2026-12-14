import { clientRoot, createClient, createHTTPTransport, mutation, view } from "@nkzw/fate";
import type { SetupDraftDto } from "../../domain/src/setup.ts";
import type { HouseholdStrategy } from "../../domain/src/household-strategy.ts";
import type {
  ConfigurePaycheckReviewRequestInput,
  CompletePaycheckReviewRequestInput,
  SavePaycheckAttributionRequestInput,
  RebasePaycheckReviewStrategyRequestInput,
} from "../../domain/src/paycheck-review-validation.ts";
import type {
  PendingPaycheckReviewInboxItem,
  PaycheckAttribution,
  StoredPaycheckReview,
  StoredPaycheckReviewProposal,
  LedgerSourceObservation,
  CurrentPaycheckAllocation,
} from "../../storage/index.ts";
import type { PayPeriodActivitySnapshot } from "../../domain/src/pay-period-activity.ts";
export interface HouseholdPaycheckReviewsRecord {
  readonly __typename: "HouseholdPaycheckReviews";
  readonly id: string;
  readonly householdId: string;
  readonly role: "owner" | "editor" | "read-only";
  readonly currentPlan: {
    readonly setupRevision: number;
    readonly sourceDraft: SetupDraftDto;
    readonly strategy: HouseholdStrategy | null;
  } | null;
  readonly pendingInbox: readonly PendingPaycheckReviewInboxItem[];
  readonly reviews: readonly StoredPaycheckReview[];
  readonly proposals: readonly StoredPaycheckReviewProposal[];
  readonly attributions: readonly PaycheckAttribution[];
  readonly activities: readonly Readonly<{
    reviewId: string;
    activity: PayPeriodActivitySnapshot | null;
    unavailableReason?: "corrected-attribution" | "mixed-currencies" | null;
  }>[];
  readonly strategyPreviews: readonly Readonly<{
    reviewId: string;
    allocation: CurrentPaycheckAllocation["strategyProjection"] | null;
  }>[];
  readonly activitySources: readonly LedgerSourceObservation[];
}
export const paycheckReviewsView = view<HouseholdPaycheckReviewsRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  currentPlan: { setupRevision: true, sourceDraft: true, strategy: true },
  pendingInbox: true,
  reviews: true,
  proposals: true,
  attributions: true,
  activities: true,
  strategyPreviews: true,
  activitySources: true,
});
const roots = {
  paycheckReviews: clientRoot<
    HouseholdPaycheckReviewsRecord,
    "HouseholdPaycheckReviews",
    { householdId: string }
  >("HouseholdPaycheckReviews"),
};
const mutations = {
  "paycheckReview.proposeStrategy": mutation<
    HouseholdPaycheckReviewsRecord,
    RebasePaycheckReviewStrategyRequestInput,
    HouseholdPaycheckReviewsRecord
  >("HouseholdPaycheckReviews"),
  "paycheckReview.configure": mutation<
    HouseholdPaycheckReviewsRecord,
    ConfigurePaycheckReviewRequestInput,
    HouseholdPaycheckReviewsRecord
  >("HouseholdPaycheckReviews"),
  "paycheckReview.complete": mutation<
    HouseholdPaycheckReviewsRecord,
    CompletePaycheckReviewRequestInput,
    HouseholdPaycheckReviewsRecord
  >("HouseholdPaycheckReviews"),
  "paycheckReview.assignPayment": mutation<
    HouseholdPaycheckReviewsRecord,
    SavePaycheckAttributionRequestInput,
    HouseholdPaycheckReviewsRecord
  >("HouseholdPaycheckReviews"),
};
export function createPaycheckReviewClient() {
  return createClient<[typeof roots, typeof mutations], "yacht-paycheck-reviews-v1">({
    hydrationScope: "yacht-paycheck-reviews-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "paycheckReview.proposeStrategy": {
          input: RebasePaycheckReviewStrategyRequestInput;
          output: HouseholdPaycheckReviewsRecord;
        };
        "paycheckReview.configure": {
          input: ConfigurePaycheckReviewRequestInput;
          output: HouseholdPaycheckReviewsRecord;
        };
        "paycheckReview.complete": {
          input: CompletePaycheckReviewRequestInput;
          output: HouseholdPaycheckReviewsRecord;
        };
        "paycheckReview.assignPayment": {
          input: SavePaycheckAttributionRequestInput;
          output: HouseholdPaycheckReviewsRecord;
        };
      };
    }>({ url: "/api/paycheck-reviews", live: false }),
    types: [
      {
        type: "HouseholdPaycheckReviews",
        getId(record) {
          return (record as HouseholdPaycheckReviewsRecord).id;
        },
      },
    ],
  });
}
