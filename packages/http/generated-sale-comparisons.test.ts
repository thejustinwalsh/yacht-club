import assert from "node:assert/strict";
import test from "node:test";
import { createGeneratedComparisonHandler } from "./generated-sale-comparisons.ts";
import { GeneratedSaleComparisonBlockedError } from "../server/generated-sale-comparison-application.ts";
import { GeneratedComparisonEvidenceConflictError } from "../storage/generated-sale-comparisons.ts";
import { GeneratedSaleComparisonAuthorizationError } from "../server/generated-sale-comparison-service.ts";

import { InvestmentAuthorizationError } from "../server/investment-service.ts";
import { TaxAssumptionsAuthorizationError } from "../server/tax-assumptions-service.ts";
import { GoalPolicyAuthorizationError } from "../server/goal-policy-service.ts";

const origin = "https://yacht.test";
const input = {
  requestId: "test-request",
  ruleId: "rule",
  expectedRuleRevision: 1,
  quoteId: "quote",
  lotId: "lot",
  saleOn: "2026-09-30",
  fees: { currency: "USD", minor: "0" },
};
function request(body: unknown, requestOrigin = origin) {
  return new Request(`${origin}/api/investments/comparisons`, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      "content-type": "application/json",
      cookie: "CF_Authorization=synthetic",
    },
    body: JSON.stringify(body),
  });
}
test("comparison HTTP boundary scopes the household and preserves blocked evidence", async () => {
  let calls = 0;
  const handler = createGeneratedComparisonHandler({
    applicationOrigin: origin,
    householdId: "household",
    service: {
      async list() {
        return [];
      },
      async evaluate(value) {
        calls++;
        assert.equal(value.accessToken, "synthetic");
        assert.equal(value.comparison.householdId, "household");
        throw new GeneratedSaleComparisonBlockedError("metadata-missing");
      },
    },
  });
  assert.equal((await handler(request(input, "https://elsewhere.test"))).status, 403);
  assert.equal((await handler(request({ ...input, householdId: "forged" }))).status, 400);
  assert.equal((await handler(request({ ...input, computedTax: "0" }))).status, 400);
  assert.equal(
    (await handler(request({ ...input, fees: { currency: "USD", minor: "-1" } }))).status,
    400,
  );
  assert.equal(calls, 0);
  const response = await handler(request(input));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { status: "blocked", reason: "metadata-missing" });
  assert.equal(calls, 1);
});
test("comparison HTTP errors retain denial/conflict status without disclosing internal details", async () => {
  for (const [error, status] of [
    [new GeneratedComparisonEvidenceConflictError("private source detail"), 409],
    [new GeneratedSaleComparisonAuthorizationError("private identity"), 403],
    [new InvestmentAuthorizationError("private identity"), 403],
    [new TaxAssumptionsAuthorizationError("private identity"), 403],
    [new GoalPolicyAuthorizationError("private identity"), 403],
  ] as const) {
    const handler = createGeneratedComparisonHandler({
      applicationOrigin: origin,
      householdId: "household",
      service: {
        async list() {
          throw error;
        },
        async evaluate() {
          throw error;
        },
      },
    });
    const response = await handler(request(input));
    assert.equal(response.status, status);
    assert.ok(!(await response.text()).includes("private"));
  }
});
