import { evaluateHoldingPeriod } from "../domain/src/holding-period.ts";
import { calculateGoalCoverage, type GoalPolicySnapshotDto } from "../domain/src/goal-policy.ts";
import {
  calculateLotSaleEconomics,
  type LotSaleEconomicsDto,
} from "../domain/src/lot-sale-economics.ts";
import {
  calculateSaleTaxEstimate,
  type SaleTaxEstimateResult,
} from "../domain/src/sale-tax-estimate.ts";
import {
  summarizeInvestmentLot,
  type FixedQuantityDto,
  type InvestmentQuoteObservationDto,
} from "../domain/src/investment-rules.ts";
import type { MoneyDto } from "../domain/src/money.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import type { StoredTaxAssumptions } from "../storage/index.ts";
import type { HouseholdInvestmentBook } from "./investment-service.ts";
import type { HouseholdMortgageBook } from "./mortgage-service.ts";
import { isCalendarDate } from "../domain/src/schedules.ts";

export type SavedInvestmentCoverageEntry = Readonly<{
  lotId: string;
  status: "excluded" | "unavailable" | "estimated";
  reason?: string;
  quantity: FixedQuantityDto | null;
  economics: LotSaleEconomicsDto | null;
  tax: SaleTaxEstimateResult | null;
  provenance: Readonly<{
    quoteId: string;
    quoteObservedAt: string;
    metadataRevision: number;
    taxAssumptionsId: string;
    taxAssumptionsRevision: number;
    ruleId: string | null;
    ruleRevision: number | null;
  }> | null;
}>;

export type SavedInvestmentCoverageResult = Readonly<{
  status: "unconfigured" | "unavailable" | "estimated";
  reason: string | null;
  mortgagePrincipal: MoneyDto | null;
  grossProceeds: MoneyDto | null;
  fees: MoneyDto | null;
  totalTax: MoneyDto | null;
  netProceeds: MoneyDto | null;
  coverage: import("../domain/src/sale-goal-coverage.ts").SaleGoalCoverageDto | null;
  entries: readonly SavedInvestmentCoverageEntry[];
  provenance: Readonly<{
    strategyRevision: number | null;
    mortgageStatementRevision: number | null;
    goalRevision: number | null;
    evaluatedAt: string | null;
    saleOn: string | null;
  }>;
}>;

