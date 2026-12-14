import assert from "node:assert/strict";
import test from "node:test";
import {
  createMonthEndReviewService,
  MonthEndReviewAuthorizationError,
  MonthEndReviewStalePolicyError,
} from "./month-end-review-service.ts";
import { createMonthEndSurplusProposal } from "../domain/src/month-end-review.ts";
import { MonthEndReviewRequestConflictError } from "../storage/month-end-reviews.ts";
import type { GoalPolicySnapshotDto } from "../domain/src/goal-policy.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import type { MonthEndReviewRecord } from "../storage/month-end-reviews.ts";

const policy: GoalPolicySnapshotDto = {
  householdId: "home-a",
  revision: 4,
  asOfOn: "2026-09-01",
  goals: [
    {
      id: "mortgage",
      label: "Mortgage",
      target: { currency: "USD", minor: "50000" },
      targetOn: null,
      priority: 1,
      source: "configured goal",
    },
  ],
  reserves: [
    {
      id: "cash",
      label: "Cash reserve",
      minimum: { currency: "USD", minor: "30000" },
      target: { currency: "USD", minor: "45000" },
      source: "configured floor",
    },
  ],
  coverageInputs: [],
};
const strategy: HouseholdStrategy = {
  householdId: "home-a",
  revision: 7,
  currency: "USD",
  allocations: [],
};
const input = (extra: Record<string, unknown> = {}) => ({
  requestId: "close-september",
  expectedRevision: 0,
  expectedGoalRevision: 4,
  expectedStrategyRevision: 7,
  reconciliation: {
    month: "2026-09",
    closingOn: "2026-09-30",
    closingCash: { currency: "USD", minor: "100000" },
    closingCashSource: "owner-reconciled:statement close",
    obligations: { currency: "USD", minor: "20000" },
    obligationsSource: "owner-reconciled:manual reconciliation",
    existingEarmarks: { currency: "USD", minor: "5000" },
    earmarksSource: "owner-reconciled:manual reconciliation",
    references: {
      cashAccounts: {
        sourceId: "cash-close",
        revision: 2,
        provenance: "owner-reconciled:statement",
      },
      obligations: {
        sourceId: "obligations",
        revision: 3,
        provenance: "owner-reconciled:obligations",
      },
      earmarks: { sourceId: "earmarks", revision: 1, provenance: "owner-reconciled:earmarks" },
    },
    coverage: { cashAccounts: "complete", obligations: "complete", earmarks: "complete" },
    reconciliationFlags: [{ id: "pending", resolved: false }],
    fundedGoals: [
      {
        goalId: "mortgage",
        funded: { currency: "USD", minor: "10000" },
        source: "owner-reconciled:manual reconciliation",
        reference: { sourceId: "funding", revision: 2, provenance: "owner-reconciled:funding" },
      },
    ],
  },
  ...extra,
});
function fixture(role: "owner" | "editor" | "read-only" | null = "owner") {
  let activeRole = role;
  let afterAuth: (() => void) | null = null;
  let revokeOnTransaction = false;
  let saved: MonthEndReviewRecord | null = null;
  let receipt: {
    record: MonthEndReviewRecord;
    actor: { issuer: string; subject: string };
    expectedRevision: number;
    intentJson: string | null;
  } | null = null;
  let activePolicy: GoalPolicySnapshotDto | null = policy;
  let timezone: string | null = "America/Detroit";
  let afterProviderEvidence: (() => void) | null = null;
  let providerEvidenceReads: unknown[][] = [];
  let memberships = 0;
  let policyReads = 0;
  const audits: unknown[][] = [];
  const store = {
    getMembership: ({ householdId }: { householdId: string }) => {
      memberships++;
      return activeRole && householdId === "home-a" ? { householdId, role: activeRole } : null;
    },
    transaction: <T>(work: () => T) => {
      if (revokeOnTransaction) activeRole = "read-only";
      return work();
    },
    latestGoalPolicy: () => {
      policyReads++;
      return activePolicy;
    },
    latestHouseholdStrategy: () => strategy,
    householdTimezone: () => timezone,
    providerMonthEndEvidence: {
      read: (householdId: string, month: string, zone: string) => {
        providerEvidenceReads.push([householdId, month, zone]);
        afterProviderEvidence?.();
        return {
          month,
          closingOn: "2026-09-30",
          timezone: zone,
          accounts: [],
          candidateTotal: null,
          candidateTotalStatus: "incomplete" as const,
        };
      },
    },
    latestBefore: () => saved,
    latest: () => saved,
    atRevision: () => saved,
    receipt: () => receipt,
    save: (value: any) => {
      const current = value.review;
      const result = createMonthEndSurplusProposal(current);
      saved = {
        householdId: value.householdId,
        month: current.evidence.month,
        revision: 1,
        requestId: value.requestId,
        createdAt: "2026-10-01T12:00:00.000Z",
        input: current,
        result,
      };
      receipt = {
        record: saved,
        actor: { issuer: value.actor.issuer, subject: value.actor.subject },
        expectedRevision: value.expectedRevision,
        intentJson: value.intentJson,
      };
      return { record: saved, replayed: false };
    },
    insertAudit: (...args: unknown[]) => audits.push(args),
  };
  const service = createMonthEndReviewService({
    verifier: {
      authenticate: async (token) => {
        afterAuth?.();
        return { issuer: "https://identity", subject: token };
      },
    },
    store,
    now: () => new Date("2026-10-01T12:00:00Z"),
  });
  return {
    service,
    audits,
    store,
    setPolicy: (value: GoalPolicySnapshotDto | null) => {
      activePolicy = value;
    },
    setAfterAuth: (value: (() => void) | null) => {
      afterAuth = value;
    },
    setAfterProviderEvidence: (value: (() => void) | null) => {
      afterProviderEvidence = value;
    },
    setTimezone: (value: string | null) => {
      timezone = value;
    },
    revokeOnTransaction: () => {
      revokeOnTransaction = true;
    },
    counts: () => ({ memberships, policyReads }),
    providerEvidenceReads: () => providerEvidenceReads,
    saved: () => saved,
  };
}

