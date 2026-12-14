import type { ViewSelection } from "@nkzw/fate";
import type { SavedMonthEndReviewBook } from "../../server/saved-month-end-review.ts";
import { clientRoot, createClient, createHTTPTransport, mutation, view } from "@nkzw/fate";
import type { GoalPolicySnapshotDto } from "../../domain/src/goal-policy.ts";
import type { HouseholdStrategy } from "../../domain/src/household-strategy.ts";
import type { HouseholdRole } from "../../security/access.ts";
import type { MonthEndReviewRecord } from "../../storage/month-end-reviews.ts";
import type { SaveMonthEndReviewInput } from "../../server/month-end-review-service.ts";
import type { ProviderMonthEndEvidenceProjection } from "../../storage/provider-month-end-evidence.ts";

type FateObject<T> = T extends readonly (infer Item)[]
  ? FateObject<Item>[]
  : T extends object
    ? { readonly [Key in keyof T]: FateObject<T[Key]> }
    : T;

export type HouseholdMonthEndReviewRecord = FateObject<{
  readonly __typename: "HouseholdMonthEndReview";
  readonly id: string;
  readonly householdId: string;
  readonly month: string;
  readonly role: HouseholdRole;
  readonly context: Readonly<{
    timezone: string | null;
    goalPolicy: GoalPolicySnapshotDto | null;
    strategy: HouseholdStrategy | null;
  }>;
  readonly record: MonthEndReviewRecord | null;
  readonly providerEvidence?: ProviderMonthEndEvidenceProjection | null;
}>;

export const monthEndReviewView = view<HouseholdMonthEndReviewRecord>()({
  id: true,
  householdId: true,
  month: true,
  role: true,
  context: {
    timezone: true,
    goalPolicy: true,
    strategy: true,
  },
  record: {
    householdId: true,
    month: true,
    revision: true,
    requestId: true,
    createdAt: true,
    input: true,
    result: true,
  },
  providerEvidence: {
    month: true,
    closingOn: true,
    timezone: true,
    // Fate treats arrays of embedded values as scalar selections; the projection
    // type is intentionally bounded to the read-only candidate fields.
    accounts: true,
    candidateTotal: { currency: true, minor: true },
    candidateTotalStatus: true,
  },
});

export type LatestMonthEndReviewRecord = FateObject<
  SavedMonthEndReviewBook & { __typename: "LatestMonthEndReview"; id: string; role: HouseholdRole }
>;
export const latestMonthEndReviewView = view<LatestMonthEndReviewRecord>()({
  id: true,
  householdId: true,
  status: true,
  reason: true,
  role: true,
  record: {
    householdId: true,
    month: true,
    revision: true,
    requestId: true,
    createdAt: true,
    input: true,
    result: true,
  },
});
const roots = {
  latestMonthEndReview: clientRoot<
    LatestMonthEndReviewRecord,
    "LatestMonthEndReview",
    { householdId: string }
  >("LatestMonthEndReview"),
  monthEndReview: clientRoot<
    HouseholdMonthEndReviewRecord,
    "HouseholdMonthEndReview",
    { householdId: string; month: string }
  >("HouseholdMonthEndReview"),
};
const mutations = {
  "monthEndReview.save": mutation<
    HouseholdMonthEndReviewRecord,
    { householdId: string; review: SaveMonthEndReviewInput },
    HouseholdMonthEndReviewRecord
  >("HouseholdMonthEndReview"),
};

export function createMonthEndReviewClient() {
  return createClient<[typeof roots, typeof mutations], "yacht-month-end-review-v1">({
    hydrationScope: "yacht-month-end-review-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "monthEndReview.save": {
          input: { householdId: string; review: SaveMonthEndReviewInput };
          output: HouseholdMonthEndReviewRecord;
        };
      };
    }>({ url: "/api/month-end-reviews", live: false }),
    types: [
      {
        type: "LatestMonthEndReview",
        getId(record) {
          if (
            !record ||
            typeof record !== "object" ||
            !("id" in record) ||
            typeof record.id !== "string"
          )
            throw new TypeError("Monthly overview identifier is missing.");
          return record.id;
        },
      },
      {
        type: "HouseholdMonthEndReview",
        getId(record) {
          if (!record || typeof record !== "object" || !("id" in record))
            throw new TypeError("Month-end review is missing its identifier.");
          const id = record.id;
          if (typeof id !== "string" && typeof id !== "number")
            throw new TypeError("Month-end review identifier must be a string or number.");
          return id;
        },
      },
    ],
  });
}

export async function readLatestMonthEndReview(
  householdId: string,
): Promise<LatestMonthEndReviewRecord> {
  const client = createMonthEndReviewClient();
  const refs = await client.request(
    { latestMonthEndReview: { args: { householdId }, view: latestMonthEndReviewView } },
    { mode: "network-only" },
  );
  const result = await client.readView<
    LatestMonthEndReviewRecord,
    ViewSelection<typeof latestMonthEndReviewView>,
    typeof latestMonthEndReviewView
  >(latestMonthEndReviewView, refs.latestMonthEndReview);
  return result.data;
}
