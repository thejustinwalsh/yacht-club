import assert from "node:assert/strict";
import test from "node:test";
import {
  createHouseholdStrategyClient,
  householdStrategyView,
} from "../src/household-strategy-client.ts";
import { createHouseholdStrategyFateApi } from "../../server/household-strategy-fate.ts";
import { parseHouseholdStrategyInput } from "../../domain/src/household-strategy-validation.ts";

const strategy = {
  currency: "USD",
  allocations: [],
  categories: [{ id: "monthly", label: "Monthly spending" }],
  expectedRevision: 0,
  requestId: "budget-save-1",
};

test("strategy client carries preparedBudgetId beside strategy and Fate rejects it inside policy", async () => {
  const snapshot = {
    householdId: "home",
    revision: 1,
    currency: "USD",
    allocations: [],
    categories: strategy.categories,
  };
  const saved: Array<{ input: unknown; preparedBudgetId?: string }> = [];
  const api = createHouseholdStrategyFateApi({
    service: {
      async getSnapshot({ householdId }: { householdId: string }) {
        return { householdId, role: "owner" as const, snapshot, catalog: null };
      },
      async save(input: { input: unknown; preparedBudgetId?: string }) {
        parseHouseholdStrategyInput(input.input);
        saved.push(input);
        return { snapshot, replayed: false };
      },
    } as never,
    accessTokenFromRequest: () => "synthetic",
  });
  const client = createHouseholdStrategyClient({
    url: "https://yacht.test/api/household-strategy",
    fetch: async (url, init) => api.handler(new Request(url, init)),
  });

  const accepted = await client.mutations.householdStrategy.save({
    input: { householdId: "home", strategy, preparedBudgetId: "prepared-review-1" },
    view: householdStrategyView,
  });
  assert.equal(accepted.error, undefined);
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.preparedBudgetId, "prepared-review-1");
  assert.equal(Object.hasOwn(saved[0]?.input as object, "preparedBudgetId"), false);

  const rejected = await client.mutations.householdStrategy.save({
    input: {
      householdId: "home",
      strategy: { ...strategy, preparedBudgetId: "prepared-review-1" },
    } as never,
    view: householdStrategyView,
  });
  assert.ok(rejected.error);
  assert.equal(saved.length, 1);
});
