import assert from "node:assert/strict";
import test from "node:test";
import type { ViewSelection } from "@nkzw/fate";
import type { HouseholdGoalPolicyRecord } from "../src/goal-policy-client.ts";
import { createGoalPolicyClient, goalPolicyView } from "../src/goal-policy-client.ts";
import { createGoalPolicyFateApi } from "../../server/goal-policy-fate.ts";
import {
  GoalPolicyAuthorizationError,
  type createGoalPolicyService,
} from "../../server/goal-policy-service.ts";
import type { GoalPolicySnapshotDto } from "../../domain/src/goal-policy.ts";

test("goal Fate transport preserves nested exact values and unknowns and denies another household", async () => {
  const snapshot: GoalPolicySnapshotDto = {
    householdId: "home",
    revision: 3,
    asOfOn: "2026-09-30",
    goals: [
      {
        id: "mortgage",
        label: "Mortgage",
        target: { currency: "USD", minor: "900719925474099300" },
        targetOn: null,
        priority: 1,
        source: "synthetic",
      },
    ],
    reserves: [],
    coverageInputs: [
      {
        goalId: "mortgage",
        alreadyAllocatedToGoal: null,
        protectedReserveShortfall: { currency: "USD", minor: "0" },
        allocationSource: "unknown",
        reserveSource: "synthetic",
      },
    ],
  };
  let saved = false;
  let pendingReserveReview: HouseholdGoalPolicyRecord["pendingReserveReview"] = null;
  const service: ReturnType<typeof createGoalPolicyService> = {
    async getSnapshot({ householdId, accessToken }) {
      assert.equal(accessToken, "synthetic");
      if (householdId !== "home") throw new GoalPolicyAuthorizationError();
      return { householdId, role: "owner", snapshot, pendingReserveReview };
    },
    async save({ householdId, accessToken, input }) {
      assert.equal(accessToken, "synthetic");
      assert.equal(householdId, "home");
      assert.equal((input as { requestId: string }).requestId, "save-1");
      saved = true;
      return { snapshot, replayed: false };
    },
    async stageReserve({ input }) {
      const requested = input as {
        draft: NonNullable<HouseholdGoalPolicyRecord["pendingReserveReview"]>["draft"];
      };
      pendingReserveReview = {
        id: "stage-1",
        draft: requested.draft,
      };
      return { pending: pendingReserveReview, replayed: false };
    },
  };
  const api = createGoalPolicyFateApi({ service, accessTokenFromRequest: () => "synthetic" });
  const client = createGoalPolicyClient({
    url: "https://yacht.test/api/goal-policy",
    fetch: async (url, init) => api.handler(new Request(url, init)),
  });
  const refs = await client.request(
    { goalPolicy: { args: { householdId: "home" }, view: goalPolicyView } },
    { mode: "network-only" },
  );
  const read = await client.readView<
    HouseholdGoalPolicyRecord,
    ViewSelection<typeof goalPolicyView>,
    typeof goalPolicyView
  >(goalPolicyView, refs.goalPolicy);
  assert.deepEqual(read.data.snapshot, snapshot);
  const { householdId, revision, ...draft } = snapshot;
  const result = await client.mutations.goalPolicy.save({
    input: { householdId, policy: { ...draft, expectedRevision: revision, requestId: "save-1" } },
    view: goalPolicyView,
  });
  assert.equal(saved, true);
  assert.equal(result.error, undefined);
  assert.ok(result.result);
  assert.deepEqual(result.result.snapshot, snapshot);
  const stagedDraft = {
    id: "reserve-emergency",
    label: "Emergency reserve",
    months: 4,
    monthlySpending: { currency: "USD", minor: "200000" },
    minimum: null,
    reportedBalance: null,
    reportedBalanceOn: null,
    source: "synthetic plan",
  };
  const staged = await client.mutations.goalPolicy.stageReserve({
    input: { householdId: "home", expectedStageId: null, draft: stagedDraft, requestId: "stage-1" },
    view: goalPolicyView,
  });
  assert.equal(staged.error, undefined);
  assert.deepEqual(staged.result?.pendingReserveReview, { id: "stage-1", draft: stagedDraft });
  await assert.rejects(
    client.request(
      { goalPolicy: { args: { householdId: "another" }, view: goalPolicyView } },
      { mode: "network-only" },
    ),
  );
});
