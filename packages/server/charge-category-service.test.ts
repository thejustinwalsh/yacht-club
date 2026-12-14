import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  ChargeCategoryHumanCorrectionError,
  ChargeCategoryStore,
  CHARGE_CATEGORY_SCHEMA_SQL,
} from "../storage/charge-categories.ts";
import {
  createChargeCategoryService,
  type ChargeCategorySource,
} from "./charge-category-service.ts";

function fixture(initialRole: "owner" | "editor" | "read-only" = "editor") {
  const database = new DatabaseSync(":memory:");
  database.exec(CHARGE_CATEGORY_SCHEMA_SQL);
  let depth = 0;
  const transaction = <T>(work: () => T): T => {
    const savepoint = `category_tx_${depth}`;
    if (depth === 0) database.exec("BEGIN IMMEDIATE");
    else database.exec(`SAVEPOINT ${savepoint}`);
    depth++;
    try {
      const result = work();
      depth--;
      if (depth === 0) database.exec("COMMIT");
      else database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      depth--;
      if (depth === 0) database.exec("ROLLBACK");
      else database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      throw error;
    }
  };
  let role: "owner" | "editor" | "read-only" | null = initialRole;
  let automationEnabled = true;
  let source: ChargeCategorySource = {
    sourceId: "ledger-source-1",
    sourceRevision: 1,
    postingStatus: "posted",
    classification: "purchase",
    merchantDescription: "Cafe*Market #14",
  };
  const actor = { issuer: "https://login.example", subject: "member-1" };
  const store = new ChargeCategoryStore(database, {
    transaction,
    timestamp: () => "2026-10-14T12:00:00.000Z",
    audit: () => {},
  });
  const service = createChargeCategoryService({
    verifier: {
      authenticate: async (token: string) => {
        if (token !== "token") throw new Error("invalid token");
        return actor;
      },
    },
    accessStore: {
      transaction,
      getMembership: ({ householdId }) => (role ? { householdId, role } : null),
      getCurrentChargeSource: ({ sourceId }) => (sourceId === source.sourceId ? source : null),
      getAllowedCategoryIds: () => ["food", "home"],
    },
    assignmentStore: store,
    isAutomationEnabled: () => automationEnabled,
  });
  return {
    database,
    service,
    store,
    actor,
    setRole(value: typeof role) {
      role = value;
    },
    setAutomationEnabled(value: boolean) {
      automationEnabled = value;
    },
    setSource(value: typeof source) {
      source = value;
    },
    request: { accessToken: "token", householdId: "household-a" },
  };
}

test("human correction is revisioned and survives a later model response", async () => {
  const f = fixture();
  const saved = await f.service.saveHumanAssignment({
    ...f.request,
    sourceId: "ledger-source-1",
    sourceRevision: 1,
    expectedAssignmentRevision: null,
    categoryId: "food",
    requestId: "request-1",
  });
  assert.equal(saved.assignment.merchantKey, "cafe market 14");
  const replay = await f.service.saveHumanAssignment({
    ...f.request,
    sourceId: "ledger-source-1",
    sourceRevision: 1,
    expectedAssignmentRevision: null,
    categoryId: "food",
    requestId: "request-1",
  });
  assert.equal(replay.replayed, true);
  assert.equal(replay.assignment.assignmentRevision, saved.assignment.assignmentRevision);
  assert.throws(
    () =>
      f.service.applyAutomatedSuggestion({
        householdId: "household-a",
        sourceId: "ledger-source-1",
        sourceRevision: 1,
        expectedAssignmentRevision: 1,
        categoryId: "home",
        provenance: "model",
      }),
    ChargeCategoryHumanCorrectionError,
  );
  assert.equal(
    f.store.getCurrent({
      householdId: "household-a",
      sourceId: "ledger-source-1",
      sourceRevision: 1,
    })?.categoryId,
    "food",
  );
  f.database.close();
});

test("write rechecks current permissions and source eligibility", async () => {
  const f = fixture("read-only");
  await assert.rejects(
    f.service.saveHumanAssignment({
      ...f.request,
      sourceId: "ledger-source-1",
      sourceRevision: 1,
      expectedAssignmentRevision: null,
      categoryId: "food",
      requestId: "request-readonly",
    }),
  );
  f.setRole("editor");
  await assert.rejects(
    f.service.saveHumanAssignment({
      ...f.request,
      sourceId: "ledger-source-1",
      sourceRevision: 2,
      expectedAssignmentRevision: null,
      categoryId: "food",
      requestId: "request-stale",
    }),
  );
  f.setSource({
    sourceId: "ledger-source-1",
    sourceRevision: 1,
    postingStatus: "pending",
    classification: "purchase",
    merchantDescription: "Cafe*Market #14",
  });
  await assert.rejects(
    f.service.saveHumanAssignment({
      ...f.request,
      sourceId: "ledger-source-1",
      sourceRevision: 1,
      expectedAssignmentRevision: null,
      categoryId: "food",
      requestId: "request-pending",
    }),
  );
  f.database.close();
});

test("service enforces household category ids and only attributes purchases/refunds", async () => {
  const f = fixture();
  await assert.rejects(
    f.service.saveHumanAssignment({
      ...f.request,
      sourceId: "ledger-source-1",
      sourceRevision: 1,
      expectedAssignmentRevision: null,
      categoryId: "not-a-household-category",
      requestId: "request-category",
    }),
  );
  f.setSource({
    sourceId: "ledger-source-1",
    sourceRevision: 1,
    postingStatus: "posted",
    classification: "transfer",
    merchantDescription: "Cafe*Market #14",
  });
  await assert.rejects(
    f.service.saveHumanAssignment({
      ...f.request,
      sourceId: "ledger-source-1",
      sourceRevision: 1,
      expectedAssignmentRevision: null,
      categoryId: "food",
      requestId: "request-transfer",
    }),
  );
  f.database.close();
});

test("revoked household automation returns an abstention without recording a suggestion", () => {
  const f = fixture();
  f.setAutomationEnabled(false);
  assert.deepEqual(
    f.service.applyAutomatedSuggestion({
      householdId: "household-a",
      sourceId: "ledger-source-1",
      sourceRevision: 1,
      expectedAssignmentRevision: null,
      categoryId: "food",
      provenance: "model",
    }),
    { kind: "abstain", reason: "automation-disabled" },
  );
  assert.equal(
    f.store.getCurrent({
      householdId: "household-a",
      sourceId: "ledger-source-1",
      sourceRevision: 1,
    }),
    null,
  );
  f.database.close();
});
