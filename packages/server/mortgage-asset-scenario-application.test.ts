import assert from "node:assert/strict";
import test from "node:test";

import { compareFixedRateMortgagePlans } from "../domain/src/mortgage-comparison.ts";
import type { MortgageAssetScenarioInput } from "../domain/src/mortgage-asset-scenario-input.ts";
import { AccessTokenVerificationError } from "./access.ts";
import type { MortgagePayoffResult } from "./mortgage-service.ts";
import { createMortgageAssetScenarioApplication } from "./mortgage-asset-scenario-application.ts";
import { createMortgageAssetScenarioFateApi } from "./mortgage-asset-scenario-fate.ts";
import { createMortgageAssetScenarioService } from "./mortgage-asset-scenario-service.ts";

const usd = (minor: string) => ({ currency: "USD", minor });
const actor = { issuer: "https://synthetic.test", subject: "owner" };

function scenario(overrides: Partial<MortgageAssetScenarioInput> = {}): MortgageAssetScenarioInput {
  return {
    id: "bridge",
    name: "Bridge",
    mortgageId: "mortgage-1",
    statementRevision: 1,
    termsRevision: 1,
    extraMonthlyPrincipal: usd("0"),
    startsOn: "2028-01-01",
    endsOn: "2028-04-01",
    selectedLots: [],
    contributions: [{ id: "deposit", date: "2028-02-01", amount: usd("50") }],
    ...overrides,
  };
}

function mortgageBook(statementRevision = 1) {
  return {
    householdId: "home",
    role: "owner" as const,
    statements: [
      {
        statement: {
          id: "mortgage-1",
          accountId: "mortgage-account",
          obligationId: "obligation",
          planSetupRevision: 1,
          principal: usd("1000"),
          asOfOn: "2028-01-01",
          nextPaymentOn: "2028-02-01",
          annualInterestRatePercent: "0",
          monthlyPrincipalAndInterest: usd("300"),
          monthlyEscrow: usd("0"),
          monthlyMortgageInsurance: usd("0"),
          monthlyOtherCharges: usd("0"),
          totalMonthlyPayment: usd("300"),
          source: "synthetic",
        },
        revision: statementRevision,
        createdAt: "2028-01-01T00:00:00Z",
        createdBy: actor,
      },
    ],
    terms: [],
    eligibility: [],
    budgetLinks: [],
    strategyRevision: 0,
  };
}

function payoff(): MortgagePayoffResult {
  const comparison = compareFixedRateMortgagePlans(
    {
      principal: usd("1000"),
      annualInterestRatePercent: "0",
      monthlyPrincipalAndInterest: usd("300"),
      monthlyEscrow: usd("0"),
      firstPaymentOn: "2028-02-01",
      paymentAnchorDay: 1,
      maxPayments: 12,
    },
    usd("0"),
  );
  return {
    householdId: "home",
    mortgageId: "mortgage-1",
    statementRevision: 1,
    termsRevision: 1,
    asOfOn: "2028-01-01",
    extraMonthlyPrincipal: usd("0"),
    projectionMode: "monthly-what-if",
    strategyRevision: null,
    unavailableReasons: [],
    status: "available",
    comparison,
    separateKnownCharges: {
      monthlyMortgageInsurance: usd("0"),
      monthlyOtherCharges: usd("0"),
      statementTotalMonthlyPayment: usd("300"),
      projectionCashFlow: "principal-and-interest-plus-escrow-only",
    },
  };
}

function knownInvestmentBook() {
  const stamp = { createdAt: "2028-01-01T00:00:00Z", createdBy: actor };
  return {
    rules: [],
    lots: [
      {
        ...stamp,
        lot: {
          id: "lot-1",
          assetId: "GLD",
          acquiredOn: "2027-01-01",
          quantity: { atoms: "10", scale: 0 },
          costBasis: usd("10000"),
        },
      },
    ],
    quotes: [
      {
        ...stamp,
        id: "quote-1",
        quote: {
          assetId: "GLD",
          unitPrice: { currency: "USD", minorAtoms: "1500", scale: 0 },
          observedAt: stamp.createdAt,
          source: "synthetic",
          delayed: false,
        },
      },
    ],
  };
}

function knownMetadata() {
  return [
    {
      revision: 1,
      createdAt: "2028-01-01T00:00:00Z",
      createdBy: actor,
      metadata: {
        lotId: "lot-1",
        accountId: "brokerage",
        assetTaxProfile: "taxable-security" as const,
        adjustedCostBasis: usd("10000"),
        source: "synthetic",
        holdingPeriodEvidence: {
          eligibleLongTermOn: "2027-01-01",
          policyId: "tax-1",
          policyRevision: 1,
          sourceEvidenceId: "rule-1",
        },
      },
    },
  ];
}

