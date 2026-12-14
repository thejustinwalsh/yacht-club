import assert from "node:assert/strict";
import test from "node:test";
import { AccessTokenVerificationError } from "./access.ts";
import { createHouseholdStrategyFateApi } from "./household-strategy-fate.ts";
import { createHouseholdStrategyService } from "./household-strategy-service.ts";
import { HouseholdStrategyRequestConflictError, HouseholdStrategyRevisionConflictError } from "../storage/household-strategy.ts";

const strategy = (extra: Record<string, unknown> = {}) => ({
  currency: "USD",
  expectedRevision: 0,
  requestId: "strategy-1",
  allocations: [{
    id: "mortgage",
    label: "Mortgage principal",
    target: { kind: "mortgage-principal", id: "mortgage-1" },
    funding: "available-cash",
    amount: { kind: "fixed", amount: { currency: "USD", minor: "50000" } },
    schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
    startsOn: "2026-10-01",
    endsOn: null,
  }],
  ...extra,
});

function fixture() {
  let stored: any = null;
  const requests = new Map<string, string>();
  const roles = new Map([["owner", "owner"], ["reader", "read-only"]] as const);
  const service = createHouseholdStrategyService({
    verifier: { authenticate: async (token) => {
      if (!roles.has(token as "owner" | "reader")) throw new AccessTokenVerificationError("invalid");
      return { issuer: "https://issuer", subject: token };
    } },
    references: () => ({ targetExists: (target) => target.id === "mortgage-1", incomeSourceExists: () => true }),
    store: {
      getMembership: ({ subject }) => {
        const role = roles.get(subject as "owner" | "reader");
        return role ? { householdId: "h1", role } : null;
      },
      latestSnapshot: () => stored,
      transaction<T>(work: () => T) { return work(); },
      saveSnapshot: (input: any) => {
        const hash = JSON.stringify({ input: { currency: input.currency, allocations: input.allocations }, expectedRevision: input.expectedRevision, actor: input.actor });
        const prior = requests.get(input.requestId);
        if (prior) {
          if (prior !== hash) throw new HouseholdStrategyRequestConflictError("conflict");
          return { snapshot: stored, replayed: true };
        }
        const revision = stored?.revision ?? 0;
        if (input.expectedRevision !== revision) throw new HouseholdStrategyRevisionConflictError("stale");
        stored = { householdId: input.householdId, revision: revision + 1, currency: input.currency, allocations: input.allocations };
        requests.set(input.requestId, hash);
        return { snapshot: stored, replayed: false };
      },
      insertAudit: () => {},
    },
  });
  const { handler } = createHouseholdStrategyFateApi({ service, accessTokenFromRequest: (request) => request.headers.get("x-test") ?? "" });
  return handler;
}

async function call(handler: ReturnType<typeof createHouseholdStrategyFateApi>["handler"], name: string, input: unknown, token = "owner", query = false) {
  const response = await handler(new Request("https://yacht.test/api/household-strategy", {
    method: "POST",
    headers: { "content-type": "application/json", "x-test": token },
    body: JSON.stringify({ version: 1, operations: [{ id: "op", kind: query ? "query" : "mutation", name, select: [], ...(query ? { args: input } : { input }) }] }),
  }));
  const body = await response.json() as { results: Array<{ ok: boolean; error?: { code: string }; data?: any }> };
  return body.results[0]!;
}

test("Fate strategy query, save, replay, conflict, and read-only errors remain bounded", async () => {
  const handler = fixture();
  assert.equal((await call(handler, "householdStrategy", { householdId: "h1" }, "owner", true)).ok, true);
  const saved = await call(handler, "householdStrategy.save", { householdId: "h1", strategy: strategy() });
  assert.equal(saved.ok, true);
  assert.equal(saved.data.snapshot.revision, 1);
  assert.equal((await call(handler, "householdStrategy.save", { householdId: "h1", strategy: strategy() })).ok, true);
  assert.equal((await call(handler, "householdStrategy.save", { householdId: "h1", strategy: strategy({ requestId: "strategy-2" }) })).error?.code, "BAD_REQUEST");
  assert.equal((await call(handler, "householdStrategy.save", { householdId: "h1", strategy: strategy({ requestId: "reader" }) }, "reader")).error?.code, "FORBIDDEN");
  assert.equal((await call(handler, "householdStrategy", { householdId: "h1" }, "invalid", true)).error?.code, "UNAUTHORIZED");
});
