import type { SavedMonthEndReviewBook } from "./saved-month-end-review.ts";
import type { SavedInvestmentCoverageBook } from "./saved-investment-coverage-service.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import type { HouseholdCreditCardBook } from "./credit-card-service.ts";
import type { HouseholdInvestmentBook } from "./investment-service.ts";
import {
  AgentCredentialAuthenticationError,
  createAgentCredentialAuthenticator,
  generateAgentCredential,
} from "../security/agent-credential.ts";
import { openStorage, type HouseholdPlanSnapshot } from "../storage/index.ts";
import { AgentAuthorizationError, createAgentPlanService } from "./agent-plan-service.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner-a" };
const reader = { issuer, subject: "reader-a" };
const now = new Date("2028-03-01T12:00:00.000Z");

const draft: SetupDraftDto = {
  baseCurrency: { status: "known", value: "USD" },
  householdTimeZone: { status: "known", value: "America/Detroit" },
  asOfOn: { status: "known", value: "2028-02-28" },
  availableFunds: { status: "known", value: { currency: "USD", minor: "10000" } },
  incomeSources: {
    status: "known",
    value: [
      {
        id: "income",
        label: "Paycheck",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
        pay: {
          mode: "net",
          takeHome: { status: "known", value: { currency: "USD", minor: "5000" } },
        },
      },
    ],
  },
  obligations: { status: "known", value: [] },
  emptyObligationsAcknowledged: true,
};

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-agent-plan-"));
  const storage = openStorage({ path: join(directory, "household.sqlite") });
  storage.createHousehold({ id: "household-a", name: "Synthetic household" });
  storage.createHousehold({ id: "household-b", name: "Other household" });
  storage.bootstrapMembership({
    householdId: "household-a",
    issuer,
    subject: owner.subject,
    role: "owner",
    actor: owner,
  });
  storage.bootstrapMembership({
    householdId: "household-a",
    issuer,
    subject: reader.subject,
    role: "read-only",
    actor: owner,
  });
  storage.bootstrapMembership({
    householdId: "household-b",
    issuer,
    subject: owner.subject,
    role: "owner",
    actor: owner,
  });
  const saved = storage.saveSetupDraft({
    householdId: "household-a",
    draft,
    expectedRevision: 0,
    actor: owner,
  });
  storage.completeSetup({
    householdId: "household-a",
    expectedRevision: saved.revision,
    actor: owner,
  });
  const tokens = new Map([
    ["reader-token", reader],
    ["owner-token", owner],
    ["other-token", { issuer, subject: "other-a" }],
  ]);
  const service = (
    getHouseholdPlan: (
      householdId: string,
    ) => HouseholdPlanSnapshot | null | Promise<HouseholdPlanSnapshot | null> = (householdId) =>
      storage.getHouseholdPlan(householdId),
    getHouseholdStrategy: (
      householdId: string,
    ) => HouseholdStrategy | null | Promise<HouseholdStrategy | null> = (householdId) =>
      storage.householdStrategy().latestSnapshot(householdId),
    getHouseholdCreditCardBook?: (
      householdId: string,
      role: "owner" | "editor" | "read-only",
    ) => HouseholdCreditCardBook | null | Promise<HouseholdCreditCardBook | null>,
    getHouseholdInvestmentCoverage?: (
      householdId: string,
      role: "owner" | "editor" | "read-only",
    ) => SavedInvestmentCoverageBook | Promise<SavedInvestmentCoverageBook>,
    getMonthEndReview?: (
      householdId: string,
    ) => SavedMonthEndReviewBook | Promise<SavedMonthEndReviewBook>,
    getHouseholdInvestments?: (
      householdId: string,
      role: "owner" | "editor" | "read-only",
    ) => HouseholdInvestmentBook | null | Promise<HouseholdInvestmentBook | null>,
  ) =>
    createAgentPlanService({
      verifier: {
        async authenticate(token) {
          const identity = tokens.get(token);
          if (!identity) throw new Error("invalid token");
          return identity;
        },
      },
      lookups: {
        findMembership: async ({ identity, householdId }) =>
          storage.getMembership({ ...identity, householdId }),
        findAgentGrant: async (grantId) => storage.agentGrants().get(grantId),
      },
      getHouseholdPlan,
      getCurrentPaycheckAllocation: () => null,
      getHouseholdStrategy,
      getHouseholdCreditCardBook,
      getHouseholdInvestmentCoverage,
      getMonthEndReview,
      getHouseholdInvestments,
      now: () => now,
    });
  return {
    storage,
    service,
    createGrant(id = "grant-reader", overrides: Record<string, unknown> = {}) {
      return storage.agentGrants().create({
        id,
        agentId: "patch-agent",
        householdId: "household-a",
        issuer,
        subject: reader.subject,
        capabilities: ["read"],
        expiresAt: "2028-04-01T00:00:00.000Z",
        createdAt: "2028-03-01T00:00:00.000Z",
        actor: owner,
        ...overrides,
      });
    },
    close() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function request(overrides: Record<string, unknown> = {}) {
  return {
    accessToken: "reader-token",
    householdId: "household-a",
    agentId: "patch-agent",
    grantId: "grant-reader",
    intent: "summary" as const,
    ...overrides,
  };
}

test("read-only grant answers deterministic plan facts without exposing the draft", async () => {
  const f = fixture();
  try {
    f.createGrant();
    const answer = await f.service().answer(request());
    assert.equal(answer.source.kind, "saved-plan");
    assert.match(answer.text, /saved plan/i);
    assert.equal("sourceDraft" in answer, false);
    assert.equal(JSON.stringify(answer).includes("Paycheck"), false);
  } finally {
    f.close();
  }
});

test("investment-signal agent reads use the authorized household and recheck revocation", async () => {
  const f = fixture();
  try {
    f.createGrant();
    let readScope: { householdId: string; role: string } | null = null;
    const book: HouseholdInvestmentBook = {
      householdId: "household-a",
      role: "read-only",
      evaluatedAt: "2028-03-01T12:00:00.000Z",
      maxQuoteAgeSeconds: 900,
      book: { rules: [], lots: [], quotes: [], taxLotMetadata: [] },
      decisions: [],
      pendingRuleReview: null,
      lotSummaries: [],
      ruleEvaluations: [],
    };
    const service = f.service(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (householdId, role) => {
        readScope = { householdId, role };
        return book;
      },
    );
    const answer = await service.answer(request({ intent: "investment-signals" }));
    assert.deepEqual(readScope, { householdId: "household-a", role: "read-only" });
    assert.equal(answer.source.kind, "saved-investment-signals");

    await assert.rejects(
      f
        .service(undefined, undefined, undefined, undefined, undefined, async () => ({
          ...book,
          householdId: "household-b",
        }))
        .answer(request({ intent: "investment-signals" })),
      AgentAuthorizationError,
    );

    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const delayed = f.service(undefined, undefined, undefined, undefined, undefined, async () => {
      await waiting;
      return book;
    });
    const pending = delayed.answer(request({ intent: "investment-signals" }));
    await new Promise((resolve) => setImmediate(resolve));
    f.storage.agentGrants().revoke({
      id: "grant-reader",
      householdId: "household-a",
      revokedAt: now.toISOString(),
      actor: owner,
    });
    release();
    await assert.rejects(pending, AgentAuthorizationError);
  } finally {
    f.close();
  }
});

test("budget and debt facts use the authorized household strategy scope", async () => {
  const f = fixture();
  try {
    f.createGrant();
    const budget = await f.service().answer(request({ intent: "budget" }));
    const debt = await f.service().answer(request({ intent: "debt" }));
    assert.equal(budget.source.kind, "household-strategy");
    assert.equal(debt.source.kind, "household-strategy");
    await assert.rejects(
      f
        .service(undefined, () => ({
          householdId: "household-b",
          revision: 1,
          currency: "USD",
          allocations: [],
        }))
        .answer(request({ intent: "debt" })),
      AgentAuthorizationError,
    );
  } finally {
    f.close();
  }
});

test("summary reads saved strategy when no completed plan is available", async () => {
  const f = fixture();
  try {
    f.createGrant();
    const strategy: HouseholdStrategy = {
      householdId: "household-a",
      revision: 5,
      currency: "USD",
      allocations: [
        {
          id: "reserve",
          label: "Emergency reserve",
          target: { kind: "reserve", id: "cash-reserve" },
          funding: "available-cash",
          amount: { kind: "fixed", amount: { currency: "USD", minor: "5000" } },
          schedule: { kind: "monthly", day: { policy: "last-day" } },
          startsOn: "2028-03-01",
          endsOn: null,
        },
      ],
    };
    let reads = 0;
    const service = f.service(
      () => null,
      (householdId) => {
        reads++;
        assert.equal(householdId, "household-a");
        return strategy;
      },
    );
    const answer = await service.answer(request());
    assert.equal(reads, 1);
    assert.match(answer.text, /Emergency reserve: USD 50\.00/i);
    assert.match(answer.text, /available spending is not available yet/i);
    assert.deepEqual(answer.source, { kind: "household-strategy", strategyRevision: 5 });

    const completedPlanAnswer = await f.service(undefined, () => strategy).answer(request());
    assert.equal(completedPlanAnswer.source.kind, "saved-plan");
    assert.match(completedPlanAnswer.text, /saved plan/i);
    assert.doesNotMatch(completedPlanAnswer.text, /available spending is not available yet/i);
  } finally {
    f.close();
  }
});

test("debt card facts use the same authorized household read scope", async () => {
  const f = fixture();
  try {
    f.createGrant();
    let readScope: { householdId: string; role: string } | null = null;
    const service = f.service(undefined, undefined, (householdId, role) => {
      readScope = { householdId, role };
      return {
        householdId,
        role,
        strategyRevision: 0,
        debtRules: [],
        cards: [
          {
            account: { id: "card-1", name: "Card", currency: "USD" },
            statement: null,
            payoff: null,
          },
        ],
      };
    });
    const answer = await service.answer(request({ intent: "debt" }));
    assert.deepEqual(readScope, { householdId: "household-a", role: "read-only" });
    assert.equal(answer.source.kind, "household-credit-card-plan");
    await assert.rejects(
      f
        .service(undefined, undefined, () => ({
          householdId: "household-b",
          role: "read-only",
          strategyRevision: 0,
          debtRules: [],
          cards: [
            {
              account: { id: "card-1", name: "Card", currency: "USD" },
              statement: null,
              payoff: null,
            },
          ],
        }))
        .answer(request({ intent: "debt" })),
      AgentAuthorizationError,
    );
  } finally {
    f.close();
  }
});

test("revocation during a strategy read is denied before returning debt facts", async () => {
  const f = fixture();
  try {
    f.createGrant();
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const service = f.service(undefined, async (householdId) => {
      await waiting;
      return f.storage.householdStrategy().latestSnapshot(householdId);
    });
    const pending = service.answer(request({ intent: "debt" }));
    await new Promise((resolve) => setImmediate(resolve));
    f.storage.agentGrants().revoke({
      id: "grant-reader",
      householdId: "household-a",
      revokedAt: now.toISOString(),
      actor: owner,
    });
    release();
    await assert.rejects(pending, AgentAuthorizationError);
  } finally {
    f.close();
  }
});

test("wrong agent, identity, household, expired, and revoked grants deny before plan reads", async () => {
  const f = fixture();
  try {
    f.createGrant();
    let reads = 0;
    const service = f.service(() => {
      reads++;
      return f.storage.getHouseholdPlan("household-a");
    });
    for (const denied of [
      request({ agentId: "other-agent" }),
      request({ accessToken: "owner-token" }),
      request({ householdId: "household-b" }),
    ]) {
      await assert.rejects(service.answer(denied), AgentAuthorizationError);
      assert.equal(reads, 0);
    }
    f.createGrant("grant-expired", {
      createdAt: "2028-01-01T00:00:00.000Z",
      expiresAt: "2028-02-01T00:00:00.000Z",
    });
    await assert.rejects(
      service.answer(request({ grantId: "grant-expired" })),
      AgentAuthorizationError,
    );
    assert.equal(reads, 0);
    f.storage.agentGrants().revoke({
      id: "grant-reader",
      householdId: "household-a",
      revokedAt: now.toISOString(),
      actor: owner,
    });
    await assert.rejects(service.answer(request()), AgentAuthorizationError);
    assert.equal(reads, 0);
  } finally {
    f.close();
  }
});

test("revocation during an asynchronous read is denied before returning facts", async () => {
  const f = fixture();
  try {
    f.createGrant();
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      release = resolve;
    });
    const service = f.service(async (householdId) => {
      const plan = f.storage.getHouseholdPlan(householdId);
      await started;
      return plan;
    });
    const pending = service.answer(request());
    await new Promise((resolve) => setImmediate(resolve));
    f.storage.agentGrants().revoke({
      id: "grant-reader",
      householdId: "household-a",
      revokedAt: now.toISOString(),
      actor: owner,
    });
    release();
    await assert.rejects(pending, AgentAuthorizationError);
  } finally {
    f.close();
  }
});

