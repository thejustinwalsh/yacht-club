import assert from "node:assert/strict";
import test from "node:test";
import { createSavedMonthEndReviewReader } from "./saved-month-end-review.ts";
import { createMonthEndSurplusProposal } from "../domain/src/month-end-review.ts";
import type { MonthEndReviewRecord } from "../storage/month-end-reviews.ts";

function record(householdId: string, month: string): MonthEndReviewRecord {
  const [year, monthNumber] = month.split("-").map(Number);
  const closingOn = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
  const reference = { sourceId: "test-source", revision: 1, provenance: "test evidence" };
  const input = {
    reviewId: `month-end:${month}`,
    evidence: {
      status: "verified" as const,
      month,
      closingOn,
      closingCash: { currency: "USD", minor: "0" },
      closingCashSource: "test evidence",
      obligations: { currency: "USD", minor: "0" },
      obligationsSource: "test evidence",
      requiredReserveBalance: { currency: "USD", minor: "0" },
      reserveSource: "test evidence",
      existingEarmarks: { currency: "USD", minor: "0" },
      earmarksSource: "test evidence",
      references: {
        cashAccounts: reference,
        obligations: reference,
        reserves: reference,
        earmarks: reference,
      },
      coverage: {
        cashAccounts: "complete" as const,
        obligations: "complete" as const,
        reserves: "complete" as const,
        earmarks: "complete" as const,
      },
      reconciliationFlags: [],
    },
    goals: [],
  };
  return {
    householdId,
    month,
    revision: 1,
    requestId: `request:${month}`,
    createdAt: `${closingOn}T12:00:00.000Z`,
    input,
    result: createMonthEndSurplusProposal(input),
  };
}

test("uses the household-local current month at a UTC month boundary", () => {
  let askedMonth: string | undefined;
  const saved = record("home-a", "2026-08");
  const reader = createSavedMonthEndReviewReader({
    householdTimezone: () => "America/Los_Angeles",
    latestBefore: (householdId, currentMonth) => {
      assert.equal(householdId, "home-a");
      askedMonth = currentMonth;
      return saved;
    },
    now: () => new Date("2026-10-01T01:00:00.000Z"),
  });

  assert.deepEqual(reader.read("home-a"), {
    householdId: "home-a",
    status: "available",
    record: saved,
    reason: null,
  });
  assert.equal(askedMonth, "2026-09");
});

test("missing or invalid timezone is unavailable without consulting the store", () => {
  let storeCalls = 0;
  for (const timezone of [null, "Mars/Olympus_Mons"]) {
    const reader = createSavedMonthEndReviewReader({
      householdTimezone: () => timezone,
      latestBefore: () => {
        storeCalls += 1;
        return null;
      },
      now: () => new Date("2026-10-01T00:00:00.000Z"),
    });
    assert.deepEqual(reader.read("home-a"), {
      householdId: "home-a",
      status: "unavailable",
      record: null,
      reason: "household-timezone-unavailable",
    });
  }
  assert.equal(storeCalls, 0);
});

test("rejects a store result scoped to another household", () => {
  const reader = createSavedMonthEndReviewReader({
    householdTimezone: () => "UTC",
    latestBefore: () => record("home-b", "2026-09"),
    now: () => new Date("2026-10-15T00:00:00.000Z"),
  });
  assert.deepEqual(reader.read("home-a"), {
    householdId: "home-a",
    status: "missing",
    record: null,
    reason: null,
  });
});

test("rejects current and future records defensively", () => {
  for (const month of ["2026-10", "2026-11"]) {
    const reader = createSavedMonthEndReviewReader({
      householdTimezone: () => "UTC",
      latestBefore: () => record("home-a", month),
      now: () => new Date("2026-10-15T00:00:00.000Z"),
    });
    assert.equal(reader.read("home-a").status, "missing");
  }
});

test("reports a missing saved review", () => {
  const reader = createSavedMonthEndReviewReader({
    householdTimezone: () => "UTC",
    latestBefore: () => null,
    now: () => new Date("2026-10-15T00:00:00.000Z"),
  });
  assert.deepEqual(reader.read("home-a"), {
    householdId: "home-a",
    status: "missing",
    record: null,
    reason: null,
  });
});
