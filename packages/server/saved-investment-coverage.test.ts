import assert from "node:assert/strict";
import test from "node:test";
import { evaluateSellRule, summarizeInvestmentLot } from "../domain/src/investment-rules.ts";
import type { GoalPolicySnapshotDto } from "../domain/src/goal-policy.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import type {
  InvestmentLotDto,
  InvestmentQuoteObservationDto,
  SellRuleDto,
} from "../domain/src/investment-rules.ts";
import type { StoredTaxAssumptions } from "../storage/index.ts";
import type { HouseholdInvestmentBook } from "./investment-service.ts";
import type { HouseholdMortgageBook } from "./mortgage-service.ts";
import { evaluateSavedInvestmentCoverage } from "./saved-investment-coverage.ts";

const actor = { issuer: "test", subject: "owner" };
const evaluatedAt = "2028-02-01T00:00:00Z";
const quote: InvestmentQuoteObservationDto = {
  id: "q1",
  createdAt: evaluatedAt,
  quote: {
    assetId: "asset",
    unitPrice: { currency: "USD", minorAtoms: "2000", scale: 0 },
    observedAt: evaluatedAt,
    source: "synthetic",
    delayed: false,
  },
};
const primaryLot: InvestmentLotDto = {
  id: "lot",
  assetId: "asset",
  acquiredOn: "2027-01-01",
  quantity: { atoms: "10", scale: 0 },
  costBasis: { currency: "USD", minor: "5000" },
};
const rule: SellRuleDto = {
  id: "rule",
  lotId: "lot",
  kind: "price-above",
  sellFractionBps: 5000,
  threshold: { currency: "USD", minorAtoms: "1000", scale: 0 },
};
const assumption: StoredTaxAssumptions = {
  householdId: "hh",
  revision: 1,
  recordedAt: evaluatedAt,
  recordedBy: actor,
  assumptions: {
    id: "tax",
    effectiveFrom: "2027-01-01",
    effectiveThrough: null,
    status: "approved",
    assetTaxProfile: "taxable-security",
    accountIds: ["acct"],
    sourceEvidence: [
      {
        id: "src",
        title: "Policy",
        url: "https://example.test",
        retrievedOn: "2027-01-01",
        effectiveFrom: "2027-01-01",
        effectiveThrough: null,
      },
    ],
    components: [
      {
        id: "none",
        jurisdiction: "synthetic",
        treatment: "not-applicable",
        sourceEvidenceId: "src",
        shortTermRateBps: null,
        longTermRateBps: null,
      },
    ],
  },
};
const goals: GoalPolicySnapshotDto = {
  householdId: "hh",
  revision: 3,
  asOfOn: "2028-02-01",
  goals: [
    {
      id: "mortgage-goal",
      label: "Mortgage",
      target: { currency: "USD", minor: "999999" },
      targetOn: null,
      priority: 1,
      source: "manual",
    },
  ],
  reserves: [],
  coverageInputs: [
    {
      goalId: "mortgage-goal",
      alreadyAllocatedToGoal: { currency: "USD", minor: "10000" },
      protectedReserveShortfall: { currency: "USD", minor: "2000" },
      allocationSource: "ledger",
      reserveSource: "ledger",
    },
  ],
};

