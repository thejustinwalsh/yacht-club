import assert from "node:assert/strict";
import test from "node:test";
import { createGeneratedSaleComparisonService } from "./generated-sale-comparison-service.ts";
import type { GeneratedSaleComparisonDto } from "../domain/src/generated-sale-comparison.ts";

const comparison = {
  householdId: "household-1",
  requestId: "request-1",
  ruleId: "rule-1",
  expectedRuleRevision: 1,
  quoteId: "quote-1",
  lotId: "lot-1",
  saleOn: "2026-09-30",
  fees: { currency: "USD", minor: "0" },
} as const;
const explicitComparison = {
  householdId: "household-1",
  requestId: "manual-request-1",
  ruleId: null,
  expectedRuleRevision: null,
  saleQuantity: { atoms: "125", scale: 2 },
  quoteId: "quote-1",
  lotId: "lot-1",
  saleOn: "2026-09-30",
  fees: { currency: "USD", minor: "0" },
} as const;
const actor = { issuer: "issuer", subject: "owner" };

test("writer persistence and reader calculation share the exact calculator but reader does not persist", async () => {
  const rows: GeneratedSaleComparisonDto[] = [];
  const service = createGeneratedSaleComparisonService({
    verifier: { authenticate: async () => actor },
    store: {
      getMembership: () => ({ householdId: "household-1", role: "owner" }),
      list: () => rows,
      replay: () => null,
      record: (input) => {
        const result = {
          id: "comparison-1",
          ...input.input,
          calculationVersion: input.calculationVersion,
          recordedAt: input.recordedAt,
          evidence: input.evidence,
          result: input.result,
        } as unknown as GeneratedSaleComparisonDto;
        rows.push(result);
        return { comparison: result, replayed: false };
      },
    },
    clock: () => "2026-09-30T12:00:00.000Z",
    calculationVersion: "sale-v1",
    calculate: async () => ({
      evidence: {} as never,
      result: {} as never,
    }),
  });
  const transient = await service.calculate({ accessToken: "token", comparison });
  assert.deepEqual(transient.result, {});
  assert.equal(rows.length, 0);
  const saved = await service.generate({ accessToken: "token", comparison });
  assert.equal(saved.replayed, false);
  assert.equal(rows.length, 1);
});

test("read-only calculation is allowed while retention is denied", async () => {
  let recordCalls = 0;
  let calculateCalls = 0;
  const service = createGeneratedSaleComparisonService({
    verifier: { authenticate: async () => actor },
    store: {
      getMembership: () => ({ householdId: "household-1", role: "read-only" }),
      list: () => [],
      replay: () => null,
      record: () => {
        recordCalls++;
        throw new Error("must not persist");
      },
    },
    clock: () => "2026-09-30T12:00:00.000Z",
    calculationVersion: "sale-v1",
    calculate: (input) => {
      calculateCalls++;
      assert.equal("saleQuantity" in input, true);
      return { evidence: {} as never, result: {} as never };
    },
  });
  const evaluated = await service.evaluate({
    accessToken: "token",
    comparison: explicitComparison,
  });
  assert.equal(evaluated.comparison, null);
  assert.equal(evaluated.replayed, false);
  assert.deepEqual(evaluated.result, {});
  assert.equal(calculateCalls, 1);
  assert.equal(recordCalls, 0);
  await assert.rejects(
    () => service.generate({ accessToken: "token", comparison: explicitComparison }),
    /retain comparisons/,
  );
  assert.equal(recordCalls, 0);
});

test("revocation during calculation prevents retention and disclosure", async () => {
  for (const operation of ["evaluate", "generate", "calculate"] as const) {
    let revoked = false;
    let writes = 0;
    const service = createGeneratedSaleComparisonService({
      verifier: { authenticate: async () => actor },
      store: {
        getMembership: () => (revoked ? null : { householdId: "household-1", role: "owner" }),
        list: () => [],
        replay: () => null,
        record: () => {
          writes++;
          throw new Error("must not persist");
        },
      },
      clock: () => "2026-09-30T12:00:00.000Z",
      calculationVersion: "sale-v1",
      calculate: async () => {
        revoked = true;
        return { evidence: {} as never, result: {} as never };
      },
    });
    await assert.rejects(service[operation]({ accessToken: "token", comparison }), /cannot access/);
    assert.equal(writes, 0);
  }
});
