import {
  clientRoot,
  createClient,
  createHTTPTransport,
  mutation,
  view,
} from "@nkzw/fate";
import type { SaveTaxAssumptionsRequest } from "../../domain/src/tax-assumptions.ts";
import type { HouseholdRole } from "../../security/access.ts";
import type { StoredTaxAssumptions } from "../../storage/index.ts";

export interface HouseholdTaxAssumptionsRecord {
  readonly __typename: "HouseholdTaxAssumptions";
  readonly id: string;
  readonly householdId: string;
  readonly role: HouseholdRole;
  readonly assumptions: readonly StoredTaxAssumptions[];
}
export const taxAssumptionsView = view<HouseholdTaxAssumptionsRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  assumptions: true,
});
const roots = {
  taxAssumptions: clientRoot<
    HouseholdTaxAssumptionsRecord,
    "HouseholdTaxAssumptions",
    { householdId: string }
  >("HouseholdTaxAssumptions"),
};
const mutations = {
  "taxAssumptions.save": mutation<
    HouseholdTaxAssumptionsRecord,
    SaveTaxAssumptionsRequest,
    HouseholdTaxAssumptionsRecord
  >("HouseholdTaxAssumptions"),
};
export function createTaxAssumptionsClient() {
  return createClient<
    [typeof roots, typeof mutations],
    "yacht-tax-assumptions-v1"
  >({
    hydrationScope: "yacht-tax-assumptions-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "taxAssumptions.save": {
          input: SaveTaxAssumptionsRequest;
          output: HouseholdTaxAssumptionsRecord;
        };
      };
    }>({ url: "/api/tax-assumptions", live: false }),
    types: [
      {
        type: "HouseholdTaxAssumptions",
        getId(record) {
          return (record as HouseholdTaxAssumptionsRecord).id;
        },
      },
    ],
  });
}