function knownAssumptions() {
  return [
    {
      householdId: "home",
      revision: 1,
      recordedAt: "2028-01-01T00:00:00Z",
      recordedBy: actor,
      assumptions: {
        id: "tax-1",
        status: "approved" as const,
        effectiveFrom: "2027-01-01",
        effectiveThrough: null,
        assetTaxProfile: "taxable-security" as const,
        accountIds: ["brokerage"],
        sourceEvidence: [
          {
            id: "rule-1",
            title: "Synthetic rule",
            url: "https://example.com/rule",
            retrievedOn: "2027-01-01",
            effectiveFrom: "2027-01-01",
            effectiveThrough: null,
          },
        ],
        components: [
          {
            id: "federal",
            jurisdiction: "US",
            treatment: "supported" as const,
            sourceEvidenceId: "rule-1",
            shortTermRateBps: 1000,
            longTermRateBps: 500,
          },
        ],
      },
    },
  ];
}

function fixture(savedScenario = scenario()) {
  const calls = {
    history: 0,
    mortgageBook: 0,
    compare: 0,
    investments: 0,
    taxes: 0,
  };
  const scenarios = {
    async getHistory() {
      calls.history += 1;
      return [
        {
          householdId: "home",
          scenario: savedScenario,
          revision: 1,
          createdAt: "2028-01-01T00:00:00Z",
          actor,
        },
      ];
    },
  };
  const mortgages = {
    async getBook() {
      calls.mortgageBook += 1;
      return mortgageBook();
    },
    async comparePayoff() {
      calls.compare += 1;
      return payoff();
    },
  };
  const investments = {
    async getBook() {
      calls.investments += 1;
      return {
        householdId: "home",
        role: "owner" as const,
        evaluatedAt: "2028-01-02T00:00:00Z",
        maxQuoteAgeSeconds: 86_400,
        book: { ...knownInvestmentBook(), taxLotMetadata: knownMetadata() },
        decisions: [],
        pendingRuleReview: null,
        lotSummaries: [],
        ruleEvaluations: [],
      };
    },
  };
  const taxes = {
    async getBook() {
      calls.taxes += 1;
      return {
        householdId: "home",
        role: "owner" as const,
        assumptions: knownAssumptions(),
      };
    },
  };
  return {
    calls,
    scenarios,
    mortgages,
    investments,
    taxes,
    app: createMortgageAssetScenarioApplication({
      scenarios,
      mortgages,
      investments,
      taxes,
    }),
  };
}

test("evaluates known coverage using authorized reads and real mortgage math", async () => {
  const selected = {
    lotId: "lot-1",
    quoteId: "quote-1",
    metadataRevision: 1,
    fees: usd("100"),
    taxAssumptionId: "tax-1",
    taxAssumptionRevision: 1,
  };
  const f = fixture(scenario({ selectedLots: [selected] }));
  const result = await f.app.evaluate({
    accessToken: "token",
    householdId: "home",
    scenarioId: "bridge",
    revision: 1,
  });
  assert.equal(result.status, "evaluated");
  if (result.status === "evaluated") {
    assert.ok(result.coverage);
    assert.ok(result.projection);
    assert.equal(result.coverage.status, "evaluated");
    if (result.coverage.status === "evaluated")
      assert.equal(result.coverage.coverage.kind, "estimated");
    assert.equal(result.projection.samples[1]?.afterTaxAssets?.minor, "14705");
    assert.deepEqual(
      result.evidence.map((entry) => entry.kind),
      [
        "scenario",
        "mortgage-statement",
        "mortgage-terms",
        "lot",
        "quote",
        "tax-metadata",
        "tax-assumption",
      ],
    );
    assert.deepEqual(
      result.projection.evidenceIds,
      result.evidence.map((entry) => entry.key),
    );
    assert.equal(result.evidence.find((entry) => entry.kind === "tax-metadata")?.revision, 1);
  }
  assert.deepEqual(f.calls, {
    history: 2,
    mortgageBook: 1,
    compare: 1,
    investments: 1,
    taxes: 1,
  });
});

test("evaluates with null asset coverage without inventing assets", async () => {
  const f = fixture();
  const result = await f.app.evaluate({
    accessToken: "token",
    householdId: "home",
    scenarioId: "bridge",
    revision: 1,
  });
  assert.equal(result.status, "evaluated");
  if (result.status === "evaluated") {
    assert.ok(result.coverage);
    assert.ok(result.projection);
    assert.equal(result.coverage.status, "unavailable");
    assert.equal(
      result.projection.samples.every((sample) => sample.afterTaxAssets === null),
      true,
    );
  }
});