test("month-end saves derive reserve floors and goal targets from current policy, recheck owner membership, and audit once", async () => {
  const f = fixture();
  const response = await f.service.save({
    accessToken: "owner-1",
    householdId: "home-a",
    input: input(),
  });
  assert.equal(response.replayed, false);
  const evidence = f.saved()!.input.evidence;
  assert.deepEqual(evidence.requiredReserveBalance, { currency: "USD", minor: "30000" });
  assert.equal(evidence.reserveSource, "goal-policy:4");
  assert.deepEqual(f.saved()!.input.goals[0].target, { currency: "USD", minor: "50000" });
  assert.equal(f.saved()!.input.goals[0].label, "Mortgage");
  assert.equal(f.audits.length, 1);
  assert.ok(f.counts().memberships >= 2);
});

test("month-end read selects provider candidates by requested month and saved timezone, then rechecks access", async () => {
  const f = fixture();
  const result = await f.service.get({ accessToken: "owner-1", householdId: "home-a" }, "2026-09");
  assert.deepEqual(f.providerEvidenceReads(), [["home-a", "2026-09", "America/Detroit"]]);
  assert.equal(result.providerEvidence?.month, "2026-09");
  assert.ok(f.counts().memberships >= 2);

  f.setTimezone(null);
  const withoutTimezone = await f.service.get(
    { accessToken: "owner-1", householdId: "home-a" },
    "2026-08",
  );
  assert.equal(withoutTimezone.providerEvidence, null);
  assert.equal(f.providerEvidenceReads().length, 1);

  f.setTimezone("America/Detroit");
  f.setAfterProviderEvidence(() => {
    f.store.getMembership = () => null;
  });
  await assert.rejects(
    () => f.service.get({ accessToken: "owner-1", householdId: "home-a" }, "2026-07"),
    MonthEndReviewAuthorizationError,
  );
});

test("denies non-owner, cross-household, and stale policy revisions", async () => {
  await assert.rejects(
    fixture("editor").service.save({
      accessToken: "editor",
      householdId: "home-a",
      input: input(),
    }),
    MonthEndReviewAuthorizationError,
  );
  await assert.rejects(
    fixture().service.save({ accessToken: "owner", householdId: "home-b", input: input() }),
    MonthEndReviewAuthorizationError,
  );
  const stale = fixture();
  stale.setPolicy({ ...policy, revision: 5 });
  await assert.rejects(
    stale.service.save({ accessToken: "owner", householdId: "home-a", input: input() }),
    MonthEndReviewStalePolicyError,
  );
});

test("copies request evidence before authentication yields and rechecks membership inside the transaction", async () => {
  const copied = fixture();
  const requestInput = input();
  const request = { accessToken: "owner", householdId: "home-a", input: requestInput };
  copied.setAfterAuth(() => {
    (requestInput.reconciliation as any).closingCash.minor = "0";
    request.householdId = "home-b";
  });
  await copied.service.save(request);
  assert.equal(copied.saved()!.input.evidence.closingCash.minor, "100000");
  assert.equal(copied.saved()!.householdId, "home-a");

  const revoked = fixture();
  revoked.revokeOnTransaction();
  await assert.rejects(
    revoked.service.save({ accessToken: "owner", householdId: "home-a", input: input() }),
    MonthEndReviewAuthorizationError,
  );
  assert.equal(revoked.audits.length, 0);
});

test("exact replay returns the original receipt before reading changed policy and does not audit again", async () => {
  const f = fixture();
  const request = { accessToken: "owner-1", householdId: "home-a", input: input() };
  const first = await f.service.save(request);
  f.setPolicy(null);
  const replay = await f.service.save(request);
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.record, first.record);
  assert.equal(f.counts().policyReads, 1);
  assert.equal(f.audits.length, 1);
  await assert.rejects(
    f.service.save({ ...request, input: input({ expectedRevision: 1 }) }),
    MonthEndReviewRequestConflictError,
  );
});

test("rejects current month in household timezone and preserves incomplete evidence as unavailable", async () => {
  const current = fixture();
  await assert.rejects(
    current.service.save({
      accessToken: "owner",
      householdId: "home-a",
      input: input({
        requestId: "current",
        reconciliation: { ...input().reconciliation, month: "2026-10", closingOn: "2026-10-31" },
      }),
    }),
    /completed month/,
  );
  const incomplete = fixture();
  await incomplete.service.save({
    accessToken: "owner",
    householdId: "home-a",
    input: input({
      requestId: "incomplete",
      reconciliation: {
        ...input().reconciliation,
        coverage: { cashAccounts: "incomplete", obligations: "complete", earmarks: "complete" },
      },
    }),
  });
  assert.equal(incomplete.saved()!.result.status, "unavailable");
});
