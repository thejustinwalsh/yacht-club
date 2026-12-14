import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PreparedInvestmentRuleReviewForbiddenError, openStorage } from "./index.ts";
import { migrations } from "./migrations.ts";

const actor = { issuer: "https://access.example.test", subject: "owner" };
const candidates = [
  {
    sourceKey: "growth-plan",
    basis: "Cost basis multiple",
    source: "Prepared household plan: sell rules",
    triggers: [
      { kind: "cost-basis-multiple", multipleBasisPoints: 15_000, saleBasisPoints: 2_500 },
    ],
    retainedBasisPoints: 7_500,
    salePercentageScope: null,
    unresolved: ["investment.tax-assumptions.missing"],
  },
] as const;

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-prepared-rule-review-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  storage.createHousehold({ id: "household-a", name: "A" });
  storage.bootstrapMembership({ householdId: "household-a", ...actor, role: "owner", actor });
  storage.bootstrapMembership({
    householdId: "household-a",
    issuer: actor.issuer,
    subject: "reader",
    role: "read-only",
    actor,
  });
  return { directory, storage };
}

test("prepared investment rule review persists with CAS, stable receipts, terminal clearing, and payload-free audit", () => {
  const { directory, storage } = fixture();
  try {
    assert.deepEqual(
      migrations.slice(-5).map(({ version, name }) => [version, name]),
      [
        [42, "prepared-reserve-reviews"],
        [43, "prepared-investment-rule-reviews"],
        [44, "advisory-investment-order-plans"],
        [45, "patch-planning-proposals-and-session-grants"],
        [46, "household-sharing-and-charge-categories"],
      ],
    );
    assert.deepEqual(storage.migrationVersions().slice(-5), [42, 43, 44, 45, 46]);
    const staged = storage.stageInvestmentRuleReview({
      householdId: "household-a",
      expectedStageId: null,
      candidates,
      requestId: "stage-1",
      actor,
    });
    assert.equal(staged.replayed, false);
    assert.deepEqual(storage.getPendingInvestmentRuleReview("household-a"), staged.pending);
    const next = storage.stageInvestmentRuleReview({
      householdId: "household-a",
      expectedStageId: staged.pending!.id,
      candidates: [{ ...candidates[0]!, basis: "Updated basis" }],
      requestId: "stage-2",
      actor,
    });
    assert.equal(next.replayed, false);
    assert.notEqual(next.pending?.id, staged.pending?.id);
    assert.equal(
      storage.stageInvestmentRuleReview({
        householdId: "household-a",
        expectedStageId: null,
        candidates,
        requestId: "stage-1",
        actor,
      }).replayed,
      true,
    );
    assert.equal(storage.getPendingInvestmentRuleReview("household-a")?.id, next.pending?.id);
    assert.throws(
      () =>
        storage.stageInvestmentRuleReview({
          householdId: "household-a",
          expectedStageId: staged.pending!.id,
          candidates: null,
          requestId: "stale",
          actor,
        }),
      /changed/,
    );
    const discarded = storage.stageInvestmentRuleReview({
      householdId: "household-a",
      expectedStageId: next.pending!.id,
      candidates: null,
      requestId: "discard-1",
      actor,
    });
    assert.equal(discarded.pending, null);
    assert.equal(storage.getPendingInvestmentRuleReview("household-a"), null);
    assert.throws(
      () =>
        storage.stageInvestmentRuleReview({
          householdId: "household-a",
          expectedStageId: null,
          candidates,
          requestId: "reader-write",
          actor: { ...actor, subject: "reader" },
        }),
      PreparedInvestmentRuleReviewForbiddenError,
    );
    const audit = storage.forHousehold("household-a").listAuditEvents();
    assert.equal(
      audit.filter((event) => event.action.startsWith("investment.rule-review.")).length,
      3,
    );
    assert.ok(audit.every((event) => !JSON.stringify(event).includes("growth-plan")));
    storage.close();
    const reopened = openStorage({ path: join(directory, "ledger.sqlite") });
    assert.equal(reopened.getPendingInvestmentRuleReview("household-a"), null);
    reopened.close();
  } finally {
    try {
      storage.close();
    } catch {
      /* already closed */
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

test("candidate payload limits and request fingerprints reject malformed or reused requests", () => {
  const { directory, storage } = fixture();
  try {
    assert.throws(
      () =>
        storage.stageInvestmentRuleReview({
          householdId: "household-a",
          expectedStageId: null,
          candidates: [{ ...candidates[0]!, salePercentageScope: "unknown" } as never],
          requestId: "bad",
          actor,
        }),
      TypeError,
    );
    storage.stageInvestmentRuleReview({
      householdId: "household-a",
      expectedStageId: null,
      candidates,
      requestId: "same",
      actor,
    });
    assert.throws(
      () =>
        storage.stageInvestmentRuleReview({
          householdId: "household-a",
          expectedStageId: null,
          candidates: null,
          requestId: "same",
          actor,
        }),
      /already used/,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a pending prepared investment rule review survives storage reopen", () => {
  const { directory, storage } = fixture();
  const path = join(directory, "ledger.sqlite");
  try {
    const staged = storage.stageInvestmentRuleReview({
      householdId: "household-a",
      expectedStageId: null,
      candidates,
      requestId: "restart-stage",
      actor,
    });
    storage.close();
    const reopened = openStorage({ path });
    try {
      assert.deepEqual(reopened.getPendingInvestmentRuleReview("household-a"), staged.pending);
    } finally {
      reopened.close();
    }
  } finally {
    try {
      storage.close();
    } catch {
      /* already closed */
    }
    rmSync(directory, { recursive: true, force: true });
  }
});
