import assert from "node:assert/strict";
import test from "node:test";
import {
  answerHouseholdFact,
  householdFactIntents,
  parseHouseholdFactIntent,
} from "./household-facts.ts";
import type { HouseholdCreditCardBook } from "../server/credit-card-service.ts";
import { projectCreditCardBudget } from "../domain/src/credit-card-budget-projection.ts";

const plan = { householdId: "household", role: "owner" as const, plan: null };

test("household fact parser keeps the shared bounded read catalog strict", () => {
  assert.deepEqual(householdFactIntents, [
    "summary",
    "commitments",
    "payday",
    "budget",
    "debt",
    "investment-coverage",
    "investment-signals",
    "month-end",
  ]);
  assert.equal(parseHouseholdFactIntent("budget"), "budget");
  assert.equal(parseHouseholdFactIntent("debt"), "debt");
  assert.equal(parseHouseholdFactIntent("investment-coverage"), "investment-coverage");
  assert.equal(parseHouseholdFactIntent("execute-transfer"), null);
  assert.equal(parseHouseholdFactIntent({ intent: "budget" }), null);
});

test("coverage fact dispatch checks household scope and excludes it from plan facts", () => {
  const coverage = {
    expiresAt: null,
    householdId: "other",
    role: "read-only" as const,
    snapshot: null,
    result: {
      status: "unconfigured" as const,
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
    choices: { mortgages: [], goals: [], lots: [], rules: [], taxes: [] },
  };
  assert.throws(
    () => answerHouseholdFact(plan, "investment-coverage", null, null, coverage),
    /scope/i,
  );

  const matchingScope = {
    ...coverage,
    householdId: "household",
    result: {
      ...coverage.result,
      provenance: { ...coverage.result.provenance, strategyRevision: 12 },
    },
    snapshot: {
      householdId: "household",
      revision: 11,
      currency: "USD",
      allocations: [],
    },
  };
  assert.throws(
    () => answerHouseholdFact(plan, "investment-coverage", null, null, matchingScope),
    /strategy revision/i,
  );
});

test("budget and debt dispatch use the shared strategy narrator", () => {
  const budget = answerHouseholdFact(plan, "budget", null);
  const debt = answerHouseholdFact(plan, "debt", null);
  assert.match(budget.text, /budget does not have saved allocations/i);
  assert.match(debt.text, /no credit-card payoff amounts/i);
  assert.deepEqual(budget.source, { kind: "household-strategy", strategyRevision: null });
  assert.deepEqual(debt.source, { kind: "household-strategy", strategyRevision: null });
});

test("summary explains saved strategy when setup has no completed plan", () => {
  const strategy = cardStrategy();
  const answer = answerHouseholdFact(plan, "summary", strategy);
  assert.match(answer.text, /Card payoff: USD 100\.00 on the last day of each month/i);
  assert.match(answer.text, /available spending is not available yet/i);
  assert.match(answer.text, /current funds, a pay schedule, and confirmed commitments/i);
  assert.deepEqual(answer.source, {
    kind: "household-strategy",
    strategyRevision: strategy.revision,
  });
});

test("summary falls back for absent or empty strategies and rejects foreign strategy scope", () => {
  assert.equal(answerHouseholdFact(plan, "summary").source.kind, "saved-plan");
  const empty = { householdId: "household", revision: 8, currency: "USD", allocations: [] };
  assert.equal(answerHouseholdFact(plan, "summary", empty).source.kind, "saved-plan");
  assert.throws(
    () =>
      answerHouseholdFact(plan, "summary", {
        ...empty,
        householdId: "another-household",
        allocations: cardStrategy().allocations,
      }),
    /scope/i,
  );
});

function cardBook(
  householdId = "household",
  paymentMinor = "10000",
  balanceMinor = "10000",
): HouseholdCreditCardBook {
  const statement = {
    householdId,
    revision: 4,
    statement: {
      accountId: "card-1",
      asOfOn: "2026-01-31",
      balance: { currency: "USD", minor: balanceMinor },
      annualAprPercent: "12",
      minimumPayment: { currency: "USD", minor: "500" },
      nextPaymentOn: "2026-02-28",
      source: "manual statement",
    },
    createdAt: "2026-02-01T00:00:00.000Z",
    createdBy: { issuer: "test", subject: "reader" },
  };
  const strategy = cardStrategy(householdId, paymentMinor);
  return {
    householdId,
    role: "read-only",
    strategyRevision: strategy.revision,
    debtRules: strategy.allocations,
    cards: [
      {
        account: { id: "card-1", name: "Card One", currency: "USD" },
        statement,
        payoff: projectCreditCardBudget({
          statement: statement.statement,
          strategy,
          incomeSchedules: [],
          maxPayments: 6,
        }),
      },
    ],
  };
}

function cardStrategy(householdId = "household", paymentMinor = "10000") {
  return {
    householdId,
    revision: 7,
    currency: "USD",
    allocations: [
      {
        id: "card-rule",
        label: "Card payoff",
        target: { kind: "debt" as const, id: "card-1" },
        funding: "available-cash" as const,
        amount: { kind: "fixed" as const, amount: { currency: "USD", minor: paymentMinor } },
        schedule: { kind: "monthly" as const, day: { policy: "last-day" as const } },
        startsOn: "2026-02-01",
        endsOn: null,
      },
    ],
  };
}

test("debt fact appends statement-backed projection, first shortfall, and revisions", () => {
  const book = cardBook("household", "0");
  const answer = answerHouseholdFact(plan, "debt", cardStrategy("household", "0"), book);
  assert.match(answer.text, /balance USD 100\.00 as of 2026-01-31/);
  assert.match(answer.text, /Monthly estimate/);
  assert.match(answer.text, /first modeled payment is USD 5\.00 below the statement minimum/i);
  assert.match(
    answer.text,
    /assumes the current APR and statement minimum stay unchanged, with monthly interest and no new charges or fees/i,
  );
  assert.deepEqual(answer.source, {
    kind: "household-credit-card-plan",
    strategyRevision: 7,
    statements: [{ accountId: "card-1", statementRevision: 4 }],
  });
});

test("zero recorded balance is narrated as paid off", () => {
  const book = cardBook("household", "10000", "0");
  const answer = answerHouseholdFact(plan, "debt", cardStrategy(), book);
  assert.match(answer.text, /recorded balance is zero, so no payoff is needed/i);
  assert.doesNotMatch(answer.text, /balance remains after 0 modeled payments/i);
});

test("finite known pay dates narrate only modeled interest through the last event", () => {
  const base = cardBook();
  const statement = base.cards[0]!.statement!;
  const originalRule = cardStrategy().allocations[0]!;
  const strategy = {
    ...cardStrategy(),
    allocations: [
      { ...originalRule, schedule: { kind: "per-paycheck" as const, incomeSourceId: "job" } },
    ],
  };
  const payoff = projectCreditCardBudget({
    statement: { ...statement.statement, asOfOn: "2026-01-31", nextPaymentOn: "2026-02-28" },
    strategy,
    incomeSchedules: [
      { incomeSourceId: "job", schedule: { kind: "irregular", expectedOn: ["2026-03-01"] } },
    ],
    maxPayments: 600,
  });
  const book: HouseholdCreditCardBook = {
    ...base,
    debtRules: strategy.allocations,
    cards: [{ ...base.cards[0]!, payoff }],
  };
  const answer = answerHouseholdFact(plan, "debt", strategy, book);
  assert.match(answer.text, /Monthly estimate stops after the last known committed payment/i);
  assert.match(answer.text, /No later payment schedule is recorded/i);
  assert.doesNotMatch(answer.text, /600 modeled payments/i);
});

test("missing statement and missing projection inputs stay explicit; foreign books are rejected", () => {
  const base = cardBook();
  const missingStatement: HouseholdCreditCardBook = {
    ...base,
    cards: [{ ...base.cards[0]!, statement: null, payoff: null }],
  };
  assert.match(
    answerHouseholdFact(plan, "debt", null, missingStatement).text,
    /no credit-card statement is recorded/i,
  );
  assert.throws(() => answerHouseholdFact(plan, "debt", null, cardBook("other")), /scope/i);
  const unavailable: HouseholdCreditCardBook = {
    ...base,
    cards: [
      {
        ...base.cards[0]!,
        payoff: { status: "unavailable", reasons: ["future-percentage-basis-unknown"] },
      },
    ],
  };
  assert.match(
    answerHouseholdFact(plan, "debt", null, unavailable).text,
    /Future income for a percentage commitment is unknown/i,
  );
});