/** Pure composition of explicitly selected lots into the current mortgage goal. */
export function evaluateSavedInvestmentCoverage(input: {
  strategy: HouseholdStrategy | null;
  mortgages: HouseholdMortgageBook;
  investments: HouseholdInvestmentBook;
  assumptions: readonly StoredTaxAssumptions[];
  goals: GoalPolicySnapshotDto | null;
}): SavedInvestmentCoverageResult {
  const policy = input.strategy?.investmentCoverage;
  const saleOn = utcDate(input.investments.evaluatedAt);
  const base: SavedInvestmentCoverageResult["provenance"] = {
    strategyRevision: input.strategy?.revision ?? null,
    mortgageStatementRevision: null,
    goalRevision: input.goals?.revision ?? null,
    evaluatedAt: input.investments.evaluatedAt,
    saleOn,
  };
  if (!policy) return result("unconfigured", "coverage-policy-unconfigured", null, [], base);
  if (policy.selections.length === 0)
    return result("unavailable", "coverage-selections-empty", null, [], base);
  if (new Set(policy.selections.map((entry) => entry.lotId)).size !== policy.selections.length)
    return result("unavailable", "duplicate-lot-selection", null, [], base);
  if (
    input.strategy?.householdId !== input.mortgages.householdId ||
    input.strategy?.householdId !== input.investments.householdId ||
    (input.goals && input.goals.householdId !== input.investments.householdId)
  )
    return result("unavailable", "household-mismatch", null, [], base);
  const statements = input.mortgages.statements.filter(
    (entry) => entry.statement.id === policy.mortgageId,
  );
  if (statements.length !== 1)
    return result("unavailable", "mortgage-statement-unavailable", null, [], base);
  const statement = statements[0]!;
  const provenance = { ...base, mortgageStatementRevision: statement.revision };
  if (scopeMismatch(statement, input.investments.householdId))
    return result(
      "unavailable",
      "household-mismatch",
      statement.statement.principal,
      [],
      provenance,
    );
  if (!saleOn)
    return result(
      "unavailable",
      "evaluation-date-invalid",
      statement.statement.principal,
      [],
      provenance,
    );
  if (statement.statement.asOfOn > saleOn)
    return result(
      "unavailable",
      "mortgage-statement-in-future",
      statement.statement.principal,
      [],
      provenance,
    );
  if (statement.statement.principal.currency !== input.strategy!.currency)
    return result(
      "unavailable",
      "mortgage-currency-mismatch",
      statement.statement.principal,
      [],
      provenance,
    );
  if (!input.goals || !input.goals.goals.some((goal) => goal.id === policy.goalId))
    return result("unavailable", "goal-unavailable", statement.statement.principal, [], provenance);
  const selectedGoal = input.goals.goals.find((goal) => goal.id === policy.goalId)!;
  if (selectedGoal.target.currency !== statement.statement.principal.currency)
    return result(
      "unavailable",
      "goal-currency-mismatch",
      statement.statement.principal,
      [],
      provenance,
    );
  if (
    input.goals.coverageInputs.some(
      (entry) =>
        entry.goalId === policy.goalId &&
        [entry.alreadyAllocatedToGoal, entry.protectedReserveShortfall].some(
          (amount) => amount !== null && amount.currency !== statement.statement.principal.currency,
        ),
    )
  )
    return result(
      "unavailable",
      "goal-currency-mismatch",
      statement.statement.principal,
      [],
      provenance,
    );

  const entries: SavedInvestmentCoverageEntry[] = [];
  for (const selected of policy.selections) {
    const matches = input.investments.book.lots.filter((entry) => entry.lot.id === selected.lotId);
    if (matches.length !== 1) {
      entries.push(empty(selected.lotId, "unavailable", "lot-unavailable"));
      continue;
    }
    const lot = matches[0]!.lot;
    if (scopeMismatch(matches[0], input.investments.householdId)) {
      entries.push(empty(selected.lotId, "unavailable", "household-mismatch"));
      continue;
    }
    let quantity: FixedQuantityDto;
    let ruleId: string | null = null;
    let ruleRevision: number | null = null;
    let quoteId: string | null = null;
    if (selected.quantity.kind === "full-lot") {
      quantity = lot.quantity;
    } else if (selected.quantity.kind === "sell-rule") {
      ruleId = selected.quantity.ruleId;
      const rules = input.investments.ruleEvaluations.filter(
        (entry) => entry.rule.rule.id === ruleId,
      );
      if (rules.length !== 1 || rules[0]!.rule.rule.lotId !== lot.id) {
        entries.push(empty(lot.id, "unavailable", "sell-rule-unavailable"));
        continue;
      }
      const evaluated = rules[0]!;
      ruleRevision = evaluated.rule.revision;
      if (evaluated.evaluation.status === "not-met" && evaluated.evaluation.freshness === "fresh") {
        entries.push(empty(lot.id, "excluded", "sell-rule-not-met"));
        continue;
      }
      if (
        evaluated.evaluation.status !== "met" ||
        evaluated.evaluation.freshness !== "fresh" ||
        !evaluated.evaluation.proposal ||
        !evaluated.quoteId
      ) {
        entries.push(
          empty(
            lot.id,
            "unavailable",
            evaluated.evaluation.freshness === "stale" ? "quote-stale" : "sell-rule-unavailable",
          ),
        );
        continue;
      }
      quantity = evaluated.evaluation.proposal.quantity;
      quoteId = evaluated.quoteId;
    } else {
      entries.push(empty(lot.id, "unavailable", "quantity-policy-invalid"));
      continue;
    }
    const quote = quoteId
      ? (input.investments.book.quotes.find((entry) => entry.id === quoteId) ?? null)
      : currentQuote(input.investments, lot.id);
    if (!quote) {
      entries.push(empty(lot.id, "unavailable", "quote-unavailable"));
      continue;
    }
    let fresh = false;
    try {
      fresh =
        summarizeInvestmentLot({
          lot,
          quote: quote.quote,
          evaluatedAt: input.investments.evaluatedAt,
          maxAgeSeconds: input.investments.maxQuoteAgeSeconds,
        }).freshness === "fresh";
    } catch {
      /* malformed evidence remains unavailable */
    }
    if (!fresh) {
      entries.push(empty(lot.id, "unavailable", "quote-stale"));
      continue;
    }
    if (quote.quote.unitPrice.currency !== statement.statement.principal.currency) {
      entries.push(empty(lot.id, "unavailable", "currency-mismatch"));
      continue;
    }
    const metadataMatches = input.investments.book.taxLotMetadata.filter(
      (entry) => entry.metadata.lotId === lot.id,
    );
    if (metadataMatches.length !== 1) {
      entries.push(
        empty(
          lot.id,
          "unavailable",
          metadataMatches.length ? "metadata-ambiguous" : "metadata-missing",
        ),
      );
      continue;
    }
    const metadata = metadataMatches[0]!;
    if (scopeMismatch(metadata, input.investments.householdId)) {
      entries.push(empty(lot.id, "unavailable", "household-mismatch"));
      continue;
    }
    const profile = metadata.metadata.assetTaxProfile;
    if (profile === "unknown" || !metadata.metadata.adjustedCostBasis) {
      entries.push(
        empty(
          lot.id,
          "unavailable",
          profile === "unknown" ? "unknown-asset-tax-profile" : "missing-basis",
        ),
      );
      continue;
    }
    const selectedAssumptions = input.assumptions.filter(
      (entry) =>
        entry.householdId === input.investments.householdId &&
        entry.assumptions.id === selected.taxAssumptionsId,
    );
    if (selectedAssumptions.length !== 1) {
      entries.push(
        empty(
          lot.id,
          "unavailable",
          selectedAssumptions.length ? "tax-assumptions-ambiguous" : "tax-assumptions-unavailable",
        ),
      );
      continue;
    }
    const stored = selectedAssumptions[0]!;
    if (
      stored.assumptions.status !== "approved" ||
      stored.assumptions.assetTaxProfile !== profile ||
      !stored.assumptions.accountIds.includes(metadata.metadata.accountId) ||
      saleOn < stored.assumptions.effectiveFrom ||
      (stored.assumptions.effectiveThrough !== null && saleOn > stored.assumptions.effectiveThrough)
    ) {
      entries.push(empty(lot.id, "unavailable", "tax-assumptions-mismatch"));
      continue;
    }
    if (lot.acquiredOn > saleOn) {
      entries.push(empty(lot.id, "unavailable", "sale-before-acquisition"));
      continue;
    }
    const holding = metadata.metadata.holdingPeriodEvidence;
    const evidence =
      holding &&
      holding.policyId === stored.assumptions.id &&
      holding.policyRevision === stored.revision &&
      stored.assumptions.sourceEvidence.some(
        (source) =>
          source.id === holding.sourceEvidenceId &&
          source.effectiveFrom <= saleOn &&
          (source.effectiveThrough === null || saleOn <= source.effectiveThrough),
      )
        ? holding
        : null;
    const holdingPeriod = evaluateHoldingPeriod({ asOfOn: saleOn, evidence, noticeDays: 0 }).status;
    let economics: LotSaleEconomicsDto;
    try {
      economics = calculateLotSaleEconomics({
        lotId: lot.id,
        lotQuantity: lot.quantity,
        saleQuantity: quantity,
        basis: metadata.metadata.adjustedCostBasis,
        unitPrice: quote.quote.unitPrice,
        fees: selected.fees,
      });
    } catch {
      entries.push(empty(lot.id, "unavailable", "sale-economics-invalid"));
      continue;
    }
    const tax = calculateSaleTaxEstimate({
      economics,
      assumptions: stored.assumptions,
      accountId: metadata.metadata.accountId,
      assetTaxProfile: profile,
      saleOn,
      holdingPeriod,
    });
    if (tax.kind === "blocked") {
      entries.push({
        ...empty(
          lot.id,
          "unavailable",
          tax.reasons.includes("fees-unknown")
            ? "fees-unknown"
            : (tax.reasons[0] ?? "tax-estimate-unavailable"),
        ),
        quantity,
        economics,
        tax,
        provenance: entryProvenance(quote, metadata.revision, stored, ruleId, ruleRevision),
      });
      continue;
    }
    if (BigInt(tax.afterTaxProceeds.minor) < 0n) {
      entries.push({
        ...empty(lot.id, "unavailable", "negative-net-proceeds"),
        quantity,
        economics,
        tax,
        provenance: entryProvenance(quote, metadata.revision, stored, ruleId, ruleRevision),
      });
      continue;
    }
    entries.push({
      lotId: lot.id,
      status: "estimated",
      quantity,
      economics,
      tax,
      provenance: entryProvenance(quote, metadata.revision, stored, ruleId, ruleRevision),
    });
  }
  const active = entries.filter((entry) => entry.status !== "excluded");
  if (active.some((entry) => entry.status !== "estimated"))
    return result(
      "unavailable",
      "selected-evidence-incomplete",
      statement.statement.principal,
      entries,
      provenance,
    );
  const currency = statement.statement.principal.currency;
  const gross = sum(
    active.map((entry) => entry.economics!.grossProceeds),
    currency,
  );
  const fees = sum(
    active.map((entry) => entry.economics!.fees!),
    currency,
  );
  const taxEstimates = active
    .map((entry) => entry.tax)
    .filter(
      (entry): entry is Extract<SaleTaxEstimateResult, { kind: "estimated" }> =>
        entry?.kind === "estimated",
    );
  if (taxEstimates.length !== active.length)
    return result(
      "unavailable",
      "selected-evidence-incomplete",
      statement.statement.principal,
      entries,
      provenance,
    );
  const tax = sum(
    taxEstimates.map((entry) => entry.totalTax),
    currency,
  );
  const net = sum(
    taxEstimates.map((entry) => entry.afterTaxProceeds),
    currency,
  );
  const goal = input.goals.goals.find((entry) => entry.id === policy.goalId)!;
  const snapshot = {
    ...input.goals,
    goals: input.goals.goals.map((entry) =>
      entry.id === policy.goalId ? { ...entry, target: statement.statement.principal } : entry,
    ),
  };
  const goalCoverage = calculateGoalCoverage(snapshot, goal.id, net);
  if (goalCoverage.status !== "ready")
    return {
      ...result(
        "unavailable",
        "goal-evidence-unavailable",
        statement.statement.principal,
        entries,
        provenance,
      ),
      grossProceeds: gross,
      fees,
      totalTax: tax,
      netProceeds: net,
    };
  return {
    ...result("estimated", null, statement.statement.principal, entries, provenance),
    grossProceeds: gross,
    fees,
    totalTax: tax,
    netProceeds: net,
    coverage: goalCoverage.coverage,
  };
}

