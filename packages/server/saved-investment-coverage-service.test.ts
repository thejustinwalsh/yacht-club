import assert from "node:assert/strict";
import test from "node:test";
import type { GoalPolicySnapshotDto } from "../domain/src/goal-policy.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import type { HouseholdInvestmentBook } from "./investment-service.ts";
import type { HouseholdMortgageBook } from "./mortgage-service.ts";
import { createGoalPolicyService } from "./goal-policy-service.ts";
import { createHouseholdStrategyService } from "./household-strategy-service.ts";
import { createInvestmentService } from "./investment-service.ts";
import { createMortgageService } from "./mortgage-service.ts";
import { createTaxAssumptionsService } from "./tax-assumptions-service.ts";
import {
  createSavedInvestmentCoverageService,
  InvestmentCoverageAuthorizationError,
  validateInvestmentCoverageReferences,
} from "./saved-investment-coverage-service.ts";

const householdId = "hh-one";
const request = { householdId, accessToken: "owner-token" };

type StrategyBook = Awaited<
  ReturnType<ReturnType<typeof createHouseholdStrategyService>["getSnapshot"]>
>;
type GoalBook = Awaited<ReturnType<ReturnType<typeof createGoalPolicyService>["getSnapshot"]>>;
type TaxBook = Awaited<ReturnType<ReturnType<typeof createTaxAssumptionsService>["getBook"]>>;

function emptyBooks(): {
  strategy: StrategyBook;
  mortgages: HouseholdMortgageBook;
  investments: HouseholdInvestmentBook;
  taxes: TaxBook;
  goals: GoalBook;
} {
  return {
    strategy: { householdId, role: "owner", snapshot: null, catalog: null },
    mortgages: {
      householdId,
      role: "owner",
      statements: [],
      terms: [],
      eligibility: [],
      budgetLinks: [],
      strategyRevision: 0,
    },
    investments: {
      householdId,
      role: "owner",
      evaluatedAt: "2028-02-01T00:00:00Z",
      maxQuoteAgeSeconds: 900,
      book: { lots: [], quotes: [], rules: [], taxLotMetadata: [] },
      decisions: [],
      pendingRuleReview: null,
      lotSummaries: [],
      ruleEvaluations: [],
    },
    taxes: { householdId, role: "owner", assumptions: [] },
    goals: { householdId, role: "owner", snapshot: null, pendingReserveReview: null },
  };
}

function fixture(
  overrides: {
    latestStrategy?: HouseholdStrategy | null;
    afterBookReads?: () => void;
  } = {},
) {
  const calls: string[] = [];
  let membership: { householdId: string; role: "owner" | "read-only" } | null = {
    householdId,
    role: "owner",
  };
  const books = emptyBooks();
  let latestStrategy = overrides.latestStrategy ?? books.strategy.snapshot;
  const storage = {
    getMembership(input: { householdId: string }) {
      calls.push(`membership:${input.householdId}`);
      return membership
        ? {
            householdId: membership.householdId,
            issuer: "https://issuer.invalid",
            subject: "owner",
            role: membership.role,
            createdAt: "2028-01-01T00:00:00Z",
            createdBy: { issuer: "https://issuer.invalid", subject: "owner" },
          }
        : null;
    },
    householdStrategy() {
      return {
        latestSnapshot: (id: string) => {
          calls.push(`strategy:${id}`);
          return latestStrategy;
        },
      };
    },
    transaction<T>(work: () => T): T {
      return work();
    },
    listMortgageStatements: (id: string) => {
      calls.push(`current-mortgages:${id}`);
      return books.mortgages.statements;
    },
    getInvestmentBook: (id: string) => {
      calls.push(`current-investments:${id}`);
      return books.investments.book;
    },
    listTaxAssumptions: (id: string) => {
      calls.push(`current-taxes:${id}`);
      return books.taxes.assumptions;
    },
    listTaxLotMetadata: (id: string) => {
      calls.push(`current-metadata:${id}`);
      return books.investments.book.taxLotMetadata;
    },
    goalPolicies: () => ({
      latestSnapshot: (id: string) => {
        calls.push(`current-goals:${id}`);
        return books.goals.snapshot;
      },
    }),
    listAccounts: (id: string) => {
      calls.push(`accounts:${id}`);
      return [];
    },
  };
  const dependencies = {
    verifier: {
      authenticate: async (token: string) => {
        calls.push(`authenticate:${token}`);
        return { issuer: "https://issuer.invalid", subject: "owner" };
      },
    },
    storage,
    mortgages: {
      getBookForAuthorizedHousehold: async (id: string, role: "owner" | "editor" | "read-only") => {
        calls.push(`mortgages:${id}`);
        return { ...books.mortgages, householdId: id, role };
      },
    },
    investments: {
      getBookForAuthorizedHousehold: async (id: string, role: "owner" | "editor" | "read-only") => {
        calls.push(`investments:${id}`);
        overrides.afterBookReads?.();
        return { ...books.investments, householdId: id, role };
      },
    },
  };
  const service = createSavedInvestmentCoverageService(dependencies);
  return {
    service,
    calls,
    books,
    setMembership(value: typeof membership) {
      membership = value;
    },
    setLatestStrategy(value: HouseholdStrategy | null) {
      latestStrategy = value;
    },
  };
}

