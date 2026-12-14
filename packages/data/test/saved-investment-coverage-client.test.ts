import assert from "node:assert/strict";
import test from "node:test";
import { createSavedInvestmentCoverageClient } from "../src/saved-investment-coverage-client.ts";
import { AccessTokenVerificationError } from "../../server/access.ts";
import { createSavedInvestmentCoverageFateApi } from "../../server/saved-investment-coverage-fate.ts";
import { InvestmentCoverageAuthorizationError } from "../../server/saved-investment-coverage-service.ts";

test("real coverage client transport carries household identity and maps access failures", async () => {
  const observed: Array<{ householdId: string; accessToken: string }> = [];
  const service = {
    async getBook(input: { householdId: string; accessToken: string }) {
      observed.push(input);
      if (input.accessToken === "invalid") throw new AccessTokenVerificationError();
      throw new InvestmentCoverageAuthorizationError();
    },
  } as never;
  const api = createSavedInvestmentCoverageFateApi({
    service,
    accessTokenFromRequest: (request) => request.headers.get("authorization") ?? "",
  });
  const client = createSavedInvestmentCoverageClient({
    url: "https://yacht.test/api/investment-coverage",
    fetch: async (input, init) => api.handler(new Request(input, init)),
  });

  await assert.rejects(
    client.request(
      { investmentCoverage: { args: { householdId: "home" }, view: { __typename: true } } },
      { mode: "network-only" },
    ),
  );
  assert.deepEqual(observed, [{ householdId: "home", accessToken: "" }]);

  const invalidTokenApi = createSavedInvestmentCoverageFateApi({
    service,
    accessTokenFromRequest: () => "invalid",
  });
  const invalidTokenClient = createSavedInvestmentCoverageClient({
    url: "https://yacht.test/api/investment-coverage",
    fetch: async (input, init) => invalidTokenApi.handler(new Request(input, init)),
  });
  await assert.rejects(
    invalidTokenClient.request(
      { investmentCoverage: { args: { householdId: "home" }, view: { __typename: true } } },
      { mode: "network-only" },
    ),
  );
  assert.deepEqual(observed.at(-1), { householdId: "home", accessToken: "invalid" });
});

test("Fate rejects extra and malformed query arguments before service access", async () => {
  let called = false;
  const api = createSavedInvestmentCoverageFateApi({
    service: { async getBook() { called = true; throw new Error("unexpected service access"); } } as never,
    accessTokenFromRequest: () => "token",
  });
  const request = new Request("https://yacht.test/api/investment-coverage", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operations: [{
        name: "investmentCoverage",
        args: { householdId: "home", actor: "owner" },
        view: { __typename: true },
      }],
    }),
  });
  const response = await api.handler(request);
  assert.equal(response.ok, false);
  assert.equal(called, false);
});
