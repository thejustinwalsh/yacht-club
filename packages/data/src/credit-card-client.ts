import { clientRoot, createClient, createHTTPTransport, mutation, view } from "@nkzw/fate";
import type { SaveCreditCardStatementRequest } from "../../domain/src/credit-card-statement.ts";
import type { HouseholdCreditCardBook } from "../../server/credit-card-service.ts";

export interface HouseholdCreditCardsRecord extends HouseholdCreditCardBook {
  readonly __typename: "HouseholdCreditCards";
  readonly id: string;
}

export const creditCardsView = view<HouseholdCreditCardsRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  strategyRevision: true,
  debtRules: true,
  cards: true,
});

const roots = {
  creditCards: clientRoot<
    HouseholdCreditCardsRecord,
    "HouseholdCreditCards",
    { householdId: string }
  >("HouseholdCreditCards"),
} as const;

const mutations = {
  "creditCard.save": mutation<
    HouseholdCreditCardsRecord,
    SaveCreditCardStatementRequest,
    HouseholdCreditCardsRecord
  >("HouseholdCreditCards"),
} as const;

export function createCreditCardClient(
  options: { url?: string | URL; fetch?: typeof globalThis.fetch } = {},
) {
  return createClient<[typeof roots, typeof mutations], "yacht-credit-cards-v1">({
    hydrationScope: "yacht-credit-cards-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "creditCard.save": {
          input: SaveCreditCardStatementRequest;
          output: HouseholdCreditCardsRecord;
        };
      };
    }>({ url: options.url ?? "/api/credit-cards", fetch: options.fetch, live: false }),
    types: [
      {
        type: "HouseholdCreditCards",
        getId: (record) => (record as HouseholdCreditCardsRecord).id,
      },
    ],
  });
}
