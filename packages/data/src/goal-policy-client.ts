import { clientRoot, createClient, createHTTPTransport, mutation, view } from "@nkzw/fate";
import type { GoalPolicySnapshotDto } from "../../domain/src/goal-policy.ts";
import type { HouseholdRole } from "../../security/access.ts";
import type { PreparedReserveReviewDraft } from "../../domain/src/prepared-reserve-review.ts";

export type GoalPolicyDraft = Omit<GoalPolicySnapshotDto, "householdId" | "revision">;
export type SaveGoalPolicyInput = Readonly<{
  householdId: string;
  policy: GoalPolicyDraft & { expectedRevision: number; requestId: string };
}>;
export type StageReserveReviewInput = Readonly<{
  householdId: string;
  expectedStageId: string | null;
  draft: PreparedReserveReviewDraft | null;
  requestId: string;
}>;
export interface HouseholdGoalPolicyRecord {
  readonly __typename: "HouseholdGoalPolicy";
  readonly id: string;
  readonly householdId: string;
  readonly role: HouseholdRole;
  readonly snapshot: GoalPolicySnapshotDto | null;
  readonly pendingReserveReview: Readonly<{ id: string; draft: PreparedReserveReviewDraft }> | null;
}
export const goalPolicyView = view<HouseholdGoalPolicyRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  snapshot: {
    householdId: true,
    revision: true,
    asOfOn: true,
    goals: true,
    reserves: true,
    coverageInputs: true,
  },
  pendingReserveReview: {
    id: true,
    draft: {
      id: true,
      label: true,
      months: true,
      monthlySpending: true,
      minimum: true,
      reportedBalance: true,
      reportedBalanceOn: true,
      source: true,
    },
  },
});
const roots = {
  goalPolicy: clientRoot<HouseholdGoalPolicyRecord, "HouseholdGoalPolicy", { householdId: string }>(
    "HouseholdGoalPolicy",
  ),
};
const mutations = {
  "goalPolicy.save": mutation<
    HouseholdGoalPolicyRecord,
    SaveGoalPolicyInput,
    HouseholdGoalPolicyRecord
  >("HouseholdGoalPolicy"),
  "goalPolicy.stageReserve": mutation<
    HouseholdGoalPolicyRecord,
    StageReserveReviewInput,
    HouseholdGoalPolicyRecord
  >("HouseholdGoalPolicy"),
};
export function createGoalPolicyClient(
  options: { url?: string; fetch?: typeof globalThis.fetch } = {},
) {
  return createClient<[typeof roots, typeof mutations], "yacht-goal-policy-v1">({
    hydrationScope: "yacht-goal-policy-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "goalPolicy.save": { input: SaveGoalPolicyInput; output: HouseholdGoalPolicyRecord };
        "goalPolicy.stageReserve": {
          input: StageReserveReviewInput;
          output: HouseholdGoalPolicyRecord;
        };
      };
    }>({ url: options.url ?? "/api/goal-policy", fetch: options.fetch, live: false }),
    types: [
      {
        type: "HouseholdGoalPolicy",
        getId(record) {
          return (record as HouseholdGoalPolicyRecord).id;
        },
      },
    ],
  });
}
