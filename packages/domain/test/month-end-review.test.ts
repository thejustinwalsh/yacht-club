import assert from "node:assert/strict";
import test from "node:test";
import {
  createMonthEndSurplusProposal,
  InvalidMonthEndReviewError,
  type MonthEndSurplusProposalInput,
} from "../src/month-end-review.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const reference = (sourceId: string) => ({
  sourceId,
  revision: 1,
  provenance: "verified closing records",
});
const base: MonthEndSurplusProposalInput = {
  reviewId: "review-1",
  evidence: {
    status: "verified",
    month: "2026-09",
    closingOn: "2026-09-30",
    closingCash: usd("10000"),
    closingCashSource: "cash snapshot",
    obligations: usd("2000"),
    obligationsSource: "due obligations",
    requiredReserveBalance: usd("3000"),
    reserveSource: "reserve policy",
    existingEarmarks: usd("1000"),
    earmarksSource: "existing assignments",
    references: {
      cashAccounts: reference("cash-accounts"),
      obligations: reference("obligations"),
      reserves: reference("reserves"),
      earmarks: reference("earmarks"),
    },
    coverage: {
      cashAccounts: "complete",
      obligations: "complete",
      reserves: "complete",
      earmarks: "complete",
    },
    reconciliationFlags: [],
  },
  goals: [
    {
      id: "mortgage",
      priority: 1,
      target: usd("4000"),
      funded: usd("1000"),
      source: "configured goal",
      reference: reference("goal-mortgage"),
    },
    {
      id: "reserve-growth",
      priority: 2,
      target: usd("5000"),
      funded: usd("4000"),
      source: "configured goal",
      reference: reference("goal-reserve"),
    },
  ],
};

test("proposes surplus after protecting obligations, full reserve, and earmarks", () => {
  const result = createMonthEndSurplusProposal(base);
  assert.equal(result.status, "ready");
  if (result.status !== "ready") return;
  assert.equal(result.protected.total.minor, "6000");
  assert.equal(result.surplus.minor, "4000");
  assert.deepEqual(
    result.allocations.map(({ goalId, amount }) => [goalId, amount.minor]),
    [
      ["mortgage", "3000"],
      ["reserve-growth", "1000"],
    ],
  );
  assert.equal(result.remainder.minor, "0");
  assert.equal(result.statusOfAllocations, "proposed");
});

test("incomplete or unresolved evidence makes the proposal unavailable", () => {
  const input = {
    ...base,
    evidence: {
      ...base.evidence,
      coverage: { ...base.evidence.coverage, cashAccounts: "incomplete" as const },
      reconciliationFlags: [{ id: "unmatched", resolved: false }],
    },
  };
  const result = createMonthEndSurplusProposal(input);
  assert.deepEqual(result.status === "unavailable" && result.reasons, [
    "cash-accounts-incomplete",
    "unresolved-reconciliation:unmatched",
  ]);
});

test("ambiguous equal-priority goals do not receive an arbitrary ordering", () => {
  const input = {
    ...base,
    goals: base.goals.map((goal) => ({ ...goal, priority: 1, target: usd("6000") })),
  };
  const result = createMonthEndSurplusProposal(input);
  assert.equal(result.status, "unavailable");
  assert.ok(result.status === "unavailable" && result.reasons.includes("ambiguous-goal-priority"));
});

test("zero surplus and a single partially funded goal remain determinate", () => {
  const noSurplus = { ...base, evidence: { ...base.evidence, closingCash: usd("6000") } };
  assert.equal(createMonthEndSurplusProposal(noSurplus).status, "ready");
  const oneGoal = { ...base, goals: [{ ...base.goals[0]!, target: usd("6000") }] };
  const result = createMonthEndSurplusProposal(oneGoal);
  assert.equal(result.status, "ready");
  assert.ok(result.status === "ready");
  assert.equal(result.allocations[0]?.amount.minor, "4000");
});

test("reports a protected cash deficit without proposing a negative amount", () => {
  const input = { ...base, evidence: { ...base.evidence, closingCash: usd("5000") } };
  const result = createMonthEndSurplusProposal(input);
  assert.equal(result.status, "ready");
  assert.ok(result.status === "ready");
  assert.equal(result.protectedCashShortfall.minor, "1000");
  assert.equal(result.surplus.minor, "0");
  assert.deepEqual(result.allocations, []);
});

test("rejects invalid month-end dates, currencies, amounts, and duplicate goals", () => {
  assert.throws(
    () =>
      createMonthEndSurplusProposal({
        ...base,
        evidence: { ...base.evidence, closingOn: "2026-09-29" },
      }),
    InvalidMonthEndReviewError,
  );
  assert.throws(
    () =>
      createMonthEndSurplusProposal({
        ...base,
        evidence: { ...base.evidence, obligations: { currency: "EUR", minor: "1" } },
      }),
    InvalidMonthEndReviewError,
  );
  assert.throws(
    () =>
      createMonthEndSurplusProposal({
        ...base,
        evidence: { ...base.evidence, closingCash: usd("01") },
      }),
    InvalidMonthEndReviewError,
  );
  assert.throws(
    () => createMonthEndSurplusProposal({ ...base, goals: [base.goals[0]!, base.goals[0]!] }),
    InvalidMonthEndReviewError,
  );
});