test("denies missing membership before reading financial books and rechecks access after reads", async () => {
  const denied = fixture();
  denied.setMembership(null);
  await assert.rejects(() => denied.service.getBook(request), InvestmentCoverageAuthorizationError);
  assert.equal(
    denied.calls.some((call) => call.startsWith("mortgages:")),
    false,
  );

  // Revoke access during the parallel read wave; the post-read membership check must deny.
  const base = emptyBooks();
  let membershipChecks = 0;
  const identity = { issuer: "https://issuer.invalid", subject: "owner" };
  const options = {
    verifier: { authenticate: async () => identity },
    storage: {
      getMembership: () => {
        membershipChecks += 1;
        return membershipChecks === 1
          ? {
              householdId,
              ...identity,
              role: "owner" as const,
              createdAt: "2028-01-01T00:00:00Z",
              createdBy: identity,
            }
          : null;
      },
      householdStrategy: () => ({ latestSnapshot: () => null }),
      transaction: <T>(work: () => T) => work(),
      listMortgageStatements: () => [],
      getInvestmentBook: () => base.investments.book,
      listTaxAssumptions: () => [],
      listTaxLotMetadata: () => [],
      goalPolicies: () => ({ latestSnapshot: () => null }),
      listAccounts: () => [],
    },
    mortgages: {
      getBookForAuthorizedHousehold: async (
        id: string,
        role: "owner" | "editor" | "read-only",
      ) => ({ ...base.mortgages, householdId: id, role }),
    },
    investments: {
      getBookForAuthorizedHousehold: async (
        id: string,
        role: "owner" | "editor" | "read-only",
      ) => ({ ...base.investments, householdId: id, role }),
    },
  };
  const service = createSavedInvestmentCoverageService(options);
  await assert.rejects(() => service.getBook(request), InvestmentCoverageAuthorizationError);
  assert.equal(membershipChecks, 2);
});

test("captures the household and token before awaiting authentication", async () => {
  let finishAuthentication!: (identity: { issuer: string; subject: string }) => void;
  const observed: string[] = [];
  const books = emptyBooks();
  const service = createSavedInvestmentCoverageService({
    verifier: {
      authenticate: (token) => {
        observed.push(`auth:${token}`);
        return new Promise((resolve) => {
          finishAuthentication = resolve;
        });
      },
    },
    storage: {
      getMembership: ({ householdId: id }) => {
        observed.push(`membership:${id}`);
        return {
          householdId: id,
          issuer: "https://issuer.invalid",
          subject: "owner",
          role: "read-only" as const,
          createdAt: "2028-01-01T00:00:00Z",
          createdBy: { issuer: "https://issuer.invalid", subject: "owner" },
        };
      },
      householdStrategy: () => ({
        latestSnapshot: (id: string) => {
          observed.push(`latest:${id}`);
          return null;
        },
      }),
      transaction: <T>(work: () => T) => work(),
      listMortgageStatements: () => [],
      getInvestmentBook: () => books.investments.book,
      listTaxAssumptions: () => [],
      listTaxLotMetadata: () => [],
      goalPolicies: () => ({ latestSnapshot: () => null }),
      listAccounts: (id: string) => {
        observed.push(`accounts:${id}`);
        return [];
      },
    },
    mortgages: {
      getBookForAuthorizedHousehold: async (id: string, role: "owner" | "editor" | "read-only") => {
        observed.push(`mortgage:${id}`);
        return { ...books.mortgages, householdId: id, role };
      },
    },
    investments: {
      getBookForAuthorizedHousehold: async (id: string, role: "owner" | "editor" | "read-only") => {
        observed.push(`investment:${id}`);
        return { ...books.investments, householdId: id, role };
      },
    },
  });
  const mutableRequest = { householdId, accessToken: "owner-token" };
  const pending = service.getBook(mutableRequest);
  mutableRequest.householdId = "hh-other";
  mutableRequest.accessToken = "other-token";
  finishAuthentication({ issuer: "https://issuer.invalid", subject: "owner" });
  const result = await pending;
  assert.equal(result.householdId, householdId);
  assert.equal(result.role, "read-only");
  assert(observed.every((item) => !item.includes("hh-other") && !item.includes("other-token")));
  assert(observed.includes("auth:owner-token"));
});

