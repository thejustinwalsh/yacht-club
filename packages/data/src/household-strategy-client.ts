import {
  clientRoot,
  createClient,
  createHTTPTransport,
  mutation,
  view,
  type ViewSelection,
} from "@nkzw/fate";
import type {
  HouseholdStrategy,
  HouseholdStrategyCatalog,
} from "../../domain/src/household-strategy.ts";
import type { HouseholdRole } from "../../security/access.ts";

export type HouseholdStrategyDraft = Omit<HouseholdStrategy, "householdId" | "revision">;
export type SaveHouseholdStrategyInput = Readonly<{
  householdId: string;
  strategy: HouseholdStrategyDraft & { expectedRevision: number; requestId: string };
  preparedBudgetId?: string;
}>;
export interface HouseholdStrategyRecord {
  readonly __typename: "HouseholdStrategy";
  readonly id: string;
  readonly householdId: string;
  readonly role: HouseholdRole;
  readonly snapshot: HouseholdStrategy | null;
  readonly catalog: HouseholdStrategyCatalog | null;
}
export const householdStrategyView = view<HouseholdStrategyRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  catalog: { currency: true, targets: true, incomeSources: true },
  snapshot: {
    householdId: true,
    revision: true,
    currency: true,
    allocations: true,
    categories: true,
    investmentCoverage: true,
  },
});
const roots = {
  householdStrategy: clientRoot<
    HouseholdStrategyRecord,
    "HouseholdStrategy",
    { householdId: string }
  >("HouseholdStrategy"),
};
const mutations = {
  "householdStrategy.save": mutation<
    HouseholdStrategyRecord,
    SaveHouseholdStrategyInput,
    HouseholdStrategyRecord
  >("HouseholdStrategy"),
};
export function createHouseholdStrategyClient(
  options: { url?: string; fetch?: typeof globalThis.fetch } = {},
) {
  return createClient<[typeof roots, typeof mutations], "yacht-household-strategy-v1">({
    hydrationScope: "yacht-household-strategy-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "householdStrategy.save": {
          input: SaveHouseholdStrategyInput;
          output: HouseholdStrategyRecord;
        };
      };
    }>({
      url: options.url ?? "/api/household-strategy",
      fetch: options.fetch,
      live: false,
    }),
    types: [
      { type: "HouseholdStrategy", getId: (record) => (record as HouseholdStrategyRecord).id },
    ],
  });
}

/** Read one authorized strategy snapshot/catalog; reusable by Plan and standalone editors. */
export async function readHouseholdStrategy(
  client: ReturnType<typeof createHouseholdStrategyClient>,
  householdId: string,
): Promise<HouseholdStrategyRecord> {
  const refs = await client.request(
    { householdStrategy: { args: { householdId }, view: householdStrategyView } },
    { mode: "network-only" },
  );
  const result = await client.readView<
    HouseholdStrategyRecord,
    ViewSelection<typeof householdStrategyView>,
    typeof householdStrategyView
  >(householdStrategyView, refs.householdStrategy);
  if (result.data.householdId !== householdId) throw new Error("Budget household mismatch.");
  return result.data;
}