test("copies mutable request scope before verifier awaits", async () => {
  const f = fixture();
  try {
    f.createGrant();
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const service = createAgentPlanService({
      verifier: {
        async authenticate() {
          await waiting;
          return reader;
        },
      },
      lookups: {
        findMembership: async ({ identity, householdId }) =>
          f.storage.getMembership({ ...identity, householdId }),
        findAgentGrant: async (grantId) => f.storage.agentGrants().get(grantId),
      },
      getHouseholdPlan: (householdId) => f.storage.getHouseholdPlan(householdId),
      getCurrentPaycheckAllocation: () => null,
      now: () => now,
    });
    const mutable = request() as Record<string, unknown>;
    const pending = service.answer(mutable as never);
    mutable.householdId = "household-b";
    mutable.agentId = "other-agent";
    mutable.grantId = "other-grant";
    release();
    const answer = await pending;
    assert.match(answer.text, /saved plan/i);
  } finally {
    f.close();
  }
});

test("scoped agent credentials deny mismatched request bindings before reading the plan", async () => {
  const f = fixture();
  try {
    f.createGrant();
    const credential = generateAgentCredential();
    const authenticator = createAgentCredentialAuthenticator({
      getByDigest: (digest) =>
        digest === credential.tokenDigest ? { grantId: "grant-reader", revokedAt: null } : null,
      getGrant: () => f.storage.agentGrants().get("grant-reader"),
    });
    let reads = 0;
    const service = createAgentPlanService({
      agentAuthenticator: authenticator,
      lookups: {
        findMembership: async ({ identity, householdId }) =>
          f.storage.getMembership({ ...identity, householdId }),
        findAgentGrant: async (grantId) => f.storage.agentGrants().get(grantId),
      },
      getHouseholdPlan: (householdId) => {
        reads++;
        return f.storage.getHouseholdPlan(householdId);
      },
      getCurrentPaycheckAllocation: () => null,
      now: () => now,
    });
    for (const denied of [
      request({ accessToken: credential.token, grantId: "other-grant" }),
      request({ accessToken: credential.token, agentId: "other-agent" }),
      request({ accessToken: credential.token, householdId: "household-b" }),
    ]) {
      await assert.rejects(service.answer(denied), AgentAuthorizationError);
      assert.equal(reads, 0);
    }
    const answer = await service.answer(request({ accessToken: credential.token }));
    assert.match(answer.text, /saved plan/i);
    assert.equal(reads, 1);
  } finally {
    f.close();
  }
});

