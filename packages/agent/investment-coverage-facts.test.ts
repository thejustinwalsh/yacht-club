import assert from "node:assert/strict";
import test from "node:test";
import {
  answerInvestmentCoverageFact,
  type InvestmentCoverageFactsAnswer,
} from "./investment-coverage-facts.ts";
import type { SavedInvestmentCoverageBook } from "../server/saved-investment-coverage-service.ts";

const now = new Date("2026-10-01T12:00:00.000Z");

function book(
  status: "unconfigured" | "unavailable" | "estimated" = "estimated",
  overrides: Partial<SavedInvestmentCoverageBook["result"]> = {},
): SavedInvestmentCoverageBook {
  const result: SavedInvestmentCoverageBook["result"] = {
    status,
    reason: status === "unavailable" ? "selected-evidence-incomplete" : null,
    mortgagePrincipal: { currency: "USD", minor: "25000000" },
    grossProceeds: status === "estimated" ? { currency: "USD", minor: "18000000" } : null,
    fees: status === "estimated" ? { currency: "USD", minor: "10000" } : null,
    totalTax: status === "estimated" ? { currency: "USD", minor: "1900000" } : null,
    netProceeds: status === "estimated" ? { currency: "USD", minor: "16100000" } : null,
    coverage:
      status === "estimated"
        ? {
            currency: "USD",
            goalTarget: { currency: "USD", minor: "25000000" },
            alreadyAllocatedToGoal: { currency: "USD", minor: "0" },
            protectedReserveShortfall: { currency: "USD", minor: "200000" },
            proposedNetProceeds: { currency: "USD", minor: "16100000" },
            goalShortfall: { currency: "USD", minor: "25000000" },
            allocatedToReserve: { currency: "USD", minor: "200000" },
            allocatedToGoal: { currency: "USD", minor: "15900000" },
            remainder: { currency: "USD", minor: "0" },
            remainingGoalShortfall: { currency: "USD", minor: "9100000" },
            remainingReserveShortfall: { currency: "USD", minor: "0" },
            goalCovered: false,
          }
        : null,
    entries:
      status === "estimated"
        ? [
            {
              lotId: "private-lot-id",
              status: "estimated",
              quantity: null,
              economics: null,
              tax: null,
              provenance: {
                quoteId: "private-quote-id",
                quoteObservedAt: "2026-10-01T11:30:00.000Z",
                metadataRevision: 4,
                taxAssumptionsId: "private-tax-id",
                taxAssumptionsRevision: 6,
                ruleId: "private-rule-id",
                ruleRevision: 3,
              },
            },
          ]
        : [],
    provenance: {
      strategyRevision: 12,
      mortgageStatementRevision: 8,
      goalRevision: 5,
      evaluatedAt: "2026-10-01T11:45:00.000Z",
      saleOn: "2026-10-01",
    },
    ...overrides,
  };
  return {
    expiresAt: status === "estimated" ? "2026-10-01T12:30:00.000Z" : null,
    householdId: "household-1",
    role: "read-only",
    snapshot: null,
    result,
    choices: { mortgages: [], goals: [], lots: [], rules: [], taxes: [] },
  };
}

test("estimated coverage narrates mortgage, reserve, remaining amount, freshness, and revisions only", () => {
  const answer = answerInvestmentCoverageFact(book(), now);
  assert.match(
    answer.text,
    /saved estimate shows selected investments could cover USD 159,000\.00/i,
  );
  assert.match(answer.text, /setting aside USD 2,000\.00 for the protected reserve/i);
  assert.match(answer.text, /leaving USD 91,000\.00 of mortgage goal shortfall/i);
  assert.match(answer.text, /current mortgage principal is USD 250,000\.00/i);
  assert.match(answer.text, /eligible net proceeds are USD 161,000\.00/i);
  assert.match(answer.text, /price observed Oct 1, 2026, 11:30 AM UTC/i);
  assert.deepEqual(answer.source, {
    kind: "saved-investment-coverage",
    strategyRevision: 12,
    mortgageStatementRevision: 8,
    goalRevision: 5,
    evaluatedAt: "2026-10-01T11:45:00.000Z",
    saleOn: "2026-10-01",
    quoteObservations: [
      {
        observedAt: "2026-10-01T11:30:00.000Z",
        metadataRevision: 4,
        taxAssumptionsRevision: 6,
        ruleRevision: 3,
      },
    ],
  });
  assert.doesNotMatch(
    answer.text,
    /private-lot-id|private-quote-id|private-tax-id|private-rule-id/,
  );
});

test("unconfigured and unavailable coverage do not turn unknown values into zero", () => {
  const unconfigured = answerInvestmentCoverageFact(book("unconfigured"), now);
  assert.match(unconfigured.text, /not configured/i);
  const unavailable = answerInvestmentCoverageFact(
    book("unavailable", {
      entries: [
        {
          lotId: "lot",
          status: "unavailable",
          reason: "quote-stale",
          quantity: null,
          economics: null,
          tax: null,
          provenance: null,
        },
      ],
    }),
    now,
  );
  assert.match(unavailable.text, /stale quote evidence/i);
  assert.doesNotMatch(unavailable.text, /USD 0\.00/);
});

test("expired saved coverage no longer presents positive proceeds as current", () => {
  const expired = {
    ...book(),
    expiresAt: "2026-10-01T11:59:59.000Z",
  } satisfies SavedInvestmentCoverageBook;
  const answer: InvestmentCoverageFactsAnswer = answerInvestmentCoverageFact(expired, now);
  assert.match(answer.text, /has expired/i);
  assert.doesNotMatch(answer.text, /USD 161,000\.00/);
});

test("null saved coverage stays explicitly unavailable", () => {
  const answer = answerInvestmentCoverageFact(null, now);
  assert.match(answer.text, /unavailable/i);
  assert.equal(answer.source.strategyRevision, null);
});
