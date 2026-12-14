import assert from "node:assert/strict";
import test from "node:test";
import { createAdvisoryOrdersHandler, type AdvisoryOrdersService } from "./advisory-orders.ts";
import type { AdvisoryOrderPlanRecord } from "../storage/advisory-order-plans.ts";
import { syntheticAdvisoryOrderSnapshot } from "../domain/test/advisory-order-fixture.ts";

const origin = "https://yacht.test";
function request(body: unknown, requestOrigin = origin) {
  return new Request(`${origin}/api/investments/orders`, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      "content-type": "application/json",
      cookie: "CF_Authorization=synthetic",
    },
    body: JSON.stringify(body),
  });
}

test("advisory order HTTP boundary accepts only comparison ID and explicit exact order inputs", async () => {
  const saved: Parameters<AdvisoryOrdersService["save"]>[0][] = [];
  const plan: AdvisoryOrderPlanRecord = {
    id: "plan-a",
    householdId: "hh-a",
    requestId: "request-a",
    createdAt: "2026-10-05T12:11:00Z",
    createdBy: { issuer: "issuer", subject: "subject" },
    snapshot: syntheticAdvisoryOrderSnapshot("hh-a"),
  };
  const service: AdvisoryOrdersService = {
    async list(input) {
      assert.equal(input.householdId, "hh-a");
      return [];
    },
    async save(input) {
      saved.push(input);
      return { plan, replayed: false };
    },
    async recordExternalCopy() {
      return {
        event: {
          eventId: "event-a",
          requestId: "copy-a",
          planId: plan.id,
          householdId: plan.householdId,
          type: "external-copy-recorded",
          createdAt: "2026-10-05T12:11:00Z",
          payload: { executionBoundary: "outside-yacht-club" },
        },
        replayed: false,
      };
    },
  };
  const handler = createAdvisoryOrdersHandler({
    applicationOrigin: origin,
    householdId: "hh-a",
    service,
  });
  assert.equal(
    (
      await handler(
        request({ requestId: "r1", comparisonId: "cmp1", order: {} }, "https://other.test"),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await handler(
        request({ requestId: "r1", comparisonId: "cmp1", householdId: "hh-b", order: {} }),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await handler(
        request({
          requestId: "r1",
          comparisonId: "cmp1",
          snapshot: { status: "ready-for-review" },
          order: {},
        }),
      )
    ).status,
    400,
  );
  assert.equal(saved.length, 0);
  const invalidNestedOrders = [
    {
      quantity: { atoms: "2", scale: 0, source: "forged" },
      limitPrice: { currency: "USD", minorAtoms: "10000", scale: 2 },
      lotInstruction: "specific-lots",
    },
    {
      quantity: { atoms: "2", scale: 19 },
      limitPrice: { currency: "USD", minorAtoms: "10000", scale: 2 },
      lotInstruction: "specific-lots",
    },
    {
      quantity: { atoms: "2", scale: 0 },
      limitPrice: { currency: "USD", minorAtoms: "10000", scale: 2, broker: "forged" },
      lotInstruction: "specific-lots",
    },
  ];
  for (const invalidOrder of invalidNestedOrders) {
    assert.equal(
      (
        await handler(
          request({ requestId: "bad-input", comparisonId: "cmp1", order: invalidOrder }),
        )
      ).status,
      400,
    );
  }
  assert.equal(saved.length, 0);
  const valid = await handler(
    request({
      requestId: "r1",
      comparisonId: "cmp1",
      order: {
        quantity: { atoms: "2", scale: 0 },
        limitPrice: { currency: "USD", minorAtoms: "10000", scale: 2 },
        lotInstruction: "specific-lots",
      },
    }),
  );
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get("cache-control"), "no-store");
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0], {
    accessToken: "synthetic",
    householdId: "hh-a",
    requestId: "r1",
    comparisonId: "cmp1",
    order: {
      quantity: { atoms: "2", scale: 0 },
      limitPrice: { currency: "USD", minorAtoms: "10000", scale: 2 },
      lotInstruction: "specific-lots",
    },
  });
});

test("external copy uses an explicit audited action and GET remains household-scoped", async () => {
  const calls: Parameters<AdvisoryOrdersService["recordExternalCopy"]>[0][] = [];
  const plan: AdvisoryOrderPlanRecord = {
    id: "plan-a",
    householdId: "hh-a",
    requestId: "request-a",
    createdAt: "2026-10-05T12:11:00Z",
    createdBy: { issuer: "issuer", subject: "subject" },
    snapshot: syntheticAdvisoryOrderSnapshot("hh-a"),
  };
  const service: AdvisoryOrdersService = {
    async list(input) {
      calls.push({
        accessToken: input.accessToken,
        householdId: input.householdId,
        planId: "",
        requestId: "",
      });
      return [{ ...plan, events: [] }];
    },
    async save() {
      throw new Error("unused");
    },
    async recordExternalCopy(input) {
      calls.push(input);
      return {
        event: {
          eventId: "event-a",
          requestId: input.requestId,
          planId: input.planId,
          householdId: input.householdId,
          type: "external-copy-recorded",
          createdAt: "2026-10-05T12:11:00Z",
          payload: { executionBoundary: "outside-yacht-club" },
        },
        replayed: false,
      };
    },
  };
  const handler = createAdvisoryOrdersHandler({
    applicationOrigin: origin,
    householdId: "hh-a",
    service,
  });
  const read = await handler(
    new Request(`${origin}/api/investments/orders`, {
      headers: { cookie: "CF_Authorization=synthetic" },
    }),
  );
  assert.equal(read.status, 200);
  const copied = await handler(
    request({ operation: "copy", planId: "plan-a", requestId: "copy-1" }),
  );
  assert.equal(copied.status, 200);
  assert.deepEqual(calls[1], {
    accessToken: "synthetic",
    householdId: "hh-a",
    planId: "plan-a",
    requestId: "copy-1",
  });
});