function currentQuote(
  book: HouseholdInvestmentBook,
  lotId: string,
): InvestmentQuoteObservationDto | null {
  const summaries = book.lotSummaries.filter((entry) => entry.lot.lot.id === lotId);
  if (summaries.length !== 1 || !summaries[0]!.quoteId) return null;
  return book.book.quotes.find((entry) => entry.id === summaries[0]!.quoteId) ?? null;
}
function entryProvenance(
  quote: InvestmentQuoteObservationDto,
  metadataRevision: number,
  assumptions: StoredTaxAssumptions,
  ruleId: string | null,
  ruleRevision: number | null,
) {
  return {
    quoteId: quote.id,
    quoteObservedAt: quote.quote.observedAt,
    metadataRevision,
    taxAssumptionsId: assumptions.assumptions.id,
    taxAssumptionsRevision: assumptions.revision,
    ruleId,
    ruleRevision,
  };
}
function empty(
  lotId: string,
  status: "excluded" | "unavailable",
  reason: string,
): SavedInvestmentCoverageEntry {
  return { lotId, status, reason, quantity: null, economics: null, tax: null, provenance: null };
}
function result(
  status: SavedInvestmentCoverageResult["status"],
  reason: string | null,
  principal: MoneyDto | null,
  entries: readonly SavedInvestmentCoverageEntry[],
  provenance: SavedInvestmentCoverageResult["provenance"],
): SavedInvestmentCoverageResult {
  return {
    status,
    reason,
    mortgagePrincipal: principal,
    grossProceeds: null,
    fees: null,
    totalTax: null,
    netProceeds: null,
    coverage: null,
    entries,
    provenance,
  };
}
function sum(values: readonly MoneyDto[], currency: string): MoneyDto {
  return {
    currency,
    minor: values.reduce((total, value) => total + BigInt(value.minor), 0n).toString(),
  };
}
function utcDate(value: string): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value))
    return null;
  const date = value.slice(0, 10);
  return isCalendarDate(date) ? date : null;
}
function scopeMismatch(value: object, householdId: string): boolean {
  return "householdId" in value && value.householdId !== householdId;
}