test("scoped credential revocation between plan read and post-read authorization fails", async () => {
  const f = fixture();
  try {
    f.createGrant();
    const credential = generateAgentCredential();
    let authenticates = 0;
    const authenticator = {
      async authenticate(token: string) {
        assert.equal(token, credential.token);
        authenticates++;
        if (authenticates > 1) throw new AgentCredentialAuthenticationError();
        return {
          identity: reader,
          householdId: "household-a",
          agentId: "patch-agent",
          grantId: "grant-reader",
        };
      },
    };
    const service = createAgentPlanService({
      agentAuthenticator: authenticator,
      lookups: {
        findMembership: async ({ identity, householdId }) =>
          f.storage.getMembership({ ...identity, householdId }),
        findAgentGrant: async (grantId) => f.storage.agentGrants().get(grantId),
      },
      getHouseholdPlan: (householdId) => f.storage.getHouseholdPlan(householdId),
      getCurrentPaycheckAllocation: () => null,
      now: () => now,
    });
    await assert.rejects(
      service.answer(request({ accessToken: credential.token })),
      AgentCredentialAuthenticationError,
    );
    assert.equal(authenticates, 2);
  } finally {
    f.close();
  }
});

function unconfiguredCoverage(householdId: string): SavedInvestmentCoverageBook {
  return {
    householdId,
    role: "read-only",
    expiresAt: null,
    snapshot: null,
    choices: { mortgages: [], goals: [], lots: [], rules: [], taxes: [] },
    result: {
      status: "unconfigured",
      reason: "coverage-policy-unconfigured",
      mortgagePrincipal: null,
      grossProceeds: null,
      fees: null,
      totalTax: null,
      netProceeds: null,
      coverage: null,
      entries: [],
      provenance: {
        strategyRevision: null,
        mortgageStatementRevision: null,
        goalRevision: null,
        evaluatedAt: null,
        saleOn: null,
      },
    },
  };
}

