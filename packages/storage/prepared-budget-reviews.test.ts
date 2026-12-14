import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { SetupDraftDto } from "../domain/src/setup.ts";
import { openStorage, PreparedBudgetReviewConflictError } from "./index.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const draft: SetupDraftDto = {
  baseCurrency: { status: "known", value: "USD" },
  householdTimeZone: { status: "known", value: "America/Detroit" },
  asOfOn: { status: "known", value: "2028-03-01" },
  availableFunds: { status: "known", value: { currency: "USD", minor: "400000" } },
  incomeSources: {
    status: "known",
    value: [
      {
        id: "income",
        label: "Paycheck",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-02" },
        pay: {
          mode: "net",
          takeHome: { status: "known", value: { currency: "USD", minor: "500000" } },
        },
      },
    ],
  },
  obligations: { status: "known", value: [] },
  emptyObligationsAcknowledged: true,
};
const budget = { currency: "USD", allocations: [], categories: [], candidates: [] } as const;

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-prepared-budget-"));
  const path = join(directory, "ledger.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "household-a", name: "A" });
  return { directory, path, storage };
}

test("prepared budget stages survive reopen, compare-and-swap replacements, and permanent discard replay receipts", () => {
  const f = fixture();
  try {
    const first = f.storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: 0,
      draft,
      actor,
      requestId: "setup-stage-1",
      preparedBudgetUpdate: { expectedStageId: null, budget },
    });
    const firstId = first.preparedBudgetReview?.id;
    assert.ok(firstId);
    assert.deepEqual(first.preparedBudgetReview?.budget, budget);
    const receiptDescriptor = f.storage.getSetupSaveReceipt(
      "household-a",
      "setup-stage-1",
    )?.preparedBudgetUpdateJson;
    assert.ok(receiptDescriptor?.includes('"budgetHash":"'));
    assert.equal(receiptDescriptor?.includes('"allocations":[]'), false);
    assert.equal(
      f.storage.saveSetupDraft({
        householdId: "household-a",
        expectedRevision: 0,
        draft,
        actor,
        requestId: "setup-stage-1",
        preparedBudgetUpdate: { expectedStageId: null, budget },
      }).preparedBudgetReview?.id,
      firstId,
    );
    assert.throws(
      () =>
        f.storage.saveSetupDraft({
          householdId: "household-a",
          expectedRevision: 0,
          draft,
          actor,
          requestId: "setup-stage-1",
          preparedBudgetUpdate: { expectedStageId: null, budget: { ...budget, currency: "CAD" } },
        }),
      /different payload/,
    );
    f.storage.close();

    const reopened = openStorage({ path: f.path });
    try {
      assert.equal(reopened.getPreparedBudgetReview("household-a")?.id, firstId);
      const second = reopened.saveSetupDraft({
        householdId: "household-a",
        expectedRevision: 1,
        draft,
        actor,
        requestId: "setup-stage-2",
        preparedBudgetUpdate: { expectedStageId: firstId!, budget },
      });
      const secondId = second.preparedBudgetReview?.id;
      assert.ok(secondId && secondId !== firstId);
      assert.equal(reopened.getPreparedBudgetReviewById("household-a", firstId!), null);
      assert.throws(
        () =>
          reopened.saveSetupDraft({
            householdId: "household-a",
            expectedRevision: 2,
            draft,
            actor,
            requestId: "setup-stage-3",
            preparedBudgetUpdate: { expectedStageId: firstId!, budget },
          }),
        PreparedBudgetReviewConflictError,
      );
      assert.equal(
        reopened.discardPreparedBudgetReview({
          householdId: "household-a",
          expectedStageId: secondId!,
          requestId: "discard-1",
          actor,
        }),
        true,
      );
      assert.equal(
        reopened.discardPreparedBudgetReview({
          householdId: "household-a",
          expectedStageId: secondId!,
          requestId: "discard-1",
          actor,
        }),
        false,
      );
      assert.throws(
        () =>
          reopened.discardPreparedBudgetReview({
            householdId: "household-a",
            expectedStageId: firstId!,
            requestId: "discard-1",
            actor,
          }),
        PreparedBudgetReviewConflictError,
      );
      assert.equal(reopened.getPreparedBudgetReview("household-a"), null);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("strategy application consumes only a stage for the completed setup and rolls back atomically", () => {
  const f = fixture();
  try {
    f.storage.forHousehold("household-a").createAccount({
      id: "checking",
      name: "Checking",
      kind: "checking",
      currency: "USD",
      actor,
    });
    const saved = f.storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: 0,
      draft,
      actor,
    });
    const staged = f.storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: saved.revision,
      draft,
      actor,
      requestId: "setup-stage",
      preparedBudgetUpdate: { expectedStageId: null, budget },
    });
    const stageId = staged.preparedBudgetReview!.id;
    f.storage.completeSetup({
      householdId: "household-a",
      expectedRevision: staged.revision,
      actor,
    });
    const newerDraft = f.storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: staged.revision,
      draft,
      actor,
    });
    const store = f.storage.householdStrategy();
    const policy = {
      householdId: "household-a",
      actor: { ...actor, role: "owner" as const },
      expectedRevision: 0,
      requestId: "strategy-1",
      currency: "USD",
      allocations: [],
    };
    assert.throws(
      () =>
        f.storage.transaction(() => {
          const result = store.saveSnapshot(policy);
          store.consumePreparedBudgetReview({
            householdId: "household-a",
            preparedBudgetId: "wrong-stage",
            strategyRevision: result.snapshot.revision,
            requestId: "strategy-1",
            actor: { ...actor, role: "owner" },
          });
        }),
      PreparedBudgetReviewConflictError,
    );
    assert.equal(store.latestSnapshot("household-a"), null);
    const refreshed = f.storage.saveSetupDraft({
      householdId: "household-a",
      expectedRevision: newerDraft.revision,
      draft,
      actor,
      requestId: "setup-restage",
      preparedBudgetUpdate: { expectedStageId: stageId, budget },
    });
    const freshStageId = refreshed.preparedBudgetReview!.id;
    f.storage.completeSetup({
      householdId: "household-a",
      expectedRevision: refreshed.revision,
      actor,
    });
    const result = f.storage.transaction(() => {
      const savedPolicy = store.saveSnapshot(policy);
      store.consumePreparedBudgetReview({
        householdId: "household-a",
        preparedBudgetId: freshStageId,
        strategyRevision: savedPolicy.snapshot.revision,
        requestId: "strategy-1",
        actor: { ...actor, role: "owner" },
      });
      return savedPolicy;
    });
    assert.equal(result.replayed, false);
    assert.equal(f.storage.getPreparedBudgetReview("household-a"), null);
    assert.throws(
      () => store.saveSnapshot({ ...policy, preparedBudgetId: "another-stage" }),
      /different actor, revision, or household strategy data/,
    );
  } finally {
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});
