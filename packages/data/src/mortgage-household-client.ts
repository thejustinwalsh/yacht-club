import { clientRoot, createClient, createHTTPTransport, mutation } from "@nkzw/fate";
import {
  mortgagePayoffView,
  mortgagesView,
  type HouseholdMortgagesRecord,
  type MortgagePayoffRecord,
} from "./mortgage-client.ts";
import { householdPlanView, type HouseholdPlanRecord } from "./setup-client.ts";
import { ledgerView, type HouseholdLedgerRecord } from "./ledger-client.ts";
import type { MortgagePayoffRequest } from "../../domain/src/mortgage-payoff-request.ts";
import type { SaveMortgageStatementRequest } from "../../domain/src/mortgage-statement.ts";
import type { SaveMortgageTermsRequest } from "../../domain/src/mortgage-terms.ts";
import { view } from "@nkzw/fate";

export type HouseholdLedgerAccountsRecord = Pick<
  HouseholdLedgerRecord,
  "__typename" | "id" | "householdId" | "role" | "accounts"
>;

export const householdLedgerAccountsView = view<HouseholdLedgerAccountsRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  accounts: true,
});

const roots = {
  mortgagePayoff: clientRoot<MortgagePayoffRecord, "MortgagePayoffScenario", MortgagePayoffRequest>(
    "MortgagePayoffScenario",
  ),
  mortgages: clientRoot<HouseholdMortgagesRecord, "HouseholdMortgages", { householdId: string }>(
    "HouseholdMortgages",
  ),
  ledger: clientRoot<HouseholdLedgerRecord, "HouseholdLedger", { householdId: string }>(
    "HouseholdLedger",
  ),
  householdPlan: clientRoot<HouseholdPlanRecord, "HouseholdPlan", { householdId: string }>(
    "HouseholdPlan",
  ),
} as const;

const mutations = {
  "mortgage.saveStatement": mutation<
    HouseholdMortgagesRecord,
    SaveMortgageStatementRequest,
    HouseholdMortgagesRecord
  >("HouseholdMortgages"),
  "mortgage.saveTerms": mutation<
    HouseholdMortgagesRecord,
    SaveMortgageTermsRequest,
    HouseholdMortgagesRecord
  >("HouseholdMortgages"),
} as const;

/** One request-scoped client composes the mortgage screen's authorized roots. */
export function createMortgageHouseholdClient(
  options: {
    url?: string | URL;
    fetch?: typeof globalThis.fetch;
  } = {},
) {
  return createClient<[typeof roots, typeof mutations], "yacht-mortgage-household-v1">({
    hydrationScope: "yacht-mortgage-household-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "mortgage.saveStatement": {
          input: SaveMortgageStatementRequest;
          output: HouseholdMortgagesRecord;
        };
        "mortgage.saveTerms": { input: SaveMortgageTermsRequest; output: HouseholdMortgagesRecord };
      };
    }>({ url: options.url ?? "/api/mortgages", fetch: options.fetch, live: false }),
    types: [
      { type: "MortgagePayoffScenario", getId: (record) => (record as MortgagePayoffRecord).id },
      { type: "HouseholdMortgages", getId: (record) => (record as HouseholdMortgagesRecord).id },
      { type: "HouseholdLedger", getId: (record) => (record as HouseholdLedgerRecord).id },
      { type: "HouseholdPlan", getId: (record) => (record as HouseholdPlanRecord).id },
    ],
  });
}

export { householdPlanView, ledgerView, mortgagePayoffView, mortgagesView };
export type {
  HouseholdLedgerRecord,
  HouseholdPlanRecord,
  HouseholdMortgagesRecord,
  MortgagePayoffRecord,
};
