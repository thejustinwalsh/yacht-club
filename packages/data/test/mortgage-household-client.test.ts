import assert from "node:assert/strict";
import test from "node:test";

import {
  createMortgageHouseholdClient,
  householdPlanView,
  mortgagesView,
} from "../src/mortgage-household-client.ts";
import { createMortgageFateApi } from "../../server/mortgage-fate.ts";
import { MortgageAuthorizationError } from "../../server/mortgage-service.ts";

test("composes the mortgage roots into one authorized request", async () => {
  const requests: Request[] = [];
  const requestBody: { value?: { operations: unknown[] } } = {};
  const service = {
    async getBook({ householdId }: { householdId: string }) {
      if (householdId !== "home") {
        throw new MortgageAuthorizationError("wrong household");
      }
      return { householdId, role: "owner", statements: [], terms: [], budgetLinks: [] };
    },
    async comparePayoff() {
      throw new Error("unused");
    },
  } as never;
  const ledgerService = {
    async getLedger({ householdId }: { householdId: string }) {
      return { householdId, role: "owner", accounts: [], sources: [], pairs: [] };
    },
  } as never;
  const setupService = {
    async getPlan({ householdId }: { householdId: string }) {
      return { householdId, role: "owner", plan: null };
    },
  } as never;
  const api = createMortgageFateApi({
    service,
    ledgerService,
    setupService,
    accessTokenFromRequest: () => "synthetic-owner",
  });
  const client = createMortgageHouseholdClient({
    url: "https://yacht.test/api/mortgages",
    fetch: async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      requestBody.value = (await request.clone().json()) as { operations: unknown[] };
      return api.handler(request);
    },
  });

  const refs = await client.request(
    {
      mortgages: { args: { householdId: "home" }, view: mortgagesView },
      ledger: {
        args: { householdId: "home" },
        view: { __typename: true, id: true, householdId: true, role: true, accounts: true },
      },
      householdPlan: { args: { householdId: "home" }, view: householdPlanView },
    },
    { mode: "network-only" },
  );
  assert.equal(requests.length, 1);
  assert.ok(requestBody.value);
  assert.equal(requestBody.value.operations.length, 3);
  assert.ok(refs.mortgages);
  assert.ok(refs.ledger);
  assert.ok(refs.householdPlan);

  await assert.rejects(
    client.request(
      {
        mortgages: { args: { householdId: "other" }, view: mortgagesView },
        ledger: {
          args: { householdId: "other" },
          view: { __typename: true, id: true, householdId: true, role: true, accounts: true },
        },
        householdPlan: { args: { householdId: "other" }, view: householdPlanView },
      },
      { mode: "network-only" },
    ),
  );
  assert.equal(requests.length, 2);
});