function strategy(
  quantity: NonNullable<
    HouseholdStrategy["investmentCoverage"]
  >["selections"][number]["quantity"] = { kind: "full-lot" },
): HouseholdStrategy {
  return {
    householdId: "hh",
    revision: 4,
    currency: "USD",
    allocations: [],
    investmentCoverage: {
      mortgageId: "mortgage",
      goalId: "mortgage-goal",
      selections: [
        {
          lotId: "lot",
          quantity,
          taxAssumptionsId: "tax",
          fees: { currency: "USD", minor: "100" },
        },
      ],
    },
  };
}
function mortgage(
  asOfOn = "2028-01-01",
  principal = { currency: "USD", minor: "20000" },
): HouseholdMortgageBook {
  return {
    householdId: "hh",
    role: "owner",
    statements: [
      {
        statement: {
          id: "mortgage",
          accountId: "mortgage-account",
          obligationId: "obligation",
          planSetupRevision: 1,
          principal,
          asOfOn,
          nextPaymentOn: "2028-03-01",
          annualInterestRatePercent: "4",
          monthlyPrincipalAndInterest: null,
          monthlyEscrow: null,
          monthlyMortgageInsurance: null,
          monthlyOtherCharges: null,
          totalMonthlyPayment: null,
          source: "synthetic",
        },
        revision: 9,
        createdAt: evaluatedAt,
        createdBy: actor,
      },
    ],
    terms: [],
    eligibility: [],
    budgetLinks: [],
    strategyRevision: 4,
  };
}
function investment(
  options: {
    at?: string;
    lot?: InvestmentLotDto;
    additionalLots?: readonly InvestmentLotDto[];
    threshold?: string;
  } = {},
): HouseholdInvestmentBook {
  const at = options.at ?? evaluatedAt;
  const selectedLot = options.lot ?? primaryLot;
  const lots = [selectedLot, ...(options.additionalLots ?? [])];
  const observation = { ...quote, createdAt: evaluatedAt, createdBy: actor };
  const storedLots = lots.map((lot) => ({ lot, createdAt: evaluatedAt, createdBy: actor }));
  const summaries = lots.map((lot) => ({
    lot: { lot, createdAt: evaluatedAt, createdBy: actor },
    quoteId: "q1",
    quoteMaxAgeSeconds: 900,
    summary: summarizeInvestmentLot({
      lot,
      quote: observation.quote,
      evaluatedAt: at,
      maxAgeSeconds: 900,
    }),
  }));
  const selectedRule: SellRuleDto = options.threshold
    ? {
        id: "rule",
        lotId: "lot",
        kind: "price-above",
        sellFractionBps: 5000,
        threshold: { currency: "USD", minorAtoms: options.threshold, scale: 0 },
      }
    : rule;
  const storedRule = {
    rule: selectedRule,
    revision: 6,
    createdAt: evaluatedAt,
    createdBy: actor,
    updatedAt: evaluatedAt,
    updatedBy: actor,
  };
  const evaluation = evaluateSellRule({
    rule: selectedRule,
    lot: selectedLot,
    quote: observation.quote,
    evaluatedAt: at,
    maxAgeSeconds: 900,
  });
  const metadata = lots.map((lot) => ({
    metadata: {
      lotId: lot.id,
      accountId: "acct",
      assetTaxProfile: "taxable-security" as const,
      adjustedCostBasis: lot.costBasis,
      source: "import",
      holdingPeriodEvidence: {
        eligibleLongTermOn: "2028-01-01",
        policyId: "tax",
        policyRevision: 1,
        sourceEvidenceId: "src",
      },
    },
    revision: 2,
    createdAt: evaluatedAt,
    createdBy: actor,
  }));
  return {
    householdId: "hh",
    role: "owner",
    evaluatedAt: at,
    maxQuoteAgeSeconds: 900,
    book: {
      lots: storedLots,
      quotes: [observation],
      rules: [storedRule],
      taxLotMetadata: metadata,
    },
    decisions: [],
    pendingRuleReview: null,
    lotSummaries: summaries,
    ruleEvaluations: [
      {
        rule: storedRule,
        quoteId: "q1",
        quoteMaxAgeSeconds: 900,
        evaluation,
        saleEconomics: null,
        basisEvidence: null,
      },
    ],
  };
}
function run(
  options: {
    policy?: HouseholdStrategy;
    investments?: HouseholdInvestmentBook;
    mortgages?: HouseholdMortgageBook;
    assumptions?: readonly StoredTaxAssumptions[];
    goalSnapshot?: GoalPolicySnapshotDto | null;
  } = {},
) {
  return evaluateSavedInvestmentCoverage({
    strategy: options.policy ?? strategy(),
    mortgages: options.mortgages ?? mortgage(),
    investments: options.investments ?? investment(),
    assumptions: options.assumptions ?? [assumption],
    goals: options.goalSnapshot === undefined ? goals : options.goalSnapshot,
  });
}

