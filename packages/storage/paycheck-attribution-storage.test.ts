import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import type { SetupDraftDto } from "../domain/src/setup.ts";
import {
  openStorage,
  PaycheckAttributionRequestConflictError,
  PaycheckAttributionRevisionConflictError,
} from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const known = <T>(value: T) => ({ status: "known" as const, value });

function draft(): SetupDraftDto {
  return {
    baseCurrency: known("USD"),
    householdTimeZone: known("America/Detroit"),
    asOfOn: known("2028-02-28"),
    availableFunds: known({ currency: "USD", minor: "10000" }),
    incomeSources: known([
      {
        id: "salary",
        label: "Salary",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
        pay: { mode: "net", takeHome: known({ currency: "USD", minor: "210000" }) },
      },
    ]),
    obligations: known([
      {
        id: "rent",
        label: "Rent",
        amount: known({ currency: "USD", minor: "65000" }),
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 3 } },
        nextDueOn: "2028-03-03",
        essential: true,
      },
    ]),
    emptyObligationsAcknowledged: false,
  };
}

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-paycheck-attribution-"));
  const path = join(directory, "household.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "household-a", name: "Synthetic A" });
  storage.createHousehold({ id: "household-b", name: "Synthetic B" });
  for (const householdId of ["household-a", "household-b"]) {
    storage.forHousehold(householdId).createAccount({
      id: `checking-${householdId.slice(-1)}`,
      name: "Checking",
      kind: "checking",
      currency: "USD",
    });
  }
  const saved = storage.saveSetupDraft({
    householdId: "household-a",
    expectedRevision: 0,
    draft: draft(),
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
    requestId: "attribution-sources",
    pairs: [],
    transactions: [
      {
        sourceId: "paycheck-1",
        accountId: "checking-a",
        postedAt: "2028-03-01T14:00:00Z",
        amount: { currency: "USD", minor: "210000" },
        status: "posted",
        classification: "paycheck",
      },
      {
        sourceId: "purchase-1",
        accountId: "checking-a",
        postedAt: "2028-03-04T14:00:00Z",
        amount: { currency: "USD", minor: "-30000" },
        status: "posted",
        classification: "purchase",
      },
      {
        sourceId: "refund-1",
        accountId: "checking-a",
        postedAt: "2028-03-05T14:00:00Z",
        amount: { currency: "USD", minor: "1000" },
        status: "posted",
        classification: "refund",
      },
    ],
  });
  const configured = storage.configurePaycheckReview({
    householdId: "household-a",
    sourceId: "paycheck-1",
    sourceIncomeId: "salary",
    savingsAllocation: known({ currency: "USD", minor: "20000" }),
    expectedPlanRevision: plan.setupRevision,
    expectedInboxRevision: 1,
    expectedReviewRevision: null,
    requestId: "configure-attribution",
    actor,
  });
  const completed = storage.completePaycheckReview({
    householdId: "household-a",
    reviewId: configured.review.id,
    expectedPlanRevision: plan.setupRevision,
    expectedReviewRevision: configured.review.revision,
    proposalId: "proposal-attribution",
    proposalVersion: 1,
    requestId: "complete-attribution",
    actor,
  });
  return {
    storage,
    directory,
    reviewId: completed.review.review.id,
    planRevision: plan.setupRevision,
  };
}

const split = {
  obligationId: "rent",
  dueOn: "2028-03-03",
  amount: { currency: "USD", minor: "-30000" },
};

