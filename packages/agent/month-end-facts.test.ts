import assert from "node:assert/strict";
import test from "node:test";
import type { MonthEndReviewRecord } from "../storage/month-end-reviews.ts";
import { answerSavedMonthEndReview } from "./month-end-facts.ts";

const base: MonthEndReviewRecord = {
  householdId: "household",
  month: "2026-08",
  revision: 2,
  requestId: "request-2",
  createdAt: "2026-09-03T12:00:00.000Z",
  input: {
    reviewId: "month-end:2026-08",
    evidence: {
      status: "verified",
      month: "2026-08",
      closingOn: "2026-08-31",
      closingCash: { currency: "USD", minor: "100000" },
      closingCashSource: "Owner-reconciled cash accounts",
      obligations: { currency: "USD", minor: "20000" },
      obligationsSource: "Owner-reconciled obligations",
      requiredReserveBalance: { currency: "USD", minor: "30000" },
      reserveSource: "goal-policy:4",
      existingEarmarks: { currency: "USD", minor: "5000" },
      earmarksSource: "Owner-reconciled earmarks",
      references: {
        cashAccounts: { sourceId: "cash", revision: 3, provenance: "Closing statements" },
        obligations: { sourceId: "bills", revision: 5, provenance: "Due obligations" },
        reserves: { sourceId: "policy", revision: 4, provenance: "Configured reserve floors" },
        earmarks: { sourceId: "earmarks", revision: 2, provenance: "Existing goal assignments" },
      },
      coverage: {
        cashAccounts: "complete",
        obligations: "complete",
        reserves: "complete",
        earmarks: "complete",
      },
      reconciliationFlags: [{ id: "statement-check", resolved: true }],
    },
    goals: [
      {
        id: "mortgage",
        label: "Mortgage freedom",
        priority: 1,
        target: { currency: "USD", minor: "100000" },
        funded: { currency: "USD", minor: "0" },
        source: "Goal policy",
        reference: { sourceId: "goal-policy", revision: 4, provenance: "Configured goal" },
      },
    ],
  },
  result: {
    status: "ready",
    reviewId: "month-end:2026-08",
    month: "2026-08",
    closingOn: "2026-08-31",
    closingCash: { currency: "USD", minor: "100000" },
    protected: {
      obligations: { currency: "USD", minor: "20000" },
      requiredReserveBalance: { currency: "USD", minor: "30000" },
      existingEarmarks: { currency: "USD", minor: "5000" },
      total: { currency: "USD", minor: "55000" },
    },
    protectedCashShortfall: { currency: "USD", minor: "0" },
    surplus: { currency: "USD", minor: "45000" },
    allocations: [
      {
        goalId: "mortgage",
        priority: 1,
        amount: { currency: "USD", minor: "45000" },
        status: "proposed",
      },
    ],
    remainder: { currency: "USD", minor: "0" },
    statusOfAllocations: "proposed",
  },
};

test("saved month-end fact states exact proposed amounts and carries evidence provenance", () => {
  const fact = answerSavedMonthEndReview(base);
  assert.equal(fact.status, "ready");
  assert.equal(fact.title, "Month-end review for 2026-08");
  assert.match(fact.message, /owner-reconciled proposal/i);
  assert.match(fact.message, /USD 450\.00 proposed for Mortgage freedom/);
  assert.match(fact.message, /not completed transfers/);
  assert.ok(fact.message.trim().split(/\s+/).length <= 100);
  assert.equal(fact.source.revision, 2);
  assert.equal(fact.source.createdAt, "2026-09-03T12:00:00.000Z");
  assert.deepEqual(fact.source.evidence[0], {
    category: "cash accounts",
    sourceId: "cash",
    revision: 3,
    provenance: "Closing statements",
  });
  assert.deepEqual(fact.source.coverage, {
    cashAccounts: "complete",
    obligations: "complete",
    reserves: "complete",
    earmarks: "complete",
  });
  assert.deepEqual(fact.source.reconciliationFlags, [{ id: "statement-check", resolved: true }]);
  assert.equal("actor" in fact.source, false);
});

test("unavailable saved review gives reasons without filling missing evidence with zero", () => {
  const fact = answerSavedMonthEndReview({
    ...base,
    result: {
      status: "unavailable",
      reviewId: "month-end:2026-08",
      month: "2026-08",
      reasons: ["cash-accounts-incomplete", "unresolved-reconciliation:bank-match"],
    },
  });
  assert.equal(fact.status, "unavailable");
  assert.match(fact.message, /cash-account coverage is incomplete/);
  assert.match(fact.message, /reconciliation item bank-match is unresolved/);
  assert.match(fact.message, /No surplus proposal is available/);
  assert.equal(fact.source.unavailableReasons.length, 2);
});

test("missing review is explicit and carries no fabricated amounts or actor data", () => {
  const fact = answerSavedMonthEndReview(null);
  assert.equal(fact.status, "missing");
  assert.equal(fact.message, "No saved month-end review is available.");
  assert.equal(fact.source.month, null);
  assert.deepEqual(fact.source.evidence, []);
});