test("uses UTC evaluation date and current statement principal, then protects reserves before goal", () => {
  const result = run({ policy: strategy({ kind: "sell-rule", ruleId: "rule" }) });
  assert.equal(result.status, "estimated");
  assert.deepEqual(result.entries[0]?.quantity, { atoms: "5", scale: 0 });
  assert.equal(result.grossProceeds?.minor, "10000");
  assert.equal(result.coverage?.goalTarget.minor, "20000");
  assert.equal(result.coverage?.allocatedToReserve?.minor, "2000");
  assert.equal(result.coverage?.alreadyAllocatedToGoal.minor, "10000");
  assert.equal(result.provenance.saleOn, "2028-02-01");
});

test("applies tax effectiveness on evaluation day rather than the older statement date", () => {
  const taxExpiredBeforeEvaluation: StoredTaxAssumptions = {
    ...assumption,
    assumptions: { ...assumption.assumptions, effectiveThrough: "2028-01-31" },
  };
  const result = run({ assumptions: [taxExpiredBeforeEvaluation] });
  assert.equal(result.entries[0]?.reason, "tax-assumptions-mismatch");
});

test("full-lot quantity is explicit and unknown fees withhold net coverage", () => {
  assert.equal(run().grossProceeds?.minor, "20000");
  const policy = strategy();
  const selection = policy.investmentCoverage!.selections[0]!;
  const noFeeEvidence: HouseholdStrategy = {
    ...policy,
    investmentCoverage: {
      ...policy.investmentCoverage!,
      selections: [{ ...selection, fees: null }],
    },
  };
  const result = run({ policy: noFeeEvidence });
  assert.equal(result.status, "unavailable");
  assert.equal(result.entries[0]?.reason, "fees-unknown");
  assert.equal(result.netProceeds, null);
});

test("not-met rules are excluded while stale quotes, missing tax, duplicate lots and scope mismatch cannot estimate", () => {
  assert.equal(
    run({
      policy: strategy({ kind: "sell-rule", ruleId: "rule" }),
      investments: investment({ threshold: "3000" }),
    }).entries[0]?.status,
    "excluded",
  );
  assert.equal(
    run({
      policy: strategy({ kind: "sell-rule", ruleId: "rule" }),
      investments: investment({ at: "2028-02-01T02:00:00Z" }),
    }).status,
    "unavailable",
  );
  assert.equal(run({ assumptions: [] }).status, "unavailable");
  const policy = strategy();
  const selection = policy.investmentCoverage!.selections[0]!;
  const duplicate: HouseholdStrategy = {
    ...policy,
    investmentCoverage: { ...policy.investmentCoverage!, selections: [selection, selection] },
  };
  assert.equal(run({ policy: duplicate }).reason, "duplicate-lot-selection");
  assert.equal(run({ mortgages: { ...mortgage(), householdId: "other" } }).status, "unavailable");
});

test("uses lot-specific quotes when multiple lots share an asset and rejects future acquisitions", () => {
  const secondLot: InvestmentLotDto = { ...primaryLot, id: "lot-2" };
  assert.equal(
    run({ investments: investment({ additionalLots: [secondLot] }) }).status,
    "estimated",
  );
  const futureLot: InvestmentLotDto = { ...primaryLot, acquiredOn: "2028-02-02" };
  assert.equal(
    run({ investments: investment({ lot: futureLot }) }).entries[0]?.reason,
    "sale-before-acquisition",
  );
});

test("rejects future statements, goal currency mismatch and fees above proceeds without throwing", () => {
  assert.equal(run({ mortgages: mortgage("2028-02-02") }).reason, "mortgage-statement-in-future");
  const wrongCurrencyGoals: GoalPolicySnapshotDto = {
    ...goals,
    goals: [{ ...goals.goals[0]!, target: { currency: "CAD", minor: "20000" } }],
  };
  assert.equal(run({ goalSnapshot: wrongCurrencyGoals }).reason, "goal-currency-mismatch");
  const policy = strategy();
  const selection = policy.investmentCoverage!.selections[0]!;
  const highFee: HouseholdStrategy = {
    ...policy,
    investmentCoverage: {
      ...policy.investmentCoverage!,
      selections: [{ ...selection, fees: { currency: "USD", minor: "30000" } }],
    },
  };
  assert.equal(run({ policy: highFee }).status, "unavailable");
});
