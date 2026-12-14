import { clientRoot, createClient, createHTTPTransport, mutation, view } from "@nkzw/fate";
import type { SaveMortgageStatementRequest } from "../../domain/src/mortgage-statement.ts";
import type { SaveMortgageTermsRequest } from "../../domain/src/mortgage-terms.ts";
import type { HouseholdMortgageBook } from "../../server/mortgage-service.ts";
import type { MortgagePayoffResult } from "../../server/mortgage-service.ts";
import type { MortgagePayoffRequest } from "../../domain/src/mortgage-payoff-request.ts";

export type MortgagePayoffRecord = MortgagePayoffResult & {
  readonly __typename: "MortgagePayoffScenario";
  readonly id: string;
};

export const mortgagePayoffView = view<MortgagePayoffRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  mortgageId: true,
  statementRevision: true,
  termsRevision: true,
  asOfOn: true,
  projectionMode: true,
  strategyRevision: true,
  extraMonthlyPrincipal: true,
  status: true,
  comparison: {
    baseline: true,
    accelerated: true,
    comparison: { paymentsSaved: true, interestSaved: true },
    ongoingPropertyCostsExcludedFromSavings: true,
  },
  separateKnownCharges: {
    monthlyMortgageInsurance: true,
    monthlyOtherCharges: true,
    statementTotalMonthlyPayment: true,
    projectionCashFlow: true,
  },
  unavailableReasons: true,
});

export type HouseholdMortgagesRecord = HouseholdMortgageBook & {
  readonly __typename: "HouseholdMortgages";
  readonly id: string;
};

export const mortgagesView = view<HouseholdMortgagesRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  statements: true,
  terms: true,
  eligibility: true,
  budgetLinks: true,
  strategyRevision: true,
});

const roots = {
  mortgagePayoff: clientRoot<MortgagePayoffRecord, "MortgagePayoffScenario", MortgagePayoffRequest>(
    "MortgagePayoffScenario",
  ),
  mortgages: clientRoot<HouseholdMortgagesRecord, "HouseholdMortgages", { householdId: string }>(
    "HouseholdMortgages",
  ),
};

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
};

export function createMortgageClient() {
  return createClient<[typeof roots, typeof mutations], "yacht-mortgages-v1">({
    hydrationScope: "yacht-mortgages-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "mortgage.saveStatement": {
          input: SaveMortgageStatementRequest;
          output: HouseholdMortgagesRecord;
        };
        "mortgage.saveTerms": {
          input: SaveMortgageTermsRequest;
          output: HouseholdMortgagesRecord;
        };
      };
    }>({ url: "/api/mortgages", live: false }),
    types: [
      {
        type: "MortgagePayoffScenario",
        getId: (record) => (record as MortgagePayoffRecord).id,
      },
      {
        type: "HouseholdMortgages",
        getId: (record) => (record as HouseholdMortgagesRecord).id,
      },
    ],
  });
}
