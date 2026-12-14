import assert from "node:assert/strict";
import test from "node:test";
import { createHouseholdFactsService } from "./household-facts-service.ts";
import type { AuthorizedHouseholdPlan } from "./setup-service.ts";
import type { HouseholdInvestmentBook } from "./investment-service.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";

const plan: AuthorizedHouseholdPlan = { householdId: "home-a", role: "read-only", plan: null };
const unrelated = async (): Promise<never> => {
  throw Error("Unrelated evidence read");
};
test("monthly browser facts authorize before the read and recheck afterwards", async () => {
  let authorized = true;
  let reads = 0;
  let revokeDuringRead = false;
  const service = createHouseholdFactsService({
    plan: {
      async getPlan(input) {
        assert.equal(input.householdId, "home-a");
        if (!authorized) throw Error("Denied");
        return plan;
      },
    },
    strategy: { getSnapshot: unrelated },
    cards: { getBook: unrelated },
    coverage: { getBook: unrelated },
    monthEnd: {
      read(householdId) {
        reads++;
        if (revokeDuringRead) authorized = false;
        return { householdId, status: "missing", record: null, reason: null };
      },
    },
  });
  const request = { householdId: "home-a", accessToken: "fixture" };
  const [answer] = await service.read(request, ["month-end"]);
  assert.equal(answer.source.kind, "saved-month-end-review");
  assert.equal(reads, 1);
  authorized = false;
  await assert.rejects(service.read(request, ["month-end"]), /Denied/);
  assert.equal(reads, 1);
  authorized = true;
  revokeDuringRead = true;
  await assert.rejects(service.read(request, ["month-end"]), /Denied/);
});

test("browser summary reads saved strategy when no completed plan exists", async () => {
  const strategy: HouseholdStrategy = {
    householdId: "home-a",
    revision: 3,
    currency: "USD",
    allocations: [
      {
        id: "mortgage-extra",
        label: "Extra mortgage principal",
        target: { kind: "mortgage-principal", id: "mortgage" },
        funding: "available-cash",
        amount: { kind: "fixed", amount: { currency: "USD", minor: "25000" } },
        schedule: { kind: "monthly", day: { policy: "last-day" } },
        startsOn: "2026-01-01",
        endsOn: null,
      },
    ],
  };
  let reads = 0;
  const service = createHouseholdFactsService({
    plan: { getPlan: async () => plan },
    strategy: {
      async getSnapshot() {
        reads++;
        return { householdId: "home-a", role: "read-only", snapshot: strategy, catalog: null };
      },
    },
    cards: { getBook: unrelated },
    coverage: { getBook: unrelated },
  });
  const [answer] = await service.read({ householdId: "home-a", accessToken: "fixture" }, [
    "summary",
  ]);
  assert.equal(reads, 1);
  assert.match(answer.text, /Extra mortgage principal: USD 250\.00/i);
  assert.match(answer.text, /available spending is not available yet/i);
  assert.deepEqual(answer.source, { kind: "household-strategy", strategyRevision: 3 });
});

test("investment signals read only the authorized investment book and recheck access", async () => {
  let authorized = true;
  let investmentReads = 0;
  const book: HouseholdInvestmentBook = {
    householdId: "home-a",
    role: "read-only",
    evaluatedAt: "2028-03-01T12:00:00.000Z",
    maxQuoteAgeSeconds: 900,
    book: { rules: [], lots: [], quotes: [], taxLotMetadata: [] },
    decisions: [],
    pendingRuleReview: null,
    lotSummaries: [],
    ruleEvaluations: [],
  };
  const service = createHouseholdFactsService({
    plan: {
      async getPlan(input) {
        if (input.householdId !== "home-a" || !authorized) throw Error("Denied");
        return plan;
      },
    },
    strategy: { getSnapshot: unrelated },
    cards: { getBook: unrelated },
    coverage: { getBook: unrelated },
    investments: {
      async getBook(input) {
        investmentReads++;
        assert.equal(input.householdId, "home-a");
        return book;
      },
    },
  });
  const request = { householdId: "home-a", accessToken: "fixture" };
  const [answer] = await service.read(request, ["investment-signals"]);
  assert.equal(answer.source.kind, "saved-investment-signals");
  assert.equal(investmentReads, 1);
  authorized = false;
  await assert.rejects(service.read(request, ["investment-signals"]), /Denied/);
  assert.equal(investmentReads, 1);
});

test("investment signals reject a book from another household", async () => {
  const otherBook: HouseholdInvestmentBook = {
    householdId: "home-b",
    role: "read-only",
    evaluatedAt: "2028-03-01T12:00:00.000Z",
    maxQuoteAgeSeconds: 900,
    book: { rules: [], lots: [], quotes: [], taxLotMetadata: [] },
    decisions: [],
    pendingRuleReview: null,
    lotSummaries: [],
    ruleEvaluations: [],
  };
  const service = createHouseholdFactsService({
    plan: { getPlan: async () => plan },
    strategy: { getSnapshot: unrelated },
    cards: { getBook: unrelated },
    coverage: { getBook: unrelated },
    investments: {
      getBook: async () => otherBook,
    },
  });
  await assert.rejects(
    service.read({ householdId: "home-a", accessToken: "fixture" }, ["investment-signals"]),
    /scope does not match/,
  );
});
