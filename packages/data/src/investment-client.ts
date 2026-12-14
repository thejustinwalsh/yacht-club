import { clientRoot, createClient, createHTTPTransport, mutation, view } from "@nkzw/fate";
import type { HouseholdInvestmentBook } from "../../server/investment-service.ts";
import type { RecordInvestmentDecisionRequest } from "../../domain/src/investment-decision-validation.ts";
import type { SaveTaxLotMetadataRequest } from "../../domain/src/tax-lot-metadata.ts";
import type { PreparedInvestmentRuleCandidate } from "../../domain/src/prepared-investment-rule-candidates.ts";
import type {
  SaveInvestmentLotRequest,
  AppendInvestmentQuoteRequest,
  SaveSellRuleRequest,
} from "../../domain/src/investment-validation.ts";

export type HouseholdInvestmentsRecord = Omit<HouseholdInvestmentBook, "book"> & {
  readonly __typename: string;
  readonly id: string;
  readonly householdId: HouseholdInvestmentBook["householdId"];
  readonly role: HouseholdInvestmentBook["role"];
  readonly book: {
    readonly lots: HouseholdInvestmentBook["book"]["lots"];
    readonly quotes: HouseholdInvestmentBook["book"]["quotes"];
    readonly rules: HouseholdInvestmentBook["book"]["rules"];
    readonly taxLotMetadata: HouseholdInvestmentBook["book"]["taxLotMetadata"];
  };
};
export type HouseholdInvestmentRuleReviewRecord = Pick<
  HouseholdInvestmentsRecord,
  "__typename" | "id" | "householdId" | "role" | "pendingRuleReview"
>;
export const investmentRuleReviewView = view<HouseholdInvestmentsRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  pendingRuleReview: { id: true, candidates: true },
});
export const investmentsView = view<HouseholdInvestmentsRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  evaluatedAt: true,
  maxQuoteAgeSeconds: true,
  book: { lots: true, quotes: true, rules: true, taxLotMetadata: true },
  lotSummaries: true,
  ruleEvaluations: true,
  decisions: true,
  pendingRuleReview: { id: true, candidates: true },
});
const roots = {
  investments: clientRoot<
    HouseholdInvestmentsRecord,
    "HouseholdInvestments",
    { householdId: string }
  >("HouseholdInvestments"),
};
const mutations = {
  "investment.recordDecision": mutation<
    HouseholdInvestmentsRecord,
    RecordInvestmentDecisionRequest,
    HouseholdInvestmentsRecord
  >("HouseholdInvestments"),
  "investment.saveLot": mutation<
    HouseholdInvestmentsRecord,
    SaveInvestmentLotRequest,
    HouseholdInvestmentsRecord
  >("HouseholdInvestments"),
  "investment.appendQuote": mutation<
    HouseholdInvestmentsRecord,
    AppendInvestmentQuoteRequest,
    HouseholdInvestmentsRecord
  >("HouseholdInvestments"),
  "investment.saveRule": mutation<
    HouseholdInvestmentsRecord,
    SaveSellRuleRequest,
    HouseholdInvestmentsRecord
  >("HouseholdInvestments"),
  "investment.saveTaxLotMetadata": mutation<
    HouseholdInvestmentsRecord,
    SaveTaxLotMetadataRequest,
    HouseholdInvestmentsRecord
  >("HouseholdInvestments"),
  "investment.stageRuleReview": mutation<
    HouseholdInvestmentsRecord,
    {
      householdId: string;
      requestId: string;
      expectedStageId: string | null;
      candidates: readonly PreparedInvestmentRuleCandidate[] | null;
    },
    HouseholdInvestmentsRecord
  >("HouseholdInvestments"),
};
export function createInvestmentClient() {
  return createClient<[typeof roots, typeof mutations], "yacht-investments-v1">({
    hydrationScope: "yacht-investments-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "investment.recordDecision": {
          input: RecordInvestmentDecisionRequest;
          output: HouseholdInvestmentsRecord;
        };
        "investment.saveLot": {
          input: SaveInvestmentLotRequest;
          output: HouseholdInvestmentsRecord;
        };
        "investment.appendQuote": {
          input: AppendInvestmentQuoteRequest;
          output: HouseholdInvestmentsRecord;
        };
        "investment.saveRule": {
          input: SaveSellRuleRequest;
          output: HouseholdInvestmentsRecord;
        };
        "investment.saveTaxLotMetadata": {
          input: SaveTaxLotMetadataRequest;
          output: HouseholdInvestmentsRecord;
        };
        "investment.stageRuleReview": {
          input: {
            householdId: string;
            requestId: string;
            expectedStageId: string | null;
            candidates: readonly PreparedInvestmentRuleCandidate[] | null;
          };
          output: HouseholdInvestmentsRecord;
        };
      };
    }>({ url: "/api/investments", live: false }),
    types: [
      {
        type: "HouseholdInvestments",
        getId: (record) => (record as HouseholdInvestmentsRecord).id,
      },
    ],
  });
}
