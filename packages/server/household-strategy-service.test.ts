import assert from "node:assert/strict";
import test from "node:test";
import {
  createHouseholdStrategyService,
  HouseholdStrategyAuthorizationError,
} from "./household-strategy-service.ts";

function input(extra: Record<string, unknown> = {}) {
  return {
    currency: "USD",
    expectedRevision: 0,
    requestId: "strategy-1",
    allocations: [
      {
        id: "mortgage",
        label: "Mortgage principal",
        target: { kind: "mortgage-principal", id: "mortgage-1" },
        funding: "available-cash",
        amount: { kind: "fixed", amount: { currency: "USD", minor: "50000" } },
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
        startsOn: "2026-10-01",
        endsOn: null,
      },
    ],
    ...extra,
  };
}

function fixture(role: "owner" | "editor" | "read-only" | null = "owner", validateCoverage?: (householdId: string, policy: any, currency: string) => void) {
  const audit: unknown[][] = [];
  let stored: any = null;
  const store = {
    getMembership: () => (role ? { householdId: "h1", role } : null),
    latestSnapshot: () => stored,
    saveSnapshot: (value: any) => {
      stored = {
        householdId: value.householdId,
        revision: value.expectedRevision + 1,
        currency: value.currency,
        allocations: value.allocations,
        categories: value.categories ?? stored?.categories ?? [],
        investmentCoverage: Object.hasOwn(value, "investmentCoverage")
          ? value.investmentCoverage
          : stored?.investmentCoverage ?? null,
      };
      return { snapshot: stored, replayed: false };
    },
    transaction<T>(work: () => T) {
      return work();
    },
    insertAudit: (...args: unknown[]) => audit.push(args),
  };
  const service = createHouseholdStrategyService({
    verifier: { authenticate: async (token) => ({ issuer: "https://issuer", subject: token }) },
    store,
    references: () => ({
      targetExists: (target) => target.id === "mortgage-1",
      incomeSourceExists: (id) => id === "salary",
    }),
    validateInvestmentCoverage: validateCoverage,
  });
  return { service, audit, getStored: () => stored };
}

test("owner saves a validated strategy, binds the actor, and audits once", async () => {
  const owner = fixture();
  const saved = await owner.service.save({
    accessToken: "owner-subject",
    householdId: "h1",
    input: input(),
  });
  assert.equal(saved.snapshot.householdId, "h1");
  assert.equal(saved.snapshot.revision, 1);
  assert.equal(owner.audit.length, 1);
  assert.deepEqual((owner.getStored() as any).actor, undefined);
  assert.equal(owner.audit[0]![1], "household-strategy.save");
});

const coverage = {
  mortgageId: "mortgage-1",
  goalId: "goal-1",
  selections: [{ lotId: "lot-1", quantity: { kind: "full-lot" }, taxAssumptionsId: "tax-1", fees: null }],
};

test("coverage is explicit, validated on save, preserved by budget-only save, and explicitly clearable", async () => {
  const checks: unknown[][] = [];
  const owner = fixture("owner", (...args) => checks.push(args));
  const first = await owner.service.save({ accessToken: "owner", householdId: "h1", input: input({ investmentCoverage: coverage }) });
  assert.deepEqual(first.snapshot.investmentCoverage, coverage);
  await owner.service.save({ accessToken: "owner", householdId: "h1", input: input({ expectedRevision: 1, requestId: "budget" }) });
  assert.deepEqual(owner.getStored()?.investmentCoverage, coverage);
  await owner.service.save({ accessToken: "owner", householdId: "h1", input: input({ expectedRevision: 2, requestId: "clear", investmentCoverage: null }) });
  assert.equal(owner.getStored()?.investmentCoverage, null);
  assert.equal(checks.length, 2);
  const withoutValidator = fixture();
  await assert.rejects(() => withoutValidator.service.save({ accessToken: "owner", householdId: "h1", input: input({ investmentCoverage: coverage }) }), /cannot be validated/);
});

test("read access is available, but only owners can save", async () => {
  const reader = fixture("read-only");
  await assert.rejects(
    () => reader.service.save({ accessToken: "reader", householdId: "h1", input: input() }),
    HouseholdStrategyAuthorizationError,
  );
  const denied = fixture(null);
  await assert.rejects(
    () => denied.service.getSnapshot({ accessToken: "unknown", householdId: "h1" }),
    HouseholdStrategyAuthorizationError,
  );
});

test("requires household-scoped target references and rejects stale or malformed revisions", async () => {
  const owner = fixture();
  await assert.rejects(
    () =>
      owner.service.save({
        accessToken: "owner",
        householdId: "h1",
        input: input({ allocations: [{ ...input().allocations[0], target: { kind: "debt", id: "foreign" } }] }),
      }),
    /not in this household/,
  );
  await assert.rejects(
    () => owner.service.save({ accessToken: "owner", householdId: "h1", input: input({ expectedRevision: -1 }) }),
    /input is invalid/,
  );
  await assert.rejects(
    () => owner.service.save({ accessToken: "owner", householdId: "h1", input: input({ requestId: "bad id" }) }),
    /Request id is invalid/,
  );
});

test("replayed request does not create a second audit event", async () => {
  const owner = fixture();
  let audits = 0;
  const replayStore = {
    getMembership: () => ({ householdId: "h1", role: "owner" as const }),
    latestSnapshot: () => null,
    saveSnapshot: (value: any) => ({ snapshot: { householdId: value.householdId, revision: 1, currency: value.currency, allocations: value.allocations }, replayed: true }),
    transaction<T>(work: () => T) { return work(); },
    insertAudit: () => { audits++; },
  };
  const replayService = createHouseholdStrategyService({
    verifier: { authenticate: async (token) => ({ issuer: "https://issuer", subject: token }) },
    store: replayStore,
    references: () => ({ targetExists: () => true, incomeSourceExists: () => true }),
  });
  await replayService.save({ accessToken: "owner", householdId: "h1", input: input() });
  assert.equal(audits, 0);
});
