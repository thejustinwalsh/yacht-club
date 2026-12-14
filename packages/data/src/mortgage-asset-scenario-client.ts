import type { createMortgageAssetScenarioApplication } from "../../server/mortgage-asset-scenario-application.ts";
import { clientRoot, createClient, createHTTPTransport, mutation, view } from "@nkzw/fate";
import type { SaveMortgageAssetScenarioRequest } from "../../domain/src/mortgage-asset-scenario-input.ts";
import type { HouseholdRole } from "../../security/access.ts";
import type { StoredMortgageAssetScenario } from "../../storage/index.ts";

export interface HouseholdMortgageAssetScenarioRecord {
  readonly __typename: "HouseholdMortgageAssetScenario";
  readonly id: string;
  readonly householdId: string;
  readonly role: HouseholdRole;
  readonly scenarios: readonly StoredMortgageAssetScenario[];
}
export const mortgageAssetScenariosView = view<HouseholdMortgageAssetScenarioRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  scenarios: true,
});
export interface MortgageAssetScenarioEvaluationRecord {
  readonly __typename: "MortgageAssetScenarioEvaluation";
  readonly id: string;
  readonly evaluation: Awaited<
    ReturnType<ReturnType<typeof createMortgageAssetScenarioApplication>["evaluate"]>
  >;
}
export const mortgageAssetScenarioEvaluationView = view<MortgageAssetScenarioEvaluationRecord>()({
  __typename: true,
  id: true,
  evaluation: true,
});
const roots = {
  mortgageAssetScenarioProjection: clientRoot<
    MortgageAssetScenarioEvaluationRecord,
    "MortgageAssetScenarioEvaluation",
    { householdId: string; scenarioId: string; revision: number }
  >("MortgageAssetScenarioEvaluation"),
  mortgageAssetScenarios: clientRoot<
    HouseholdMortgageAssetScenarioRecord,
    "HouseholdMortgageAssetScenario",
    { householdId: string }
  >("HouseholdMortgageAssetScenario"),
};
const mutations = {
  "mortgageAssetScenarios.save": mutation<
    HouseholdMortgageAssetScenarioRecord,
    SaveMortgageAssetScenarioRequest,
    HouseholdMortgageAssetScenarioRecord
  >("HouseholdMortgageAssetScenario"),
};
export function createMortgageAssetScenarioClient() {
  return createClient<[typeof roots, typeof mutations], "yacht-mortgage-asset-scenario-v1">({
    hydrationScope: "yacht-mortgage-asset-scenario-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "mortgageAssetScenarios.save": {
          input: SaveMortgageAssetScenarioRequest;
          output: HouseholdMortgageAssetScenarioRecord;
        };
      };
    }>({ url: "/api/mortgage-asset-scenarios", live: false }),
    types: [
      {
        type: "MortgageAssetScenarioEvaluation",
        getId(record) {
          return (record as MortgageAssetScenarioEvaluationRecord).id;
        },
      },
      {
        type: "HouseholdMortgageAssetScenario",
        getId(record) {
          return (record as HouseholdMortgageAssetScenarioRecord).id;
        },
      },
    ],
  });
}