test("rejects a strategy snapshot that changed during the parallel book reads", async () => {
  const current: HouseholdStrategy = {
    householdId,
    revision: 2,
    currency: "USD",
    allocations: [],
    investmentCoverage: null,
  };
  let race: ReturnType<typeof fixture>;
  race = fixture({
    latestStrategy: { ...current, revision: 1 },
    afterBookReads: () => race.setLatestStrategy(current),
  });
  await assert.rejects(
    () => race.service.getBook(request),
    /strategy changed while coverage was loading/,
  );
});

test("rejects a goal-policy revision that changes while books are being read", async () => {
  const books = emptyBooks();
  const oldGoal: GoalPolicySnapshotDto = {
    householdId,
    revision: 1,
    asOfOn: "2028-02-01",
    goals: [],
    reserves: [],
    coverageInputs: [],
  };
  let currentGoal: GoalPolicySnapshotDto = oldGoal;
  books.goals = { householdId, role: "owner", snapshot: oldGoal, pendingReserveReview: null };
  const service = createSavedInvestmentCoverageService({
    verifier: {
      authenticate: async () => ({ issuer: "https://issuer.invalid", subject: "owner" }),
    },
    storage: {
      getMembership: () => ({
        householdId,
        issuer: "https://issuer.invalid",
        subject: "owner",
        role: "owner" as const,
        createdAt: "2028-01-01T00:00:00Z",
        createdBy: { issuer: "https://issuer.invalid", subject: "owner" },
      }),
      householdStrategy: () => ({ latestSnapshot: () => null }),
      transaction: <T>(work: () => T) => work(),
      listMortgageStatements: () => [],
      getInvestmentBook: () => books.investments.book,
      listTaxAssumptions: () => [],
      listTaxLotMetadata: () => [],
      goalPolicies: () => ({ latestSnapshot: () => currentGoal }),
      listAccounts: () => [],
    },
    mortgages: {
      getBookForAuthorizedHousehold: async (id: string, role: "owner" | "editor" | "read-only") => {
        currentGoal = { ...oldGoal, revision: 2 };
        return { ...books.mortgages, householdId: id, role };
      },
    },
    investments: {
      getBookForAuthorizedHousehold: async (
        id: string,
        role: "owner" | "editor" | "read-only",
      ) => ({ ...books.investments, householdId: id, role }),
    },
  });
  await assert.rejects(
    () => service.getBook(request),
    /evidence changed|refresh|retry|changed while coverage was loading/i,
  );
});

test("rejects a role change during the authenticated coverage read", async () => {
  let changeMembership = () => {};
  let current: ReturnType<typeof fixture>;
  current = fixture({ afterBookReads: () => changeMembership() });
  changeMembership = () => current.setMembership({ householdId, role: "read-only" });
  await assert.rejects(
    () => current.service.getBook(request),
    /access changed while coverage was loading/,
  );
});

