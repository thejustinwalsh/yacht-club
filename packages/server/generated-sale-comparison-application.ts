import type { StorageDatabase } from "../storage/index.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type { createInvestmentService } from "./investment-service.ts";
import type { createTaxAssumptionsService } from "./tax-assumptions-service.ts";
import type { createGoalPolicyService } from "./goal-policy-service.ts";
import type { createSavedInvestmentCoverageService } from "./saved-investment-coverage-service.ts";
import { GeneratedComparisonEvidenceConflictError } from "../storage/generated-sale-comparisons.ts";
import { createGeneratedSaleComparisonService } from "./generated-sale-comparison-service.ts";
import { prepareSaleEstimate, type SaleEstimateBlockedReason } from "./sale-estimate-context.ts";
import { calculateSaleTaxEstimate } from "../domain/src/sale-tax-estimate.ts";
import { prepareSaleGoalComparison } from "./sale-goal-context.ts";

export class GeneratedSaleComparisonBlockedError extends Error {
  readonly reason: SaleEstimateBlockedReason;
  constructor(reason: SaleEstimateBlockedReason) {
    super("More sale evidence is needed.");
    this.reason = reason;
  }
}

/** Authorized calculation and persistence share the existing sale-domain functions. */
export function createGeneratedSaleComparisonApplication(options: {
  verifier: AccessIdentityVerifier;
  storage: StorageDatabase;
  investments: ReturnType<typeof createInvestmentService>;
  taxes: ReturnType<typeof createTaxAssumptionsService>;
  goals: ReturnType<typeof createGoalPolicyService>;
  coverage: Pick<ReturnType<typeof createSavedInvestmentCoverageService>, "getBook">;
}) {
  const store = options.storage.generatedSaleComparisons();
  return createGeneratedSaleComparisonService({
    verifier: options.verifier,
    store: {
      getMembership: (input) => options.storage.getMembership(input),
      record: store.record.bind(store),
      replay: store.replay.bind(store),
      list: store.list.bind(store),
    },
    clock: () => new Date().toISOString(),
    calculationVersion: "sale-tax-goal-coverage-v2",
    calculate: async (input, accessToken) => {
      const context = { householdId: input.householdId, accessToken };
      const [book, taxes, goals, coverage] = await Promise.all([
        options.investments.getBook(context),
        options.taxes.getBook(context),
        options.goals.getSnapshot(context),
        options.coverage.getBook(context),
      ]);
      if (
        coverage.result.provenance.goalRevision !== (goals.snapshot?.revision ?? null) ||
        coverage.result.provenance.strategyRevision !== (coverage.snapshot?.revision ?? null) ||
        !coverageEntriesMatchBooks(coverage.result.entries, book.book, taxes.assumptions)
      )
        throw new GeneratedComparisonEvidenceConflictError(
          "Saved household coverage changed while the comparison was being prepared. Refresh and try again.",
        );
      const estimateInput = {
        book,
        assumptions: taxes.assumptions,
        saleOn: input.saleOn,
        fees: input.fees,
        lotId: input.lotId,
        quoteId: input.quoteId,
      };
      const prepared = prepareSaleEstimate(
        "saleQuantity" in input
          ? {
              ...estimateInput,
              ruleId: null,
              expectedRuleRevision: null,
              saleQuantity: input.saleQuantity,
            }
          : {
              ...estimateInput,
              ruleId: input.ruleId,
              expectedRuleRevision: input.expectedRuleRevision,
            },
      );
      if (prepared.status === "blocked")
        throw new GeneratedSaleComparisonBlockedError(prepared.reason);
      const source = prepared.provenance;
      if (
        (!("saleQuantity" in input) && source.ruleRevision !== input.expectedRuleRevision) ||
        source.quoteId !== input.quoteId ||
        source.lotId !== input.lotId
      )
        throw new GeneratedComparisonEvidenceConflictError();
      const rule =
        source.ruleId === null
          ? null
          : book.book.rules.find((entry) => entry.rule.id === source.ruleId);
      const lot = book.book.lots.find((entry) => entry.lot.id === source.lotId);
      const quote = book.book.quotes.find((entry) => entry.id === source.quoteId);
      const metadata = book.book.taxLotMetadata.find(
        (entry) => entry.metadata.lotId === source.lotId,
      );
      if ((source.ruleId !== null && !rule) || !lot || !quote || !metadata)
        throw new GeneratedComparisonEvidenceConflictError();
      const estimate = calculateSaleTaxEstimate(prepared);
      const policy = coverage.snapshot?.investmentCoverage ?? null;
      const mortgageChoice = policy
        ? coverage.choices.mortgages.find((entry) => entry.id === policy.mortgageId)
        : undefined;
      const policySelection = policy?.selections.find((entry) => entry.lotId === input.lotId);
      const savedMortgageCoverageEvidence = {
        strategyRevision: coverage.snapshot?.revision ?? null,
        policy,
        mortgage:
          policy && mortgageChoice && coverage.result.provenance.mortgageStatementRevision !== null
            ? {
                id: mortgageChoice.id,
                revision: coverage.result.provenance.mortgageStatementRevision,
                asOfOn: mortgageChoice.asOfOn,
                principal: mortgageChoice.principal,
              }
            : null,
        goalRevision: coverage.result.provenance.goalRevision,
        evaluatedAt: coverage.result.provenance.evaluatedAt,
        saleOn: coverage.result.provenance.saleOn,
        entries: coverage.result.entries,
      };
      return {
        evidence: {
          rule: rule?.rule ?? null,
          lot: lot.lot,
          quote: quote.quote,
          tax: prepared.assumptions,
          taxLotMetadata: metadata.metadata,
          metadataRevision: source.metadataRevision,
          assumptionsRevision: source.assumptionsRevision,
          evaluatedAt: source.evaluatedAt,
          goal: goals.snapshot,
          savedMortgageCoverage: savedMortgageCoverageEvidence,
        },
        result: {
          economics: prepared.economics,
          estimate,
          goalComparison: prepareSaleGoalComparison(
            goals.snapshot,
            estimate,
            policy
              ? {
                  goalId: policy.goalId,
                  mortgagePrincipal: savedMortgageCoverageEvidence.mortgage?.principal ?? null,
                }
              : null,
          ),
          savedMortgageCoverage: {
            status: coverage.result.status,
            reason: coverage.result.reason,
            grossProceeds: coverage.result.grossProceeds,
            fees: coverage.result.fees,
            totalTax: coverage.result.totalTax,
            netProceeds: coverage.result.netProceeds,
            coverage: coverage.result.coverage,
          },
          savedPolicyParticipation: {
            status: !policy ? "unconfigured" : policySelection ? "selected-lot" : "not-selected",
            quantity: policySelection?.quantity ?? null,
            ruleMatches:
              source.ruleId === null
                ? null
                : policySelection?.quantity.kind === "sell-rule"
                  ? policySelection.quantity.ruleId === input.ruleId
                  : null,
          },
        },
      };
    },
  });
}

