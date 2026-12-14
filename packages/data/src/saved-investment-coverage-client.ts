import { clientRoot, createClient, createHTTPTransport, view } from "@nkzw/fate";
import type { SavedInvestmentCoverageBook } from "../../server/saved-investment-coverage-service.ts";

type FateObject<T> = T extends readonly (infer Item)[]
  ? readonly FateObject<Item>[]
  : T extends object
    ? { readonly [Key in keyof T]: FateObject<T[Key]> }
    : T;

export type HouseholdInvestmentCoverageRecord = FateObject<SavedInvestmentCoverageBook> &
  Readonly<{
    __typename: "HouseholdInvestmentCoverage";
    id: string;
  }>;

export const investmentCoverageView = view<HouseholdInvestmentCoverageRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  expiresAt: true,
  snapshot: {
    householdId: true,
    revision: true,
    currency: true,
    allocations: true,
    categories: true,
    investmentCoverage: {
      mortgageId: true,
      goalId: true,
      selections: true,
    },
  },
  result: {
    status: true,
    reason: true,
    mortgagePrincipal: { currency: true, minor: true },
    grossProceeds: { currency: true, minor: true },
    fees: { currency: true, minor: true },
    totalTax: { currency: true, minor: true },
    netProceeds: { currency: true, minor: true },
    coverage: {
      currency: true,
      goalTarget: { currency: true, minor: true },
      alreadyAllocatedToGoal: { currency: true, minor: true },
      protectedReserveShortfall: { currency: true, minor: true },
      proposedNetProceeds: { currency: true, minor: true },
      goalShortfall: { currency: true, minor: true },
      allocatedToReserve: { currency: true, minor: true },
      allocatedToGoal: { currency: true, minor: true },
      remainder: { currency: true, minor: true },
      remainingGoalShortfall: { currency: true, minor: true },
      remainingReserveShortfall: { currency: true, minor: true },
      goalCovered: true,
    },
    entries: true,
    provenance: {
      strategyRevision: true,
      mortgageStatementRevision: true,
      goalRevision: true,
      evaluatedAt: true,
      saleOn: true,
    },
  },
  choices: {
    mortgages: true,
    goals: true,
    lots: true,
    rules: true,
    taxes: true,
  },
});

const roots = {
  investmentCoverage: clientRoot<
    HouseholdInvestmentCoverageRecord,
    "HouseholdInvestmentCoverage",
    { householdId: string }
  >("HouseholdInvestmentCoverage"),
} as const;
const mutations = {} as const;

export function createSavedInvestmentCoverageClient(
  options: { url?: string | URL; fetch?: typeof globalThis.fetch } = {},
) {
  return createClient<[typeof roots, typeof mutations], "yacht-investment-coverage-v1">({
    hydrationScope: "yacht-investment-coverage-v1",
    roots,
    mutations,
    transport: createHTTPTransport<never>({
      url: options.url ?? "/api/investment-coverage",
      fetch: options.fetch,
      live: false,
    }),
    types: [
      {
        type: "HouseholdInvestmentCoverage",
        getId(record) {
          if (!record || typeof record !== "object" || !("id" in record))
            throw new TypeError("Investment coverage record is missing its identifier.");
          const id = record.id;
          if (typeof id !== "string" && typeof id !== "number")
            throw new TypeError("Investment coverage identifier must be a string or number.");
          return id;
        },
      },
    ],
  });
}