test("returns pinned mortgage mismatch before comparison and rejects invalid input before reads", async () => {
  const mismatch = fixture();
  mismatch.mortgages.getBook = async () => mortgageBook(2);
  const mismatchResult = await mismatch.app.evaluate({
    accessToken: "token",
    householdId: "home",
    scenarioId: "bridge",
    revision: 1,
  });
  assert.equal(mismatchResult.status, "unavailable");
  assert.deepEqual(mismatchResult.reasons, ["mortgage-evidence-changed"]);
  assert.equal(mismatchResult.saved, null);
  assert.equal(mismatchResult.coverage, null);
  assert.equal(mismatchResult.projection, null);
  assert.equal(mismatch.calls.compare, 0);

  const invalid = fixture();
  await assert.rejects(
    () =>
      invalid.app.evaluate({
        accessToken: "token",
        householdId: "home",
        scenarioId: "bridge",
        revision: 0,
      }),
    /positive integer/,
  );
  assert.deepEqual(invalid.calls, {
    history: 0,
    mortgageBook: 0,
    compare: 0,
    investments: 0,
    taxes: 0,
  });
});

test("propagates read authorization failure before other evidence reads", async () => {
  const f = fixture();
  f.scenarios.getHistory = async () => {
    f.calls.history += 1;
    throw new Error("forbidden");
  };
  await assert.rejects(
    () =>
      f.app.evaluate({
        accessToken: "token",
        householdId: "home",
        scenarioId: "bridge",
        revision: 1,
      }),
    /forbidden/,
  );
  assert.deepEqual(f.calls, {
    history: 1,
    mortgageBook: 0,
    compare: 0,
    investments: 0,
    taxes: 0,
  });
});

test("Fate exposes the authorized projection query and rejects malformed or unauthorized calls", async () => {
  const f = fixture();
  const verifier = {
    async authenticate(token: string) {
      if (token === "owner-token") return actor;
      if (token === "reader-token") return { ...actor, subject: "reader" };
      throw new AccessTokenVerificationError("invalid assertion");
    },
  };
  const scenarioService = createMortgageAssetScenarioService({
    verifier,
    store: {
      getMembership: async ({ householdId, subject }: { householdId: string; subject: string }) =>
        householdId === "home" && subject === "owner"
          ? { householdId, role: "owner" as const }
          : null,
      listMortgageAssetScenarios: () => [],
      listMortgageAssetScenarioRevisions: () => f.scenarios.getHistory(),
      saveMortgageAssetScenario: () => {
        throw new Error("unused");
      },
    },
  });
  const app = createMortgageAssetScenarioApplication({
    scenarios: scenarioService,
    mortgages: f.mortgages,
    investments: f.investments,
    taxes: f.taxes,
  });
  const { handler } = createMortgageAssetScenarioFateApi({
    service: scenarioService,
    application: app,
    accessTokenFromRequest: (request) => request.headers.get("x-access") ?? "",
  });
  async function call(operation: Record<string, unknown>, token = "owner-token") {
    const response = await handler(
      new Request("https://yacht-club.test/api/mortgage-asset-scenarios", {
        method: "POST",
        headers: { "content-type": "application/json", "x-access": token },
        body: JSON.stringify({ version: 1, operations: [operation] }),
      }),
    );
    return (await response.json()) as {
      results: Array<{
        ok: boolean;
        data?: Record<string, unknown>;
        error?: { code: string };
      }>;
    };
  }
  const evaluated = await call({
    id: "projection",
    kind: "query",
    name: "mortgageAssetScenarioProjection",
    select: ["evaluation"],
    args: { householdId: "home", scenarioId: "bridge", revision: 1 },
  });
  assert.equal(evaluated.results[0]?.ok, true);
  const evaluation = evaluated.results[0]?.data?.evaluation as {
    status: string;
    projection: { samples: Array<{ mortgagePrincipal: { minor: string } }> };
  };
  assert.equal(evaluation.status, "evaluated");
  assert.deepEqual(
    evaluation.projection.samples.map((sample) => sample.mortgagePrincipal.minor),
    ["1000", "700", "400", "100"],
  );

  const unauthorized = await call(
    {
      id: "denied",
      kind: "query",
      name: "mortgageAssetScenarioProjection",
      select: [],
      args: { householdId: "home", scenarioId: "bridge", revision: 1 },
    },
    "reader-token",
  );
  assert.equal(unauthorized.results[0]?.error?.code, "FORBIDDEN");

  const malformed = await call({
    id: "bad",
    kind: "query",
    name: "mortgageAssetScenarioProjection",
    select: [],
    args: {
      householdId: "home",
      scenarioId: "bridge",
      revision: 1,
      extra: true,
    },
  });
  assert.equal(malformed.results[0]?.error?.code, "VALIDATION_ERROR");
});