function coverageEntriesMatchBooks(
  entries: Awaited<
    ReturnType<ReturnType<typeof createSavedInvestmentCoverageService>["getBook"]>
  >["result"]["entries"],
  book: Awaited<ReturnType<ReturnType<typeof createInvestmentService>["getBook"]>>["book"],
  assumptions: Awaited<
    ReturnType<ReturnType<typeof createTaxAssumptionsService>["getBook"]>
  >["assumptions"],
): boolean {
  return entries.every((entry) => {
    const source = entry.provenance;
    if (!source) return true;
    const lot = book.lots.find((candidate) => candidate.lot.id === entry.lotId);
    const quote = book.quotes.find((candidate) => candidate.id === source.quoteId);
    const metadata = book.taxLotMetadata.find(
      (candidate) => candidate.metadata.lotId === entry.lotId,
    );
    const tax = assumptions.find(
      (candidate) => candidate.assumptions.id === source.taxAssumptionsId,
    );
    const rule = source.ruleId
      ? book.rules.find((candidate) => candidate.rule.id === source.ruleId)
      : null;
    return Boolean(
      lot &&
      quote &&
      quote.quote.observedAt === source.quoteObservedAt &&
      metadata &&
      metadata.revision === source.metadataRevision &&
      tax &&
      tax.revision === source.taxAssumptionsRevision &&
      (source.ruleId === null ||
        (rule && rule.revision === source.ruleRevision && rule.rule.lotId === entry.lotId)),
    );
  });
}
