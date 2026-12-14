import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { syntheticComparisonForHousehold } from "../domain/test/advisory-order-fixture.ts";
import { runMigrations } from "../storage/migrations.ts";
import { AdvisoryOrderPlanStore } from "../storage/advisory-order-plans.ts";
import { createAdvisoryOrderService } from "./advisory-order-service.ts";
import { AdvisoryOrderConflictError } from "../storage/advisory-order-plans.ts";
import type { AdvisoryOrderPlanOrderInput } from "./advisory-order-service.ts";

const at = "2026-10-05T12:11:00.000Z";
const actor = { issuer: "issuer", subject: "actor" };
const comparison = syntheticComparisonForHousehold("hh-a");
const order: AdvisoryOrderPlanOrderInput = {
  quantity: { atoms: "2", scale: 0 },
  limitPrice: { currency: "USD", minorAtoms: "10000", scale: 2 },
  lotInstruction: "specific-lots",
};

function fixture(role: "owner" | "read-only" = "owner") {
  const database = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  database.exec("PRAGMA foreign_keys=ON");
  runMigrations(database);
  database
    .prepare("INSERT INTO households(id,name,created_at) VALUES (?,?,?)")
    .run("hh-a", "Synthetic A", at);
  database
    .prepare("INSERT INTO households(id,name,created_at) VALUES (?,?,?)")
    .run("hh-b", "Synthetic B", at);
  const plans = new AdvisoryOrderPlanStore(database, {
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
    audit() {},
  });
  const service = createAdvisoryOrderService({
    verifier: { authenticate: async () => actor },
    store: {
      getMembership({ householdId }) {
        return householdId === "hh-a" ? { householdId, role } : null;
      },
      plans,
      listComparisons(householdId) {
        return householdId === comparison.householdId ? [comparison] : [];
      },
      getQuote(householdId, quoteId) {
        return householdId === "hh-a" && quoteId === "quote-1"
          ? { id: quoteId, createdAt: "2026-10-05T12:10:00.000Z" }
          : null;
      },
    },
    clock: () => at,
  });
  return { database, plans, service };
}

test("save builds a server-owned draft from saved comparison and trusted quote receipt; retries are stable", async () => {
  const f = fixture();
  try {
    const input = {
      accessToken: "token",
      householdId: "hh-a",
      comparisonId: comparison.id,
      requestId: "save-a",
      order,
    };
    const first = await f.service.save(input);
    assert.equal(first.plan.snapshot.status, "draft");
    assert.equal(first.plan.snapshot.coverage, null);
    assert.equal(first.plan.snapshot.position.availableQuantity, null);
    assert.equal(first.plan.snapshot.marketEvidence.receivedAt, "2026-10-05T12:10:00.000Z");
    assert.ok(first.plan.snapshot.blockers.includes("coverage-unknown"));
    assert.equal((await f.service.save(input)).replayed, true);
    assert.equal(f.plans.list("hh-a").length, 1);
    await assert.rejects(
      () => f.service.save({ ...input, order: { ...order, quantity: { atoms: "3", scale: 0 } } }),
      AdvisoryOrderConflictError,
    );
  } finally {
    f.database.close();
  }
});

test("read-only or cross-household callers cannot save an advisory worksheet", async () => {
  const reader = fixture("read-only");
  const other = fixture();
  try {
    await assert.rejects(
      () =>
        reader.service.save({
          accessToken: "token",
          householdId: "hh-a",
          comparisonId: comparison.id,
          requestId: "read-save",
          order,
        }),
      /Read-only/,
    );
    await assert.rejects(
      () =>
        other.service.save({
          accessToken: "token",
          householdId: "hh-b",
          comparisonId: comparison.id,
          requestId: "cross-save",
          order,
        }),
      /cannot access/,
    );
    assert.equal(other.plans.list("hh-b").length, 0);
  } finally {
    reader.database.close();
    other.database.close();
  }
});

test("invalid exact quantities and mismatches fail before persistence", async () => {
  const f = fixture();
  try {
    const base = { accessToken: "token", householdId: "hh-a", comparisonId: comparison.id, order };
    await assert.rejects(
      () =>
        f.service.save({
          ...base,
          requestId: "zero",
          order: { ...order, quantity: { atoms: "0", scale: 0 } },
        }),
      /positive exact/,
    );
    await assert.rejects(
      () =>
        f.service.save({
          ...base,
          requestId: "mismatch",
          order: { ...order, quantity: { atoms: "3", scale: 0 } },
        }),
      /match the captured/,
    );
    assert.equal(f.plans.list("hh-a").length, 0);
  } finally {
    f.database.close();
  }
});
