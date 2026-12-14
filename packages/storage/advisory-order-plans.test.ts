import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { runMigrations } from "./migrations.ts";
import { AdvisoryOrderPlanStore } from "./advisory-order-plans.ts";
import { buildAdvisoryOrderPlanSnapshot } from "../domain/src/advisory-order-instruction.ts";
import { syntheticAdvisoryOrderInstructionInput } from "../domain/test/advisory-order-fixture.ts";

const at = "2026-10-05T12:00:00.000Z";
const actor = { issuer: "https://access.example.test", subject: "owner" };
function fixture() {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  db.exec("PRAGMA foreign_keys=ON");
  runMigrations(db);
  db.prepare("INSERT INTO households(id,name,created_at) VALUES(?,?,?)").run(
    "hh-a",
    "Synthetic A",
    at,
  );
  db.prepare("INSERT INTO households(id,name,created_at) VALUES(?,?,?)").run(
    "hh-b",
    "Synthetic B",
    at,
  );
  const audits: string[] = [];
  const store = new AdvisoryOrderPlanStore(db, {
    transaction(work) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const v = work();
        db.exec("COMMIT");
        return v;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    audit(_h, action, id) {
      audits.push(`${action}:${id}`);
    },
  });
  return { db, store, audits };
}
function snapshot(householdId = "hh-a") {
  return buildAdvisoryOrderPlanSnapshot(syntheticAdvisoryOrderInstructionInput(householdId));
}

test("advisory order plans are immutable, household-scoped, and request-idempotent", () => {
  const f = fixture();
  try {
    const input = {
      id: "plan-a",
      requestId: "save-1",
      householdId: "hh-a",
      createdAt: at,
      actor,
      snapshot: snapshot(),
    };
    const first = f.store.create(input);
    assert.equal(first.replayed, false);
    assert.deepEqual(f.store.create({ ...input, id: "different-id" }), {
      ...first,
      replayed: true,
    });
    assert.equal(f.store.get("hh-b", "plan-a"), null);
    assert.equal(f.store.list("hh-a").length, 1);
    assert.throws(
      () =>
        f.store.create({ ...input, snapshot: snapshot("hh-b"), requestId: "save-2", id: "plan-b" }),
      /household/,
    );
    assert.equal(f.audits.length, 1);
    assert.throws(
      () =>
        f.db.prepare("UPDATE advisory_order_plans SET payload_json='{}' WHERE id='plan-a'").run(),
      /immutable/,
    );
  } finally {
    f.db.close();
  }
});

test("external copy audit events append immutable idempotent facts", () => {
  const f = fixture();
  try {
    f.store.create({
      id: "plan-a",
      requestId: "save-1",
      householdId: "hh-a",
      createdAt: at,
      actor,
      snapshot: snapshot(),
    });
    const event: Parameters<AdvisoryOrderPlanStore["appendEvent"]>[0] = {
      householdId: "hh-a",
      planId: "plan-a",
      eventId: "event-a",
      requestId: "copy-1",
      type: "external-copy-recorded",
      createdAt: at,
      actor,
      payload: { executionBoundary: "outside-yacht-club" },
    };
    const first = f.store.appendEvent(event);
    assert.equal(first.replayed, false);
    assert.equal(f.store.appendEvent({ ...event, eventId: "event-new" }).replayed, true);
    assert.equal(f.store.events("hh-a", "plan-a").length, 1);
    assert.equal(f.store.events("hh-b", "plan-a").length, 0);
    assert.throws(
      () =>
        f.store.appendEvent({
          ...event,
          eventId: "event-expired",
          requestId: "copy-expired",
          createdAt: "2026-10-05T12:27:00.000Z",
        }),
      /expired/,
    );
    assert.equal(f.audits.length, 2);
    assert.throws(
      () => f.db.prepare("DELETE FROM advisory_order_events WHERE event_id='event-a'").run(),
      /immutable/,
    );
  } finally {
    f.db.close();
  }
});
