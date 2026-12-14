import { formatMoneyValue } from "../ui/money-input.ts";
import type { SavedInvestmentCoverageBook } from "../server/saved-investment-coverage-service.ts";

export type InvestmentCoverageFactsAnswer = Readonly<{
  text: string;
  source: Readonly<{
    kind: "saved-investment-coverage";
    strategyRevision: number | null;
    mortgageStatementRevision: number | null;
    goalRevision: number | null;
    evaluatedAt: string | null;
    saleOn: string | null;
    quoteObservations: readonly Readonly<{
      observedAt: string;
      metadataRevision: number;
      taxAssumptionsRevision: number;
      ruleRevision: number | null;
    }>[];
  }>;
}>;

/** Narrates only the saved aggregate estimate and its revision/freshness evidence. */
export function answerInvestmentCoverageFact(
  book: SavedInvestmentCoverageBook | null,
  now: Date = new Date(),
): InvestmentCoverageFactsAnswer {
  if (book === null) {
    return {
      text: "Saved investment coverage is unavailable because no saved coverage snapshot was provided.",
      source: source(null),
    };
  }

  const result = book.result;
  const revisions = source(book);
  if (result.status === "unconfigured") {
    return {
      text: "Investment coverage is not configured yet, so I cannot estimate how selected investments could cover the current mortgage or protected reserve.",
      source: revisions,
    };
  }

  if (result.status === "estimated" && !isCurrent(book.expiresAt, now)) {
    return {
      text: "The saved investment-coverage estimate has expired, so its proceeds and remaining amounts are no longer current. Refresh the saved coverage evidence to see an updated estimate.",
      source: revisions,
    };
  }

  if (result.status === "unavailable" || result.coverage === null) {
    const principal = result.mortgagePrincipal
      ? ` The saved mortgage principal is ${formatMoneyValue(result.mortgagePrincipal)}.`
      : " The current mortgage principal is unknown.";
    const staleQuote = result.entries.some((entry) => entry.reason === "quote-stale");
    const explanation = staleQuote
      ? " At least one selected holding has stale quote evidence."
      : result.reason === "selected-evidence-incomplete"
        ? " Selected holding, tax, or goal evidence is incomplete."
        : " Required mortgage, goal, reserve, or selected-holding evidence is unavailable.";
    return {
      text: `A current investment-coverage estimate is unavailable.${principal}${explanation}`,
      source: revisions,
    };
  }

  const coverage = result.coverage;
  const mortgage = result.mortgagePrincipal;
  const proceeds = result.netProceeds;
  const reserveAllocated = coverage.allocatedToReserve;
  const reserveRemaining = coverage.remainingReserveShortfall;
  const goalAllocated = coverage.allocatedToGoal;
  const goalRemaining = coverage.remainingGoalShortfall;
  if (
    mortgage === null ||
    proceeds === null ||
    reserveAllocated === null ||
    reserveRemaining === null ||
    goalAllocated === null ||
    goalRemaining === null
  ) {
    return {
      text: "The saved investment-coverage estimate is incomplete; its mortgage, reserve, or remaining amount cannot be stated reliably.",
      source: revisions,
    };
  }

  const timestamps = [
    ...new Set(revisions.quoteObservations.map((entry) => entry.observedAt)),
  ].sort();
  const quoteFreshness = timestamps.length
    ? ` Price observed ${timestamps.length === 1 ? formatTimestamp(timestamps[0]!) : `${formatTimestamp(timestamps[0]!)} to ${formatTimestamp(timestamps[timestamps.length - 1]!)}`}.`
    : " Quote observation time is unavailable.";
  const reserveStatus =
    BigInt(reserveRemaining.minor) === 0n
      ? ""
      : `, with ${formatMoneyValue(reserveRemaining)} of protected reserve still unfunded`;
  const remainingGoal =
    BigInt(goalRemaining.minor) === 0n
      ? "fully covering the mortgage goal"
      : `leaving ${formatMoneyValue(goalRemaining)} of mortgage goal shortfall`;
  return {
    text: `Your saved estimate shows selected investments could cover ${formatMoneyValue(goalAllocated)} of the mortgage after tax and fees, after setting aside ${formatMoneyValue(reserveAllocated)} for the protected reserve${reserveStatus}, ${remainingGoal}. Current mortgage principal is ${formatMoneyValue(mortgage)}; eligible net proceeds are ${formatMoneyValue(proceeds)}. ${quoteFreshness.trim()}`,
    source: revisions,
  };
}

function formatTimestamp(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "an unavailable time";
  return `${new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(timestamp)} UTC`;
}

function isCurrent(expiresAt: string | null, now: Date): boolean {
  if (expiresAt === null || !Number.isFinite(now.getTime())) return false;
  const expiry = Date.parse(expiresAt);
  return Number.isFinite(expiry) && expiry > now.getTime();
}

function source(book: SavedInvestmentCoverageBook | null): InvestmentCoverageFactsAnswer["source"] {
  const provenance = book?.result.provenance;
  return {
    kind: "saved-investment-coverage",
    strategyRevision: provenance?.strategyRevision ?? null,
    mortgageStatementRevision: provenance?.mortgageStatementRevision ?? null,
    goalRevision: provenance?.goalRevision ?? null,
    evaluatedAt: provenance?.evaluatedAt ?? null,
    saleOn: provenance?.saleOn ?? null,
    quoteObservations: (book?.result.entries ?? []).flatMap((entry) =>
      entry.status === "estimated" && entry.provenance
        ? [
            {
              observedAt: entry.provenance.quoteObservedAt,
              metadataRevision: entry.provenance.metadataRevision,
              taxAssumptionsRevision: entry.provenance.taxAssumptionsRevision,
              ruleRevision: entry.provenance.ruleRevision,
            },
          ]
        : [],
    ),
  };
}
