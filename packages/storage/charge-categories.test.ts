import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  ChargeCategoryHumanCorrectionError,
  ChargeCategoryRevisionConflictError,
  ChargeCategoryStore,
  CHARGE_CATEGORY_SCHEMA_SQL,
} from "./charge-categories.ts";

function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec(CHARGE_CATEGORY_SCHEMA_SQL);
  const audit: unknown[][] = [];
  let tick = 0;
  let rejectAudit = false;
  const store = new ChargeCategoryStore(database, {
    transaction<T>(work: () => T): T {
      database.exec("BEGIN IMMEDIATE");
      try {
        const result = work();
        database.exec("COMMIT");
        return result;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    timestamp: () => new Date(Date.UTC(2026, 9, 14, 12, 0, tick++)).toISOString(),
    audit: (...input) => {
      if (rejectAudit) throw new Error("synthetic audit persistence failure");
      audit.push(input);
    },
  });
  return {
    database,
    store,
    audit,
    setAuditFailure(value: boolean) {
      rejectAudit = value;
    },
  };
}

const actor = { issuer: "https://login.example", subject: "member-1" };

test("assignments append household-scoped source revisions and retain provenance", () => {
  const f = fixture();
  const first = f.store.saveAssignment({
    householdId: "household-a",
    sourceId: "source-1",
    sourceRevision: 1,
    sourceKind: "purchase",
    expectedAssignmentRevision: null,
    categoryId: "food",
    provenance: "human",
    merchantKey: "corner store",
    actor,
  });
  assert.equal(first.assignmentRevision, 1);
  const modelAttempt = () =>
    f.store.saveAssignment({
      householdId: "household-a",
      sourceId: "source-1",
      sourceRevision: 1,
      sourceKind: "purchase",
      expectedAssignmentRevision: 1,
      categoryId: "home",
      provenance: "model",
      actor,
    });
  assert.throws(modelAttempt, ChargeCategoryHumanCorrectionError);
  f.store.saveAssignment({
    householdId: "household-a",
    sourceId: "source-1",
    sourceRevision: 1,
    sourceKind: "purchase",
    expectedAssignmentRevision: 1,
    categoryId: "home",
    provenance: "human",
    merchantKey: "corner store",
    actor,
  });
  const laterSourceRevision = f.store.saveAssignment({
    householdId: "household-a",
    sourceId: "source-1",
    sourceRevision: 2,
    sourceKind: "purchase",
    expectedAssignmentRevision: null,
    categoryId: null,
    provenance: "model",
    classifierVersion: "classifier-v1",
    actor,
  });
  assert.equal(laterSourceRevision.assignmentRevision, 1);
  f.store.saveAssignment({
    householdId: "household-a",
    sourceId: "refund-1",
    sourceRevision: 1,
    sourceKind: "refund",
    expectedAssignmentRevision: null,
    categoryId: "food",
    provenance: "human",
    merchantKey: "corner store",
    actor,
  });
  assert.deepEqual(
    f.store
      .listCurrent("household-a")
      .map((item) => [item.sourceId, item.sourceRevision, item.sourceKind, item.categoryId])
      .sort(
        (left, right) =>
          String(left[0]).localeCompare(String(right[0])) || Number(left[1]) - Number(right[1]),
      ),
    [
      ["refund-1", 1, "refund", "food"],
      ["source-1", 1, "purchase", "home"],
      ["source-1", 2, "purchase", null],
    ],
  );
  assert.deepEqual(f.store.listHumanConfirmedMerchants("household-a"), [
    { merchantKey: "corner store", categoryId: "home" },
  ]);
  assert.equal(f.audit.length, 4);
  f.database.close();
});

test("stale expected revisions conflict and merchant rules retain corrections", () => {
  const f = fixture();
  f.store.saveMerchantRule({
    householdId: "household-a",
    merchantKey: "cafe",
    expectedRevision: null,
    categoryId: "food",
    actor,
  });
  assert.throws(
    () =>
      f.store.saveMerchantRule({
        householdId: "household-a",
        merchantKey: "cafe",
        expectedRevision: null,
        categoryId: "home",
        actor,
      }),
    ChargeCategoryRevisionConflictError,
  );
  f.store.saveMerchantRule({
    householdId: "household-a",
    merchantKey: "cafe",
    expectedRevision: 1,
    categoryId: null,
    actor,
  });
  assert.deepEqual(f.store.listMerchantRules("household-a"), []);
  f.database.close();
});

test("human assignment, learned merchant rule, and permanent receipt replay atomically", () => {
  const f = fixture();
  const input = {
    householdId: "household-a",
    sourceId: "purchase-1",
    sourceRevision: 1,
    sourceKind: "purchase" as const,
    expectedAssignmentRevision: null,
    categoryId: "food",
    merchantKey: "corner store",
    requestId: "edit-1",
    learnMerchantRule: true,
    actor,
  };
  f.setAuditFailure(true);
  assert.throws(() => f.store.saveHumanAssignmentRequest(input), /synthetic audit/);
  assert.equal(
    f.store.getCurrent({ householdId: "household-a", sourceId: "purchase-1", sourceRevision: 1 }),
    null,
  );
  assert.equal(f.store.listMerchantRules("household-a").length, 0);
  f.setAuditFailure(false);
  const first = f.store.saveHumanAssignmentRequest(input);
  assert.equal(first.replayed, false);
  assert.equal(first.assignment.assignmentRevision, 1);
  assert.equal(first.merchantRule?.revision, 1);
  assert.equal(f.audit.length, 1);

  const replay = f.store.saveHumanAssignmentRequest(input);
  assert.equal(replay.replayed, true);
  assert.equal(replay.assignment.assignmentRevision, 1);
  assert.equal(replay.merchantRule?.revision, 1);
  assert.equal(f.audit.length, 1);
  assert.throws(
    () => f.store.saveHumanAssignmentRequest({ ...input, categoryId: "home" }),
    /different payload/,
  );
  assert.equal(
    f.store.getCurrent({ householdId: "household-a", sourceId: "purchase-1", sourceRevision: 1 })
      ?.categoryId,
    "food",
  );
  f.database.close();
});
