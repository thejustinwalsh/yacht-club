import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  HOUSEHOLD_STRATEGY_MIGRATION_SQL,
  HouseholdStrategyStore,
  HouseholdStrategyRevisionConflictError,
  HouseholdStrategyRequestConflictError,
} from "./household-strategy.ts";
const input = {
  householdId: "synthetic",
  currency: "USD",
  allocations: [],
  expectedRevision: 0,
  requestId: "save-one",
  actor: { issuer: "https://example.invalid", subject: "owner", role: "owner" as const },
};
const coverage = {
  mortgageId: "mortgage-1",
  goalId: "goal-1",
  selections: [{
    lotId: "lot-1",
    quantity: { kind: "full-lot" as const },
    taxAssumptionsId: "tax-1",
    fees: { currency: "USD", minor: "0" },
  }],
};
test("strategy persists across reopen, replays exactly and rejects conflicting requests/revisions", () => {
  const dir = mkdtempSync(join(tmpdir(), "yacht-strategy-"));
  let db = new DatabaseSync(join(dir, "test.sqlite"));
  try {
    db.exec(
      "CREATE TABLE households (id TEXT PRIMARY KEY); INSERT INTO households VALUES ('synthetic');",
    );
    db.exec(HOUSEHOLD_STRATEGY_MIGRATION_SQL);
    let store = new HouseholdStrategyStore(db);
    const first = store.saveSnapshot(input);
    assert.equal(first.snapshot.revision, 1);
    db.close();
    db = new DatabaseSync(join(dir, "test.sqlite"));
    store = new HouseholdStrategyStore(db);
    assert.deepEqual(store.latestSnapshot("synthetic"), first.snapshot);
    assert.equal(store.latestSnapshot("other-household"), null);
    assert.equal(store.saveSnapshot(input).replayed, true);
    assert.throws(
      () => store.saveSnapshot({ ...input, currency: "EUR" }),
      HouseholdStrategyRequestConflictError,
    );
    assert.throws(
      () => store.saveSnapshot({ ...input, requestId: "new" }),
      HouseholdStrategyRevisionConflictError,
    );
    assert.throws(
      () => store.saveSnapshot({ ...input, actor: { ...input.actor, subject: "another" } }),
      HouseholdStrategyRequestConflictError,
    );
    assert.equal(
      store.saveSnapshot({ ...input, requestId: "second", expectedRevision: 1 }).snapshot.revision,
      2,
    );
    assert.equal(store.latestSnapshot("synthetic")?.revision, 2);
    assert.deepEqual(store.snapshotAtRevision("synthetic", 1), first.snapshot);
    assert.equal(store.snapshotAtRevision("synthetic", 3), null);
    assert.equal(store.snapshotAtRevision("other-household", 1), null);
    assert.throws(() => store.snapshotAtRevision("synthetic", 0));
    assert.throws(() => store.snapshotAtRevision("synthetic", 1.5));
    assert.throws(() => db.exec("UPDATE household_strategy_snapshots SET payload_json='{}'"));
    assert.throws(() => db.exec("DELETE FROM household_strategy_snapshots"));
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("outer financial transaction rollback includes the strategy snapshot", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE households (id TEXT PRIMARY KEY); INSERT INTO households VALUES ('synthetic');",
    );
    db.exec(HOUSEHOLD_STRATEGY_MIGRATION_SQL);
    const store = new HouseholdStrategyStore(db);
    db.exec("BEGIN IMMEDIATE");
    store.saveSnapshot(input);
    db.exec("ROLLBACK");
    assert.equal(store.latestSnapshot("synthetic"), null);
    assert.equal(store.saveSnapshot(input).replayed, false);
    assert.throws(() =>
      store.saveSnapshot({ ...input, requestId: "invalid", expectedRevision: -1 }),
    );
  } finally {
    db.close();
  }
});

test("named budget categories persist and undefined category allocations are rejected", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE households (id TEXT PRIMARY KEY); INSERT INTO households VALUES ('synthetic');",
    );
    db.exec(HOUSEHOLD_STRATEGY_MIGRATION_SQL);
    const store = new HouseholdStrategyStore(db);
    const categories = [{ id: "groceries", label: "Groceries" }];
    const allocations = [
      {
        id: "food",
        label: "Groceries",
        target: { kind: "budget-category" as const, id: "groceries" },
        funding: "available-cash" as const,
        amount: { kind: "fixed" as const, amount: { currency: "USD", minor: "10000" } },
        schedule: { kind: "fortnightly" as const, anchorOn: "2026-10-01" },
        startsOn: "2026-10-01",
        endsOn: null,
      },
    ];
    assert.throws(() => store.saveSnapshot({ ...input, allocations }));
    store.saveSnapshot({ ...input, allocations, categories });
    assert.deepEqual(store.latestSnapshot("synthetic")?.categories, categories);
    assert.throws(
      () =>
        store.saveSnapshot({
          ...input,
          allocations,
          categories: [{ id: "groceries", label: "Different" }],
        }),
      HouseholdStrategyRequestConflictError,
    );
  } finally {
    db.close();
  }
});

test("coverage persists, budget saves preserve it, clears explicitly, and replay returns its original revision", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE households (id TEXT PRIMARY KEY); INSERT INTO households VALUES ('synthetic');");
    db.exec(HOUSEHOLD_STRATEGY_MIGRATION_SQL);
    const store = new HouseholdStrategyStore(db);
    const first = store.saveSnapshot({ ...input, investmentCoverage: coverage });
    assert.deepEqual(first.snapshot.investmentCoverage, coverage);
    const budgetOnly = store.saveSnapshot({ ...input, requestId: "budget-only", expectedRevision: 1 });
    assert.deepEqual(budgetOnly.snapshot.investmentCoverage, coverage);
    assert.throws(() => store.saveSnapshot({ ...input, requestId: "eur-budget", expectedRevision: 2, currency: "EUR" }));
    const cleared = store.saveSnapshot({ ...input, requestId: "clear", expectedRevision: 2, investmentCoverage: null });
    assert.equal(cleared.snapshot.investmentCoverage, null);
    const replay = store.saveSnapshot({ ...input, investmentCoverage: coverage });
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.snapshot, first.snapshot);
    assert.throws(() => store.saveSnapshot({ ...input, requestId: "eur", currency: "EUR", investmentCoverage: coverage }));
  } finally {
    db.close();
  }
});

test("legacy receipts replay only when coverage remains omitted", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE households (id TEXT PRIMARY KEY); INSERT INTO households VALUES ('synthetic');");
    db.exec(HOUSEHOLD_STRATEGY_MIGRATION_SQL);
    const legacyPayload = JSON.stringify({ currency: "USD", allocations: [], categories: [] });
    const legacyHash = createHash("sha256")
      .update(JSON.stringify({ payload: legacyPayload, actor: input.actor, expectedRevision: 0 }))
      .digest("hex");
    db.prepare("INSERT INTO household_strategy_snapshots (household_id, revision, payload_json, payload_hash, actor_issuer, actor_subject, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run("synthetic", 1, legacyPayload, legacyHash, input.actor.issuer, input.actor.subject, input.requestId, "2026-10-01T00:00:00.000Z");
    const store = new HouseholdStrategyStore(db);
    assert.equal(store.saveSnapshot(input).replayed, true);
    assert.throws(
      () => store.saveSnapshot({ ...input, investmentCoverage: coverage }),
      HouseholdStrategyRequestConflictError,
    );
  } finally {
    db.close();
  }
});
