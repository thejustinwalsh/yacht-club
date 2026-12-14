import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateGoalCoverage,
  InvalidGoalPolicyError,
  validateGoalPolicySnapshot,
  type GoalPolicySnapshotDto,
} from "../src/goal-policy.ts";

const money = (minor: string, currency = "USD") => ({ minor, currency });
const snapshot = (overrides: Partial<GoalPolicySnapshotDto> = {}): GoalPolicySnapshotDto => ({
  householdId: "household-a",
  revision: 1,
  asOfOn: "2026-09-30",
  goals: [
    {
      id: "mortgage",
      label: "Mortgage",
      target: money("10000"),
      targetOn: null,
      priority: 1,
      source: "synthetic plan",
    },
  ],
  reserves: [
    {
      id: "reserve",
      label: "Protected reserve",
      minimum: money("5000"),
      target: null,
      source: "synthetic plan",
    },
  ],
  coverageInputs: [
    {
      goalId: "mortgage",
      alreadyAllocatedToGoal: money("2000"),
      protectedReserveShortfall: money("1000"),
      allocationSource: "synthetic allocation review",
      reserveSource: "synthetic reserve review",
    },
  ],
  ...overrides,
});

test("validates one-currency versioned snapshots and delegates exact coverage arithmetic", () => {
  const result = calculateGoalCoverage(snapshot(), "mortgage", money("5000"));
  assert.equal(result.status, "ready");
  if (result.status === "ready") {
    assert.equal(result.coverage.allocatedToReserve?.minor, "1000");
    assert.equal(result.coverage.allocatedToGoal?.minor, "4000");
    assert.equal(result.coverage.remainder?.minor, "0");
  }
  const unknown = calculateGoalCoverage(
    snapshot({
      coverageInputs: [
        {
          goalId: "mortgage",
          alreadyAllocatedToGoal: null,
          protectedReserveShortfall: money("1000"),
          allocationSource: "unknown",
          reserveSource: "known",
        },
      ],
    }),
    "mortgage",
    money("1"),
  );
  assert.deepEqual(unknown, { status: "unknown", missing: ["goal-allocation"] });
  assert.throws(
    () =>
      validateGoalPolicySnapshot(
        snapshot({ goals: [snapshot().goals[0]!, { ...snapshot().goals[0]!, id: "mortgage" }] }),
      ),
    InvalidGoalPolicyError,
  );
  assert.throws(
    () =>
      validateGoalPolicySnapshot(
        snapshot({
          reserves: [{ ...snapshot().reserves[0]!, minimum: money("5000"), target: money("4000") }],
        }),
      ),
    InvalidGoalPolicyError,
  );
  assert.throws(
    () =>
      validateGoalPolicySnapshot(
        snapshot({ goals: [{ ...snapshot().goals[0]!, target: money("1", "EUR") }] }),
      ),
    InvalidGoalPolicyError,
  );
});

test("validates essential-expense reserve basis and dated balance evidence exactly", () => {
  const valid = snapshot({
    reserves: [
      {
        id: "reserve",
        label: "Emergency reserve",
        minimum: money("500"),
        target: money("1200"),
        source: "plan",
        targetBasis: {
          kind: "essential-expenses",
          months: 12,
          monthlySpending: money("100"),
          source: "plan basis",
        },
        balanceEvidence: { amount: money("900"), asOfOn: "2026-09-29", source: "statement" },
      },
    ],
  });
  assert.equal(validateGoalPolicySnapshot(valid), valid);
  for (const reserve of [
    { ...valid.reserves[0]!, target: money("1201") },
    { ...valid.reserves[0]!, target: null },
    {
      ...valid.reserves[0]!,
      targetBasis: {
        kind: "essential-expenses" as const,
        months: 121,
        monthlySpending: money("100"),
        source: "plan",
      },
    },
    {
      ...valid.reserves[0]!,
      target: money("1"),
      targetBasis: {
        kind: "essential-expenses" as const,
        months: 12,
        monthlySpending: null,
        source: "plan",
      },
    },
    {
      ...valid.reserves[0]!,
      balanceEvidence: { amount: money("0"), asOfOn: "2026-10-01", source: "future" },
    },
  ])
    assert.throws(
      () => validateGoalPolicySnapshot(snapshot({ reserves: [reserve] })),
      InvalidGoalPolicyError,
    );
  const unresolved = snapshot({
    reserves: [
      {
        id: "reserve",
        label: "Emergency reserve",
        minimum: money("0"),
        target: null,
        source: "plan",
        targetBasis: {
          kind: "essential-expenses",
          months: 3,
          monthlySpending: null,
          source: "plan basis",
        },
      },
    ],
  });
  assert.equal(validateGoalPolicySnapshot(unresolved), unresolved);
});