test("authenticated and trusted reads return the same current saved-plan evidence", async () => {
  const current = fixture();
  current.books.strategy.snapshot = {
    householdId,
    revision: 7,
    currency: "USD",
    allocations: [],
    investmentCoverage: {
      mortgageId: "mortgage-current",
      goalId: "goal-current",
      selections: [
        {
          lotId: "lot-not-present",
          quantity: { kind: "full-lot" },
          taxAssumptionsId: "tax-current",
          fees: null,
        },
      ],
    },
  };
  current.setLatestStrategy(current.books.strategy.snapshot);
  current.books.mortgages = {
    ...current.books.mortgages,
    statements: [
      {
        statement: {
          id: "mortgage-current",
          accountId: "mortgage-account",
          obligationId: "mortgage-obligation",
          planSetupRevision: 1,
          principal: { currency: "USD", minor: "20000" },
          asOfOn: "2028-01-01",
          nextPaymentOn: "2028-02-01",
          annualInterestRatePercent: "4",
          monthlyPrincipalAndInterest: null,
          monthlyEscrow: null,
          monthlyMortgageInsurance: null,
          monthlyOtherCharges: null,
          totalMonthlyPayment: null,
          source: "synthetic",
        },
        revision: 8,
        createdAt: "2028-01-01T00:00:00Z",
        createdBy: { issuer: "https://issuer.invalid", subject: "owner" },
      },
    ],
  };
  current.books.goals.snapshot = {
    householdId,
    revision: 9,
    asOfOn: "2028-01-01",
    goals: [
      {
        id: "goal-current",
        label: "Mortgage payoff",
        target: { currency: "USD", minor: "20000" },
        targetOn: null,
        priority: 1,
        source: "manual",
      },
    ],
    reserves: [],
    coverageInputs: [],
  };

  const authenticated = await current.service.getBook(request);
  const trusted = await current.service.getBookForAuthorizedHousehold(householdId, "owner");
  assert.deepEqual(trusted, authenticated);
  assert.equal(authenticated.snapshot?.revision, 7);
  assert.equal(authenticated.result.provenance.strategyRevision, 7);
  assert.equal(authenticated.result.provenance.mortgageStatementRevision, 8);
  assert.equal(authenticated.result.provenance.goalRevision, 9);
  assert.equal(authenticated.choices.mortgages[0]?.id, "mortgage-current");
  assert.equal(authenticated.choices.goals[0]?.id, "goal-current");
  assert.equal(authenticated.choices.goals[0]?.targetOn, null);
  assert.equal(current.calls.filter((call) => call.startsWith("authenticate:")).length, 1);
});

test("validates referenced mortgage, goal, lot, tax set and rule through the requested household scope", () => {
  const scopes: string[] = [];
  const policy = {
    mortgageId: "mortgage-1",
    goalId: "goal-1",
    selections: [
      {
        lotId: "lot-1",
        quantity: { kind: "sell-rule" as const, ruleId: "rule-1" },
        taxAssumptionsId: "tax-1",
        fees: null,
      },
    ],
  };
  const storage = {
    listMortgageStatements: (id: string) => {
      scopes.push(`mortgage:${id}`);
      return [{ statement: { id: "mortgage-1", principal: { currency: "USD", minor: "100" } } }];
    },
    goalPolicies: () => ({
      latestSnapshot: (id: string) => {
        scopes.push(`goals:${id}`);
        return { goals: [{ id: "goal-1", target: { currency: "USD", minor: "100" } }] };
      },
    }),
    getInvestmentBook: (id: string) => {
      scopes.push(`investments:${id}`);
      return {
        lots: [{ lot: { id: "lot-1", costBasis: { currency: "USD", minor: "10" } } }],
        rules: [{ rule: { id: "rule-1", lotId: "lot-1" } }],
      };
    },
    listTaxAssumptions: (id: string) => {
      scopes.push(`taxes:${id}`);
      return [{ assumptions: { id: "tax-1" } }];
    },
  };
  validateInvestmentCoverageReferences(storage, householdId, policy, "USD");
  assert.deepEqual(scopes, [
    "mortgage:hh-one",
    "goals:hh-one",
    "investments:hh-one",
    "taxes:hh-one",
  ]);
  assert.throws(
    () => validateInvestmentCoverageReferences(storage, "hh-other", policy, "EUR"),
    /household mortgage and goal/,
  );
});