test("coverage facts use the authorized shared reader and recheck revoked grants", async () => {
  const f = fixture();
  try {
    f.createGrant();
    let reads = 0;
    const service = f.service(undefined, undefined, undefined, async (householdId, role) => {
      reads++;
      assert.equal(householdId, "household-a");
      assert.equal(role, "read-only");
      return unconfiguredCoverage(householdId);
    });
    const answer = await service.answer(request({ intent: "investment-coverage" }));
    assert.equal(answer.source.kind, "saved-investment-coverage");
    assert.equal(reads, 1);
    const wrongScope = f.service(undefined, undefined, undefined, async () =>
      unconfiguredCoverage("household-b"),
    );
    await assert.rejects(
      wrongScope.answer(request({ intent: "investment-coverage" })),
      AgentAuthorizationError,
    );
    const revoked = f.service(undefined, undefined, undefined, async (householdId) => {
      f.storage.agentGrants().revoke({
        id: "grant-reader",
        householdId: "household-a",
        actor: owner,
        revokedAt: now.toISOString(),
      });
      return unconfiguredCoverage(householdId);
    });
    await assert.rejects(
      revoked.answer(request({ intent: "investment-coverage" })),
      AgentAuthorizationError,
    );
  } finally {
    f.close();
  }
});

test("month-end reads remain scoped and recheck grant revocation after reading", async () => {
  const f = fixture();
  try {
    f.createGrant();
    const book = (householdId: string): SavedMonthEndReviewBook => ({
      householdId,
      status: "missing",
      record: null,
      reason: null,
    });
    const service = f.service(undefined, undefined, undefined, undefined, book);
    const answer = await service.answer(request({ intent: "month-end" }));
    assert.equal(answer.source.kind, "saved-month-end-review");
    await assert.rejects(
      f
        .service(undefined, undefined, undefined, undefined, () => book("household-b"))
        .answer(request({ intent: "month-end" })),
      AgentAuthorizationError,
    );
    const revoked = f.service(undefined, undefined, undefined, undefined, async (householdId) => {
      f.storage
        .agentGrants()
        .revoke({ id: "grant-reader", householdId, actor: owner, revokedAt: now.toISOString() });
      return book(householdId);
    });
    await assert.rejects(revoked.answer(request({ intent: "month-end" })), AgentAuthorizationError);
  } finally {
    f.close();
  }
});
