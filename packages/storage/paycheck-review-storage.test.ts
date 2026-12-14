import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import {
  openStorage,
  PaycheckReviewPlanRevisionConflictError,
  PaycheckReviewRequestConflictError,
  PaycheckStrategyProposalConflictError,
} from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const otherActor = { issuer: "https://access.example.test", subject: "editor" };
const known = <T>(value: T) => ({ status: "known" as const, value });

const planDraft = (): SetupDraftDto => ({
  baseCurrency: known("USD"),
  householdTimeZone: known("America/Detroit"),
  asOfOn: known("2028-02-28"),
  availableFunds: known({ currency: "USD", minor: "10000" }),
  incomeSources: known([
    {
      id: "salary",
      label: "Salary",
      schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
      pay: { mode: "net", takeHome: known({ currency: "USD", minor: "250000" }) },
    },
  ]),
  obligations: known([]),
  emptyObligationsAcknowledged: true,
});

test("current household allocation combines overlapping reviewed deposits without replacing review identities", () => {
  const { storage, directory, planRevision } = fixture();
  try {
    storage.importLedger({
      householdId: "household-a",
      actor,
      requestId: "second-deposit",
      pairs: [],
      transactions: [
        {
          sourceId: "provider:paycheck:2",
          accountId: "checking-a",
          postedAt: "2028-03-01T03:00:00Z",
          amount: { currency: "USD", minor: "100000" },
          status: "posted",
          classification: "paycheck",
        },
        {
          sourceId: "provider:purchase:1",
          accountId: "checking-a",
          postedAt: "2028-03-01T03:30:00Z",
          amount: { currency: "USD", minor: "-5000" },
          status: "posted",
          classification: "purchase",
        },
      ],
    });
    const reviewIds: string[] = [];
    for (const suffix of ["1", "2"]) {
      const configured = storage.configurePaycheckReview({
        householdId: "household-a",
        sourceId: `provider:paycheck:${suffix}`,
        sourceIncomeId: "salary",
        savingsAllocation: known({ currency: "USD", minor: "10000" }),
        expectedPlanRevision: planRevision,
        expectedInboxRevision: 1,
        expectedReviewRevision: null,
        actor,
      });
      const completed = storage.completePaycheckReview({
        householdId: "household-a",
        reviewId: configured.review.id,
        expectedPlanRevision: planRevision,
        expectedReviewRevision: configured.review.revision,
        proposalId: `aggregate-proposal-${suffix}`,
        proposalVersion: 1,
        requestId: `aggregate-complete-${suffix}`,
        actor,
      });
      reviewIds.push(completed.review.review.id);
    }
    const current = storage.getCurrentPaycheckAllocation("household-a", planRevision, "2028-02-29");
    assert.equal(current?.aggregate?.status, "combined-period");
    assert.equal(current?.aggregate?.actualIncome?.minor, "350000");
    assert.equal(current?.aggregate?.savings?.minor, "20000");
    assert.equal(current?.aggregate?.availableSpending?.minor, "325000");
    assert.deepEqual(current?.aggregate?.sourceIds, ["provider:purchase:1"]);
    assert.deepEqual(new Set(current?.aggregate?.reviewIds), new Set(reviewIds));
    assert.ok(reviewIds.includes(current!.review.id));
    assert.equal(storage.listPaycheckReviews("household-a").length, 2);
    assert.equal(current?.activityUnavailable, null);
    assert.equal(
      storage.getCurrentPaycheckAllocation("other-household", planRevision, "2028-02-29"),
      null,
    );
    const reopened = openStorage({ path: join(directory, "ledger.sqlite") });
    try {
      assert.deepEqual(
        reopened.getCurrentPaycheckAllocation("household-a", planRevision, "2028-02-29")?.aggregate,
        current?.aggregate,
      );
    } finally {
      reopened.close();
    }
    storage.householdStrategy().saveSnapshot({
      householdId: "household-a",
      currency: "USD",
      allocations: [],
      expectedRevision: 0,
      requestId: "combined-budget",
      actor: { ...actor, role: "owner" },
    });
    const second = storage.getPaycheckReview("household-a", reviewIds[1]!)!;
    storage.rebasePaycheckReviewStrategy({
      householdId: "household-a",
      reviewId: second.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: second.review.revision,
      expectedStrategyRevision: 1,
      proposalId: "combined-rebase",
      proposalVersion: 1,
      requestId: "combined-rebase",
      actor,
    });
    const pending = storage.getCurrentPaycheckAllocation("household-a", planRevision, "2028-02-29");
    assert.equal(
      pending?.review.id,
      reviewIds[0],
      "the next review action must target the unapplied paycheck",
    );
    assert.equal(pending?.aggregate?.availableSpending?.minor, "325000");
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("combined budget context uses only its confirmed income bases and deduplicated reservations", () => {
  const baseDraft = planDraft();
  const draft: SetupDraftDto = {
    ...baseDraft,
    incomeSources: known([
      ...(baseDraft.incomeSources.status === "not-entered" ? [] : baseDraft.incomeSources.value),
      {
        id: "partner-pay",
        label: "Partner pay",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
        pay: { mode: "net", takeHome: known({ currency: "USD", minor: "120000" }) },
      },
    ]),
    obligations: known([
      {
        id: "rent",
        label: "Rent",
        amount: known({ currency: "USD", minor: "80000" }),
        schedule: { kind: "monthly", day: { policy: "last-day" } },
        nextDueOn: "2028-02-29",
        essential: true,
      },
    ]),
    emptyObligationsAcknowledged: false,
  };
  const { storage, directory, planRevision } = fixture(draft);
  try {
    storage.importLedger({
      householdId: "household-a",
      actor,
      requestId: "combined-budget-partner-paycheck",
      pairs: [],
      transactions: [
        {
          sourceId: "provider:paycheck:salary-second",
          accountId: "checking-a",
          postedAt: "2028-03-01T03:45:00Z",
          amount: { currency: "USD", minor: "100000" },
          status: "posted",
          classification: "paycheck",
        },
        {
          sourceId: "provider:paycheck:partner",
          accountId: "checking-a",
          postedAt: "2028-03-01T04:00:00Z",
          amount: { currency: "USD", minor: "100000" },
          status: "posted",
          classification: "paycheck",
        },
      ],
    });
    const reviewIds: string[] = [];
    for (const [sourceId, sourceIncomeId, gross] of [
      ["provider:paycheck:1", "salary", { currency: "USD", minor: "300000" }],
      ["provider:paycheck:salary-second", "salary", { currency: "USD", minor: "120000" }],
      ["provider:paycheck:partner", "partner-pay", undefined],
    ] as const) {
      const configured = storage.configurePaycheckReview({
        householdId: "household-a",
        sourceId,
        sourceIncomeId,
        ...(gross === undefined ? {} : { confirmedGrossPay: gross }),
        savingsAllocation: known({ currency: "USD", minor: "10000" }),
        expectedPlanRevision: planRevision,
        expectedInboxRevision: 1,
        expectedReviewRevision: null,
        actor,
      });
      const completed = storage.completePaycheckReview({
        householdId: "household-a",
        reviewId: configured.review.id,
        expectedPlanRevision: planRevision,
        expectedReviewRevision: configured.review.revision,
        proposalId: `combined-budget-${sourceId.replaceAll(":", "-")}`,
        proposalVersion: 1,
        actor,
      });
      reviewIds.push(completed.review.review.id);
    }

    const current = storage.getCurrentPaycheckAllocation("household-a", planRevision, "2028-02-29");
    assert.equal(current?.aggregate?.status, "combined-period");
    assert.deepEqual(new Set(current?.aggregate?.reviewIds), new Set(reviewIds));
    assert.deepEqual(current?.budgetConfirmedBases, [
      {
        incomeSourceId: "partner-pay",
        on: "2028-02-29",
        basis: "confirmed-net-pay",
        amount: { currency: "USD", minor: "100000" },
      },
      {
        incomeSourceId: "salary",
        on: "2028-02-29",
        basis: "confirmed-net-pay",
        amount: { currency: "USD", minor: "350000" },
      },
      {
        incomeSourceId: "salary",
        on: "2028-02-29",
        basis: "gross-pay",
        amount: { currency: "USD", minor: "420000" },
      },
    ]);
    assert.deepEqual(current?.budgetReservations, [
      {
        obligationId: "rent",
        dueOn: "2028-02-29",
        amount: { currency: "USD", minor: "80000" },
        essential: true,
      },
    ]);
    assert.equal(current?.aggregate?.reservationOccurrences.length, 1);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

function fixture(draft: SetupDraftDto = planDraft()) {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-paycheck-review-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  storage.createHousehold({ id: "household-a", name: "A" });
  storage
    .forHousehold("household-a")
    .createAccount({ id: "checking-a", name: "Checking", kind: "checking", currency: "USD" });
  const saved = storage.saveSetupDraft({
    householdId: "household-a",
    expectedRevision: 0,
    draft,
    actor,
  });
  const plan = storage.completeSetup({
    householdId: "household-a",
    expectedRevision: saved.revision,
    actor,
  });
  storage.importLedger({
    householdId: "household-a",
    actor,
    requestId: "paycheck-import",
    pairs: [],
    transactions: [
      {
        sourceId: "provider:paycheck:1",
        accountId: "checking-a",
        postedAt: "2028-03-01T02:00:00Z",
        amount: { currency: "USD", minor: "250000" },
        status: "posted",
        classification: "paycheck",
      },
    ],
  });
  return { storage, directory, planRevision: plan.setupRevision };
}

test("mortgage evidence query returns completed effective bases and excludes corrected sources", () => {
  const { storage, directory, planRevision } = fixture();
  try {
    const configured = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "10000" }),
      confirmedGrossPay: { currency: "USD", minor: "300000" },
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      actor,
    });
    storage.completePaycheckReview({
      householdId: "household-a",
      reviewId: configured.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: configured.review.revision,
      proposalId: "mortgage-evidence-proposal",
      proposalVersion: 1,
      actor,
    });
    storage.importLedger({
      householdId: "household-a",
      actor,
      requestId: "mortgage-second-paycheck",
      pairs: [],
      transactions: [
        {
          sourceId: "provider:paycheck:second",
          accountId: "checking-a",
          postedAt: "2028-03-01T04:00:00Z",
          amount: { currency: "USD", minor: "250000" },
          status: "posted",
          classification: "paycheck",
        },
      ],
    });
    const secondConfigured = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:second",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "10000" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      actor,
    });
    storage.completePaycheckReview({
      householdId: "household-a",
      reviewId: secondConfigured.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: secondConfigured.review.revision,
      proposalId: "mortgage-second-evidence-proposal",
      proposalVersion: 1,
      actor,
    });
    assert.deepEqual(storage.listEffectiveCompletedPaycheckBases("household-a"), [
      {
        incomeSourceId: "salary",
        on: "2028-02-29",
        basis: "confirmed-net-pay",
        amount: { currency: "USD", minor: "500000" },
      },
    ]);
    insertPostedPaycheckCorrection(
      storage.path,
      "provider:paycheck:1",
      "provider:paycheck:corrected",
      "260000",
    );
    assert.deepEqual(storage.listEffectiveCompletedPaycheckBases("household-a"), [
      {
        incomeSourceId: "salary",
        on: "2028-02-29",
        basis: "confirmed-net-pay",
        amount: { currency: "USD", minor: "250000" },
      },
    ]);
    assert.deepEqual(storage.listEffectiveCompletedPaycheckBases("other-household"), []);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

function insertPostedPaycheckCorrection(
  path: string,
  predecessorId: string,
  successorId: string,
  amountMinor: string,
) {
  const database = new DatabaseSync(path);
  try {
    database
      .prepare(
        `INSERT INTO ledger_source_observations
          (household_id, source_id, account_id, posted_at, amount_minor, currency, posting_status,
           classification, supersedes_source_id, observed_at, observed_by_issuer, observed_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, 'posted', 'paycheck', ?, ?, ?, ?)`,
      )
      .run(
        "household-a",
        successorId,
        "checking-a",
        "2028-03-01T02:00:00Z",
        amountMinor,
        "USD",
        predecessorId,
        "2028-03-02T02:00:00Z",
        actor.issuer,
        actor.subject,
      );
    database
      .prepare(
        `INSERT INTO paycheck_review_inbox
          (household_id, source_id, status, revision, review_id, created_at)
         VALUES (?, ?, 'pending', 1, NULL, ?)`,
      )
      .run("household-a", successorId, "2028-03-02T02:00:00Z");
  } finally {
    database.close();
  }
}

test("configuration uses an explicit mapping, household-local posted date, and revisable optimistic versions", () => {
  const { storage, directory, planRevision } = fixture();
  try {
    const first = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "0" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      requestId: "configure-1",
      actor,
    });
    assert.equal(first.review.deposit.confirmedOn, "2028-02-29");
    assert.equal(first.review.deposit.sourceIncomeId, "salary");
    assert.equal(first.review.allocation.savings?.minor, "0");
    assert.equal(first.inboxRevision, 2);
    assert.equal(storage.listPendingPaycheckReviewInbox("household-a").length, 0);
    assert.equal(
      storage.listUnfinishedPaycheckReviews("household-a")[0]?.review.id,
      first.review.id,
    );

    const replay = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "0" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      requestId: "configure-1",
      actor,
    });
    assert.equal(replay.replayed, true);
    assert.equal(replay.inboxRevision, 2);
    assert.throws(
      () =>
        storage.configurePaycheckReview({
          householdId: "household-a",
          sourceId: "provider:paycheck:1",
          sourceIncomeId: "salary",
          savingsAllocation: known({ currency: "USD", minor: "1" }),
          expectedPlanRevision: planRevision,
          expectedInboxRevision: 1,
          expectedReviewRevision: null,
          requestId: "configure-1",
          actor: otherActor,
        }),
      PaycheckReviewRequestConflictError,
    );

    const blocked = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: { status: "not-entered" },
      expectedPlanRevision: planRevision,
      expectedInboxRevision: first.inboxRevision,
      expectedReviewRevision: first.review.revision,
      requestId: "configure-blocked",
      actor,
    });
    assert.equal(blocked.review.status, "blocked");
    const revised = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "10000" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: blocked.inboxRevision,
      expectedReviewRevision: blocked.review.revision,
      requestId: "configure-revised",
      actor,
    });
    assert.equal(revised.review.status, "ready");
    assert.equal(revised.review.revision, blocked.review.revision + 1);
    assert.equal(revised.inboxRevision, blocked.inboxRevision + 1);
    assert.equal(
      storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "paycheck-review.configured").length,
      3,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("completion persists a proposal only, is idempotent, and rejects a replaced active plan", () => {
  const { storage, directory, planRevision } = fixture();
  try {
    const configured = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "10000" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      actor,
    });
    const completed = storage.completePaycheckReview({
      householdId: "household-a",
      reviewId: configured.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: configured.review.revision,
      proposalId: "proposal-1",
      proposalVersion: 1,
      requestId: "complete-1",
      actor,
    });
    assert.equal(completed.review.review.status, "completed");
    assert.equal(completed.proposal.proposal.status, "proposed");
    assert.equal(completed.proposal.proposal.allocations.length, 3);
    assert.equal(storage.listPaycheckReviewProposals("household-a")[0]?.proposal.id, "proposal-1");
    const current = storage.getCurrentPaycheckAllocation(
      "household-a",
      planRevision,
      completed.review.review.period!.startsOn,
    );
    assert.equal(current?.proposal.id, "proposal-1");
    assert.equal(current?.review.actualIncome.minor, "250000");
    assert.equal(current?.proposal.period.startsOn, completed.review.review.period?.startsOn);
    assert.equal(current?.savedAt, completed.proposal.proposedAt);
    assert.equal(storage.listLedgerSources("household-a").length, 1);
    assert.equal(storage.forHousehold("household-a").listTransactions().length, 0);
    assert.equal(
      storage.completePaycheckReview({
        householdId: "household-a",
        reviewId: configured.review.id,
        expectedPlanRevision: planRevision,
        expectedReviewRevision: configured.review.revision,
        proposalId: "proposal-1",
        proposalVersion: 1,
        requestId: "complete-1",
        actor,
      }).replayed,
      true,
    );
    assert.equal(storage.listUnfinishedPaycheckReviews("household-a").length, 0);

    const saved = storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: planRevision,
      draft: planDraft(),
      actor,
    });
    storage.completeSetup({ householdId: "household-a", expectedRevision: saved.revision, actor });
    assert.equal(
      storage.getCurrentPaycheckAllocation("household-a", planRevision + 1, "2028-02-29"),
      null,
    );
    assert.throws(
      () =>
        storage.completePaycheckReview({
          householdId: "household-a",
          reviewId: configured.review.id,
          expectedPlanRevision: planRevision,
          expectedReviewRevision: configured.review.revision,
          proposalId: "proposal-2",
          proposalVersion: 1,
          actor,
        }),
      PaycheckReviewPlanRevisionConflictError,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("confirmed gross pay persists and rebases percentage allocations without reducing confirmed net cash", () => {
  const { storage: initialStorage, directory, planRevision } = fixture();
  let storage = initialStorage;
  try {
    storage.householdStrategy().saveSnapshot({
      householdId: "household-a",
      currency: "USD",
      allocations: [
        {
          id: "cash-percent",
          label: "Cash reserve",
          target: { kind: "reserve", id: "cash-reserve" },
          funding: "available-cash",
          amount: {
            kind: "percentage",
            basis: "confirmed-net-pay",
            incomeSourceId: "salary",
            basisPoints: 400,
          },
          schedule: { kind: "fortnightly", anchorOn: "2028-02-29" },
          startsOn: "2028-01-01",
          endsOn: null,
        },
        {
          id: "payroll-percent",
          label: "Payroll reserve",
          target: { kind: "reserve", id: "payroll-reserve" },
          funding: "payroll-withheld",
          amount: {
            kind: "percentage",
            basis: "gross-pay",
            incomeSourceId: "salary",
            basisPoints: 500,
          },
          schedule: { kind: "fortnightly", anchorOn: "2028-02-29" },
          startsOn: "2028-01-01",
          endsOn: null,
        },
      ],
      expectedRevision: 0,
      requestId: "gross-strategy-1",
      actor: { ...actor, role: "owner" },
    });
    const configureInput = {
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "10000" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      requestId: "configure-without-gross",
      actor,
    };
    const configured = storage.configurePaycheckReview(configureInput);
    const completed = storage.completePaycheckReview({
      householdId: "household-a",
      reviewId: configured.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: configured.review.revision,
      proposalId: "gross-pay-completed",
      proposalVersion: 1,
      actor,
    });

    const missing = storage.getCurrentPaycheckAllocation(
      "household-a",
      planRevision,
      completed.review.review.period!.startsOn,
    );
    assert.equal(missing?.strategyProjection?.status, "unavailable");
    assert.equal(missing?.strategyProjection?.preview.payrollWithheld, null);
    assert.equal(missing?.strategyProjection?.preview.strategyAllocations[1]?.amount, null);
    assert.throws(
      () =>
        storage.rebasePaycheckReviewStrategy({
          householdId: "household-a",
          reviewId: completed.review.review.id,
          expectedPlanRevision: planRevision,
          expectedReviewRevision: completed.review.review.revision,
          expectedStrategyRevision: 1,
          proposalId: "gross-pay-missing-rebase",
          proposalVersion: 1,
          actor,
        }),
      /unresolved allocation amounts/i,
    );

    const evidenceInput = {
      ...configureInput,
      confirmedGrossPay: { currency: "USD", minor: "300000" },
      expectedInboxRevision: configured.inboxRevision,
      expectedReviewRevision: completed.review.review.revision,
      requestId: "configure-gross-pay",
    };
    assert.throws(() =>
      storage.configurePaycheckReview({
        ...evidenceInput,
        confirmedGrossPay: { currency: "EUR", minor: "300000" },
        requestId: undefined,
      }),
    );
    assert.throws(() =>
      storage.configurePaycheckReview({
        ...evidenceInput,
        confirmedGrossPay: { currency: "USD", minor: "-1" },
        requestId: undefined,
      }),
    );
    assert.throws(
      () =>
        storage.configurePaycheckReview({
          ...evidenceInput,
          savingsAllocation: known({ currency: "USD", minor: "10001" }),
          requestId: undefined,
        }),
      /missing gross-pay evidence update with unchanged settings/i,
    );
    const confirmed = storage.configurePaycheckReview(evidenceInput);
    assert.equal(confirmed.review.status, "completed");
    assert.equal(confirmed.review.revision, completed.review.review.revision + 1);
    assert.deepEqual(confirmed.review.confirmedGrossPay, { currency: "USD", minor: "300000" });
    assert.deepEqual(confirmed.review.allocation, completed.review.review.allocation);
    assert.equal(
      storage.listPaycheckReviewProposals("household-a")[0]?.proposal.id,
      "gross-pay-completed",
    );
    assert.equal(confirmed.replayed, false);
    assert.equal(storage.configurePaycheckReview(evidenceInput).replayed, true);
    assert.equal(
      storage
        .forHousehold("household-a")
        .listAuditEvents()
        .some((event) => event.action === "paycheck-review.gross-pay-confirmed"),
      true,
    );
    storage.close();
    storage = openStorage({ path: join(directory, "ledger.sqlite") });

    const persisted = storage.listPaycheckReviews("household-a")[0]!;
    assert.equal(persisted.review.status, "completed");
    assert.deepEqual(persisted.review.confirmedGrossPay, { currency: "USD", minor: "300000" });

    const projection = storage.getCurrentPaycheckAllocation(
      "household-a",
      planRevision,
      persisted.review.period!.startsOn,
    );
    assert.equal(projection?.strategyProjection?.preview.committedCash?.minor, "10000");
    assert.equal(projection?.strategyProjection?.preview.payrollWithheld?.minor, "15000");
    assert.deepEqual(
      projection?.strategyProjection?.preview.strategyAllocations.map(
        (entry) => entry.amount?.minor,
      ),
      ["10000", "15000"],
    );

    const rebased = storage.rebasePaycheckReviewStrategy({
      householdId: "household-a",
      reviewId: persisted.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: persisted.review.revision,
      expectedStrategyRevision: 1,
      proposalId: "gross-pay-rebased",
      proposalVersion: 1,
      requestId: "rebase-gross-pay",
      savingsTreatment: { kind: "separate" },
      actor,
    });
    assert.deepEqual(
      rebased.proposal.proposal.strategyAllocations?.map((entry) => entry.amount.minor),
      ["10000", "15000"],
    );
    assert.equal(
      rebased.proposal.proposal.allocations.find((entry) => entry.id === "flexible-remainder")
        ?.amount.minor,
      "230000",
      "the gross-based payroll withholding is not deducted from confirmed net cash",
    );
    assert.deepEqual(
      storage
        .listPaycheckReviewProposals("household-a")
        .find((item) => item.proposal.id === "gross-pay-rebased")
        ?.proposal.strategyAllocations?.map((entry) => entry.amount.minor),
      ["10000", "15000"],
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a superseded configured paycheck keeps history but loses unfinished and mutation actions", () => {
  const { storage, directory, planRevision } = fixture();
  try {
    const configured = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "10000" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      actor,
    });
    insertPostedPaycheckCorrection(
      join(directory, "ledger.sqlite"),
      "provider:paycheck:1",
      "provider:paycheck:corrected",
      "260000",
    );

    assert.equal(storage.listPaycheckReviews("household-a").length, 1);
    assert.equal(
      storage.getPaycheckReview("household-a", configured.review.id)?.sourceId,
      "provider:paycheck:1",
    );
    assert.equal(storage.listUnfinishedPaycheckReviews("household-a").length, 0);
    assert.throws(
      () =>
        storage.configurePaycheckReview({
          householdId: "household-a",
          sourceId: "provider:paycheck:1",
          sourceIncomeId: "salary",
          savingsAllocation: known({ currency: "USD", minor: "10000" }),
          expectedPlanRevision: planRevision,
          expectedInboxRevision: configured.inboxRevision,
          expectedReviewRevision: configured.review.revision,
          actor,
        }),
      /superseded paycheck source/,
    );
    assert.throws(
      () =>
        storage.completePaycheckReview({
          householdId: "household-a",
          reviewId: configured.review.id,
          expectedPlanRevision: planRevision,
          expectedReviewRevision: configured.review.revision,
          proposalId: "stale-configured-proposal",
          proposalVersion: 1,
          actor,
        }),
      /superseded paycheck review/,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a superseded pending paycheck can no longer start a review", () => {
  const { storage, directory, planRevision } = fixture();
  try {
    insertPostedPaycheckCorrection(
      join(directory, "ledger.sqlite"),
      "provider:paycheck:1",
      "provider:paycheck:corrected",
      "260000",
    );
    assert.deepEqual(
      storage.listPendingPaycheckReviewInbox("household-a").map((item) => item.sourceId),
      ["provider:paycheck:corrected"],
    );
    assert.throws(
      () =>
        storage.configurePaycheckReview({
          householdId: "household-a",
          sourceId: "provider:paycheck:1",
          sourceIncomeId: "salary",
          savingsAllocation: known({ currency: "USD", minor: "10000" }),
          expectedPlanRevision: planRevision,
          expectedInboxRevision: 1,
          expectedReviewRevision: null,
          actor,
        }),
      /superseded paycheck source/,
    );
    assert.equal(storage.listPaycheckReviews("household-a").length, 0);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a superseded completed paycheck proposal is excluded from Plan and cannot be mutated", () => {
  const { storage, directory, planRevision } = fixture();
  try {
    const configured = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "10000" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      actor,
    });
    const completed = storage.completePaycheckReview({
      householdId: "household-a",
      reviewId: configured.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: configured.review.revision,
      proposalId: "historical-proposal",
      proposalVersion: 1,
      requestId: "historical-completion",
      actor,
    });
    insertPostedPaycheckCorrection(
      join(directory, "ledger.sqlite"),
      "provider:paycheck:1",
      "provider:paycheck:corrected",
      "260000",
    );

    assert.equal(
      storage.getCurrentPaycheckAllocation("household-a", planRevision, "2028-02-29"),
      null,
    );
    assert.equal(storage.listPaycheckReviews("household-a").length, 1);
    assert.equal(
      storage.listPaycheckReviewProposals("household-a")[0]?.proposal.id,
      "historical-proposal",
    );
    assert.equal(storage.listUnfinishedPaycheckReviews("household-a").length, 0);
    assert.equal(
      storage.completePaycheckReview({
        householdId: "household-a",
        reviewId: configured.review.id,
        expectedPlanRevision: planRevision,
        expectedReviewRevision: configured.review.revision,
        proposalId: "historical-proposal",
        proposalVersion: 1,
        requestId: "historical-completion",
        actor,
      }).replayed,
      true,
      "an existing idempotency receipt remains readable after correction",
    );
    assert.throws(
      () =>
        storage.configurePaycheckReview({
          householdId: "household-a",
          sourceId: "provider:paycheck:1",
          sourceIncomeId: "salary",
          savingsAllocation: known({ currency: "USD", minor: "10000" }),
          expectedPlanRevision: planRevision,
          expectedInboxRevision: configured.inboxRevision,
          expectedReviewRevision: completed.review.review.revision,
          actor,
        }),
      /superseded paycheck source/,
    );
    assert.throws(
      () =>
        storage.completePaycheckReview({
          householdId: "household-a",
          reviewId: configured.review.id,
          expectedPlanRevision: planRevision,
          expectedReviewRevision: completed.review.review.revision,
          proposalId: "new-stale-proposal",
          proposalVersion: 2,
          actor,
        }),
      /superseded paycheck review/,
    );
    assert.throws(
      () =>
        storage.rebasePaycheckReviewStrategy({
          householdId: "household-a",
          reviewId: configured.review.id,
          expectedPlanRevision: planRevision,
          expectedReviewRevision: completed.review.review.revision,
          expectedStrategyRevision: 1,
          proposalId: "stale-rebase",
          proposalVersion: 1,
          actor,
        }),
      /superseded paycheck review/,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("current allocation projects the latest strategy without rewriting the completed proposal", () => {
  const { storage, directory, planRevision } = fixture();
  try {
    const configured = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "10000" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      requestId: "strategy-configure-1",
      actor,
    });
    const completed = storage.completePaycheckReview({
      householdId: "household-a",
      reviewId: configured.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: configured.review.revision,
      proposalId: "strategy-proposal-1",
      proposalVersion: 1,
      requestId: "strategy-complete-1",
      actor,
    });
    storage.householdStrategy().saveSnapshot({
      householdId: "household-a",
      currency: "USD",
      categories: [{ id: "home-buffer", label: "Home buffer" }],
      allocations: [
        {
          id: "buffer-per-paycheck",
          label: "Home buffer",
          target: { kind: "budget-category", id: "home-buffer" },
          funding: "available-cash",
          amount: { kind: "fixed", amount: { currency: "USD", minor: "5000" } },
          schedule: { kind: "weekly", anchorOn: "2028-02-29" },
          startsOn: "2028-01-01",
          endsOn: null,
        },
      ],
      expectedRevision: 0,
      requestId: "strategy-1",
      actor: { ...actor, role: "owner" },
    });
    const current = storage.getCurrentPaycheckAllocation(
      "household-a",
      planRevision,
      completed.review.review.period!.startsOn,
    );
    assert.equal(current?.proposal.id, "strategy-proposal-1");
    assert.equal(
      current?.proposal.allocations.find((item) => item.id === "savings")?.amount.minor,
      "10000",
    );
    assert.equal(current?.strategyProjection?.status, "review-needed");
    assert.equal(current?.strategyProjection?.preview.committedCash?.minor, "5000");
    assert.equal(current?.strategyProjection?.preview.payrollWithheld?.minor, "0");
    assert.equal(
      storage.listPaycheckReviewProposals("household-a")[0]?.proposal.id,
      "strategy-proposal-1",
    );
    const rebased = storage.rebasePaycheckReviewStrategy({
      householdId: "household-a",
      reviewId: completed.review.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: completed.review.review.revision,
      expectedStrategyRevision: 1,
      proposalId: "strategy-proposal-2",
      proposalVersion: 1,
      requestId: "strategy-rebase-1",
      actor,
    });
    assert.equal(rebased.proposal.proposal.strategyRevision, 1);
    assert.equal(rebased.proposal.proposal.spentSinceDeposit?.minor, "0");
    assert.equal(
      rebased.proposal.proposal.allocations.find((item) => item.id === "savings")?.amount.minor,
      "10000",
    );
    assert.equal(
      rebased.proposal.proposal.allocations.find((item) => item.id === "flexible-remainder")?.amount
        .minor,
      "235000",
    );
    assert.equal(
      rebased.proposal.proposal.strategyAllocations?.[0]?.target.kind,
      "budget-category",
    );
    assert.equal(storage.listPaycheckReviewProposals("household-a").length, 2);
    const currentAfterRebase = storage.getCurrentPaycheckAllocation(
      "household-a",
      planRevision,
      completed.review.review.period!.startsOn,
    );
    assert.equal(currentAfterRebase?.proposal.id, "strategy-proposal-2");
    assert.equal(currentAfterRebase?.activityUnavailable, null);
    assert.equal(currentAfterRebase?.activity?.availableSpending.minor, "240000");
    assert.equal(currentAfterRebase?.strategyProjection?.status, "current");
    assert.equal(
      storage.rebasePaycheckReviewStrategy({
        householdId: "household-a",
        reviewId: completed.review.review.id,
        expectedPlanRevision: planRevision,
        expectedReviewRevision: completed.review.review.revision,
        expectedStrategyRevision: 1,
        proposalId: "strategy-proposal-2",
        proposalVersion: 1,
        requestId: "strategy-rebase-1",
        actor,
      }).replayed,
      true,
    );
    assert.throws(
      () =>
        storage.rebasePaycheckReviewStrategy({
          householdId: "household-a",
          reviewId: completed.review.review.id,
          expectedPlanRevision: planRevision,
          expectedReviewRevision: completed.review.review.revision,
          expectedStrategyRevision: 1,
          proposalId: "strategy-proposal-3",
          proposalVersion: 2,
          requestId: "strategy-rebase-2",
          actor,
        }),
      PaycheckStrategyProposalConflictError,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("strategy rebase requires and durably binds the chosen savings intent", () => {
  const { storage, directory, planRevision } = fixture();
  try {
    const configured = storage.configurePaycheckReview({
      householdId: "household-a",
      sourceId: "provider:paycheck:1",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "15000" }),
      expectedPlanRevision: planRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      actor,
    });
    const completed = storage.completePaycheckReview({
      householdId: "household-a",
      reviewId: configured.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: configured.review.revision,
      proposalId: "treatment-completed-proposal",
      proposalVersion: 1,
      requestId: "treatment-completion",
      actor,
    });
    storage.householdStrategy().saveSnapshot({
      householdId: "household-a",
      currency: "USD",
      allocations: [
        {
          id: "emergency-reserve-rule",
          label: "Emergency reserve",
          target: { kind: "reserve", id: "emergency-reserve" },
          funding: "available-cash",
          amount: { kind: "fixed", amount: { currency: "USD", minor: "10000" } },
          schedule: { kind: "weekly", anchorOn: "2028-02-29" },
          startsOn: "2028-01-01",
          endsOn: null,
        },
      ],
      expectedRevision: 0,
      requestId: "treatment-budget",
      actor: { ...actor, role: "owner" },
    });
    const base = {
      householdId: "household-a",
      reviewId: completed.review.review.id,
      expectedPlanRevision: planRevision,
      expectedReviewRevision: completed.review.review.revision,
      expectedStrategyRevision: 1,
      proposalId: "treatment-rebase-proposal",
      proposalVersion: 1,
      requestId: "treatment-rebase",
      actor,
    };
    assert.throws(
      () => storage.rebasePaycheckReviewStrategy(base),
      /choose whether this review's savings/i,
    );
    assert.throws(
      () =>
        storage.rebasePaycheckReviewStrategy({
          ...base,
          savingsTreatment: { kind: "included-in-reserve", targetId: "missing-reserve" },
        }),
      /active available-cash reserve/i,
    );
    const linked = storage.rebasePaycheckReviewStrategy({
      ...base,
      savingsTreatment: { kind: "included-in-reserve", targetId: "emergency-reserve" },
    });
    assert.equal(linked.replayed, false);
    assert.deepEqual(linked.proposal.proposal.savingsTreatment, {
      kind: "included-in-reserve",
      targetId: "emergency-reserve",
      originalAmount: { currency: "USD", minor: "15000" },
      budgetAmount: { currency: "USD", minor: "10000" },
    });
    assert.equal(
      linked.proposal.proposal.allocations.find((item) => item.id === "savings")?.amount.minor,
      "0",
    );
    const replay = storage.rebasePaycheckReviewStrategy({
      ...base,
      savingsTreatment: { kind: "included-in-reserve", targetId: "emergency-reserve" },
    });
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.proposal, linked.proposal);
    assert.throws(
      () =>
        storage.rebasePaycheckReviewStrategy({ ...base, savingsTreatment: { kind: "separate" } }),
      PaycheckReviewRequestConflictError,
      "the same receipt key cannot be replayed with a different savings treatment",
    );
    assert.deepEqual(
      storage.listPaycheckReviewProposals("household-a")[0]?.proposal.savingsTreatment,
      linked.proposal.proposal.savingsTreatment,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
