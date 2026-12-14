import { clientRoot, createClient, createHTTPTransport, mutation, view } from "@nkzw/fate";
import type {
  CurrentPaycheckAllocation,
  HouseholdPlanSnapshot,
  ProviderDataHealth,
} from "../../storage/index.ts";
import type { ObservedBalanceCandidate, SetupDraftDto } from "../../domain/src/setup.ts";
import type {
  PreparedBudgetReview,
  PreparedBudgetStageUpdate,
} from "../../domain/src/household-draft-preparation.ts";

export type SetupDraftRecord = Readonly<{
  __typename: "SetupDraft";
  id: string;
  householdId: string;
  role: "owner" | "editor" | "read-only";
  revision: number | null;
  draft: SetupDraftDto | null;
  replayed?: boolean;
  completion: Readonly<{ setupRevision: number; completedAt: string }> | null;
  observedBalanceCandidates: ObservedBalanceCandidate[];
  preparedBudgetReview: PreparedBudgetReview | null;
}>;

export type SetupQueryArgs = Readonly<{ householdId: string }>;

export type SaveSetupInput = Readonly<{
  householdId: string;
  expectedRevision: number;
  draft: SetupDraftDto;
  requestId?: string;
  preparedBudgetUpdate?: PreparedBudgetStageUpdate;
}>;

export type DiscardPreparedBudgetInput = Readonly<{
  householdId: string;
  expectedStageId: string;
  requestId: string;
}>;

export const setupRoot = clientRoot<SetupDraftRecord, "SetupDraft", SetupQueryArgs>("SetupDraft");

export const setupView = view<SetupDraftRecord>()({
  __typename: true,
  draft: true,
  completion: { setupRevision: true, completedAt: true },
  observedBalanceCandidates: {
    accountId: true,
    accountName: true,
    balanceKind: true,
    currency: true,
    amountMinor: true,
    observedAt: true,
    receivedAt: true,
    snapshotId: true,
  },
  householdId: true,
  id: true,
  replayed: true,
  preparedBudgetReview: {
    id: true,
    setupRevision: true,
    budget: {
      currency: true,
      allocations: true,
      categories: true,
      candidates: true,
    },
  },
  revision: true,
  role: true,
});

export type CompleteSetupInput = Readonly<{
  householdId: string;
  expectedRevision: number;
}>;
export type AdoptObservedBalanceInput = Readonly<{
  householdId: string;
  expectedRevision: number;
  requestId: string;
  accountId: string;
  balanceKind: "available-balance" | "balance";
  expectedSnapshotId: string;
}>;
export type HouseholdPlanRecord = Readonly<{
  __typename: "HouseholdPlan";
  id: string;
  householdId: string;
  role: "owner" | "editor" | "read-only";
  plan: HouseholdPlanSnapshot | null;
  currentAllocation: CurrentPaycheckAllocation | null;
  providerDataHealth?: ProviderDataHealth | null;
}>;
export const householdPlanRoot = clientRoot<HouseholdPlanRecord, "HouseholdPlan", SetupQueryArgs>(
  "HouseholdPlan",
);
export const householdPlanView = view<HouseholdPlanRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  plan: true,
  currentAllocation: true,
  providerDataHealth: {
    connectedConnectionCount: true,
    attentionConnectionCount: true,
    unmappedAccountCount: true,
    unreviewedTransactionCount: true,
    mappedAccountCount: true,
    staleMappedAccountCount: true,
    latestSyncAt: true,
    evaluatedAt: true,
  },
});
export const setupMutations = {
  "setup.complete": mutation<SetupDraftRecord, CompleteSetupInput, SetupDraftRecord>("SetupDraft"),
  "setup.save": mutation<SetupDraftRecord, SaveSetupInput, SetupDraftRecord>("SetupDraft"),
  "setup.discard-prepared-budget": mutation<
    SetupDraftRecord,
    DiscardPreparedBudgetInput,
    SetupDraftRecord
  >("SetupDraft"),
  "setup.adopt-observed-balance": mutation<
    SetupDraftRecord,
    AdoptObservedBalanceInput,
    SetupDraftRecord
  >("SetupDraft"),
} as const;

const setupRoots = {
  setup: setupRoot,
  householdPlan: householdPlanRoot,
} as const;

export type SetupFateClientOptions = Readonly<{
  /** Same-origin native Fate route. Cloudflare Access cookies remain browser-owned. */
  url?: string | URL;
  fetch?: typeof globalThis.fetch;
}>;

/**
 * A manual native client keeps the first setup slice independent of the Fate
 * Vite generator. It sends no identity fields: Access remains an HTTP boundary.
 */
export function createSetupFateClient(options: SetupFateClientOptions = {}) {
  const transport = createHTTPTransport<{
    mutations: {
      "setup.save": { input: SaveSetupInput; output: SetupDraftRecord };
      "setup.discard-prepared-budget": {
        input: DiscardPreparedBudgetInput;
        output: SetupDraftRecord;
      };
      "setup.complete": { input: CompleteSetupInput; output: SetupDraftRecord };
      "setup.adopt-observed-balance": {
        input: AdoptObservedBalanceInput;
        output: SetupDraftRecord;
      };
    };
  }>({
    fetch: options.fetch,
    live: false,
    url: options.url ?? "/api/fate",
  });
  return createClient<[typeof setupRoots, typeof setupMutations], "yacht-club-setup-v1">({
    hydrationScope: "yacht-club-setup-v1",
    mutations: setupMutations,
    roots: setupRoots,
    transport,
    types: [
      {
        getId(record) {
          if (
            record === null ||
            typeof record !== "object" ||
            Array.isArray(record) ||
            typeof (record as { id?: unknown }).id !== "string"
          ) {
            throw new TypeError("SetupDraft responses require a stable string id.");
          }
          return (record as { id: string }).id;
        },
        type: "SetupDraft",
      },
      {
        type: "HouseholdPlan",
        getId(record) {
          return (record as HouseholdPlanRecord).id;
        },
      },
    ],
  });
}
