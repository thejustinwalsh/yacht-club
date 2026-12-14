import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  GeneratedSaleComparisonStore,
  GENERATED_SALE_COMPARISON_MIGRATION_SQL,
} from "./generated-sale-comparisons.ts";

const input = {
  householdId: "household-1",
  requestId: "request-1",
  ruleId: "rule-1",
  expectedRuleRevision: 1,
  quoteId: "quote-1",
  lotId: "lot-1",
  saleOn: "2026-09-30",
  fees: { currency: "USD", minor: "0" },
} as const;

test("generated comparison store replays same actor request and rejects changed receipt", () => {
  const database = new DatabaseSync(":memory:");
  database.exec(GENERATED_SALE_COMPARISON_MIGRATION_SQL);
  const store = new GeneratedSaleComparisonStore(database, {
    transaction: (work) => work(),
    assertCurrentEvidence: () => {},
    audit: () => {},
  });
  const first = store.record({
    input,
    actor: { issuer: "issuer", subject: "owner" },
    evidence: {} as never,
    result: {} as never,
    recordedAt: "2026-09-30T12:00:00.000Z",
    calculationVersion: "sale-v1",
  });
  const replay = store.record({
    input,
    actor: { issuer: "issuer", subject: "owner" },
    evidence: {} as never,
    result: {} as never,
    recordedAt: "2026-09-30T12:01:00.000Z",
    calculationVersion: "sale-v1",
  });
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.comparison.result, first.comparison.result);
  assert.throws(
    () =>
      store.record({
        input: { ...input, fees: { currency: "USD", minor: "1" } },
        actor: { issuer: "issuer", subject: "owner" },
        evidence: {} as never,
        result: {} as never,
        recordedAt: "2026-09-30T12:02:00.000Z",
        calculationVersion: "sale-v1",
      }),
    /request id/,
  );
  assert.equal(store.list("household-1").length, 1);
  database.close();
});

test("explicit quantities remain part of the actor-bound canonical receipt", () => {
  const database = new DatabaseSync(":memory:");
  database.exec(GENERATED_SALE_COMPARISON_MIGRATION_SQL);
  const store = new GeneratedSaleComparisonStore(database, {
    transaction: (work) => work(),
    assertCurrentEvidence: () => {},
    audit: () => {},
  });
  const input = {
    householdId: "household-1",
    requestId: "manual-request",
    ruleId: null,
    expectedRuleRevision: null,
    saleQuantity: { atoms: "125", scale: 2 },
    quoteId: "quote-1",
    lotId: "lot-1",
    saleOn: "2026-09-30",
    fees: { currency: "USD", minor: "0" },
  } as const;
  const first = store.record({
    input,
    actor: { issuer: "issuer", subject: "owner" },
    evidence: {} as never,
    result: {} as never,
    recordedAt: "2026-09-30T12:00:00.000Z",
    calculationVersion: "sale-v1",
  });
  const replay = store.record({
    input,
    actor: { issuer: "issuer", subject: "owner" },
    evidence: {} as never,
    result: {} as never,
    recordedAt: "2026-09-30T12:01:00.000Z",
    calculationVersion: "sale-v1",
  });
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.comparison, first.comparison);
  assert.throws(
    () =>
      store.replay(
        { ...input, saleQuantity: { atoms: "126", scale: 2 } },
        { issuer: "issuer", subject: "owner" },
      ),
    /request id/,
  );
  assert.throws(
    () => store.replay(input, { issuer: "issuer", subject: "another-owner" }),
    /request id/,
  );
  assert.equal(store.list("household-1").length, 1);
  database.close();
});