test("paycheck attribution saves exact splits, replays, reopens, and derives remaining activity", () => {
  const f = fixture();
  try {
    const first = f.storage.savePaycheckAttribution({
      householdId: "household-a",
      reviewId: f.reviewId,
      sourceId: "purchase-1",
      expectedRevision: 0,
      requestId: "attribute-1",
      splits: [split],
      actor,
    });
    assert.equal(first.revision, 1);
    assert.deepEqual(first.splits, [split]);
    const activity = f.storage.getPaycheckActivity("household-a", f.reviewId);
    assert.equal(activity.spending.minor, "30000");
    assert.equal(activity.refunds.minor, "1000");
    assert.equal(activity.availableSpending.minor, "126000");
    assert.equal(activity.reservations[0]?.paid.minor, "30000");
    assert.equal(activity.reservations[0]?.remaining.minor, "35000");
    assert.deepEqual(
      f.storage.savePaycheckAttribution({
        householdId: "household-a",
        reviewId: f.reviewId,
        sourceId: "purchase-1",
        expectedRevision: 0,
        requestId: "attribute-1",
        splits: [split],
        actor,
      }),
      first,
    );
    f.storage.close();
    const reopened = openStorage({ path: join(f.directory, "household.sqlite") });
    assert.deepEqual(reopened.listPaycheckAttributions("household-a", f.reviewId)[0]?.splits, [
      split,
    ]);
    reopened.close();
  } finally {
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("paycheck attribution rejects receipt conflicts, stale revisions, wrong households, and invalid sources", () => {
  const f = fixture();
  try {
    f.storage.savePaycheckAttribution({
      householdId: "household-a",
      reviewId: f.reviewId,
      sourceId: "purchase-1",
      expectedRevision: 0,
      requestId: "attribute-2",
      splits: [split],
      actor,
    });
    assert.throws(
      () =>
        f.storage.savePaycheckAttribution({
          householdId: "household-a",
          reviewId: f.reviewId,
          sourceId: "purchase-1",
          expectedRevision: 0,
          requestId: "attribute-2",
          splits: [],
          actor,
        }),
      PaycheckAttributionRequestConflictError,
    );
    assert.throws(
      () =>
        f.storage.savePaycheckAttribution({
          householdId: "household-a",
          reviewId: f.reviewId,
          sourceId: "purchase-1",
          expectedRevision: 0,
          requestId: "attribute-3",
          splits: [],
          actor,
        }),
      PaycheckAttributionRevisionConflictError,
    );
    assert.throws(
      () =>
        f.storage.savePaycheckAttribution({
          householdId: "household-b",
          reviewId: f.reviewId,
          sourceId: "purchase-1",
          expectedRevision: 0,
          requestId: "attribute-4",
          splits: [],
          actor,
        }),
      /completed paycheck review/,
    );
    assert.throws(
      () =>
        f.storage.savePaycheckAttribution({
          householdId: "household-a",
          reviewId: f.reviewId,
          sourceId: "paycheck-1",
          expectedRevision: 0,
          requestId: "attribute-5",
          splits: [],
          actor,
        }),
      /posted purchase or refund/,
    );
    const cleared = f.storage.savePaycheckAttribution({
      householdId: "household-a",
      reviewId: f.reviewId,
      sourceId: "purchase-1",
      expectedRevision: 1,
      requestId: "attribute-6",
      splits: [],
      actor,
    });
    assert.equal(cleared.revision, 2);
    assert.equal(
      f.storage.getPaycheckActivity("household-a", f.reviewId).reservations[0]?.paid.minor,
      "0",
    );
  } finally {
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("paycheck attribution rolls back the row and receipt when its audit event fails", () => {
  const f = fixture();
  const raw = new DatabaseSync(join(f.directory, "household.sqlite"));
  try {
    raw.exec(`CREATE TRIGGER reject_paycheck_attribution_audit
      BEFORE INSERT ON audit_events
      WHEN NEW.action = 'paycheck-attribution.saved'
      BEGIN SELECT RAISE(ABORT, 'synthetic attribution audit failure'); END;`);
    assert.throws(
      () =>
        f.storage.savePaycheckAttribution({
          householdId: "household-a",
          reviewId: f.reviewId,
          sourceId: "purchase-1",
          expectedRevision: 0,
          requestId: "attribute-audit-failure",
          splits: [split],
          actor,
        }),
      /synthetic attribution audit failure/,
    );
    assert.equal(f.storage.listPaycheckAttributions("household-a", f.reviewId).length, 0);
    assert.equal(
      raw
        .prepare(
          "SELECT COUNT(*) AS count FROM paycheck_attribution_requests WHERE household_id = ?",
        )
        .get("household-a")?.count,
      0,
    );
  } finally {
    raw.close();
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("corrected payments require explicit assignment review and preserve receipt history", () => {
  const f = fixture();
  try {
    const assignment = {
      householdId: "household-a",
      reviewId: f.reviewId,
      sourceId: "purchase-1",
      expectedRevision: 0,
      requestId: "before-correction",
      splits: [split],
      actor,
    };
    const original = f.storage.savePaycheckAttribution(assignment);
    f.storage.importLedger({
      householdId: "household-a",
      actor,
      requestId: "correct-payment",
      pairs: [],
      transactions: [
        {
          sourceId: "corrected-purchase",
          supersedesSourceId: "purchase-1",
          accountId: "checking-a",
          postedAt: "2028-03-04T14:00:00Z",
          amount: { currency: "USD", minor: "-25000" },
          status: "posted",
          classification: "purchase",
        },
      ],
    });
    assert.throws(
      () => f.storage.getPaycheckActivity("household-a", f.reviewId),
      /Review bill assignments/,
    );
    assert.equal(
      f.storage.getCurrentPaycheckAllocation("household-a", f.planRevision, "2028-03-05")
        ?.activityUnavailable,
      "corrected-attribution",
    );
    assert.throws(
      () =>
        f.storage.savePaycheckAttribution({
          ...assignment,
          expectedRevision: 1,
          requestId: "stale-assignment",
        }),
      /corrected|superseded/i,
    );
    const cleared = f.storage.savePaycheckAttribution({
      ...assignment,
      expectedRevision: 1,
      requestId: "clear-old",
      splits: [],
    });
    assert.deepEqual(cleared.splits, []);
    assert.deepEqual(
      f.storage.savePaycheckAttribution(assignment),
      original,
      "historical receipt stays immutable",
    );
    const next = f.storage.getPaycheckActivity("household-a", f.reviewId);
    assert.equal(next.spending.minor, "25000");
    assert.equal(next.reservations[0]?.paid.minor, "0");
    f.storage.savePaycheckAttribution({
      ...assignment,
      sourceId: "corrected-purchase",
      requestId: "assign-corrected",
      splits: [{ ...split, amount: { currency: "USD", minor: "-25000" } }],
    });
    assert.equal(
      f.storage.getPaycheckActivity("household-a", f.reviewId).reservations[0]?.paid.minor,
      "25000",
    );
  } finally {
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});
