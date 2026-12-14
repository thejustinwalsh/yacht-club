import type { LedgerSourceTransactionDto } from "./ledger-reconciliation.ts";

/** A corrected payment needs explicit review before its old bill assignment can be reused. */
export class CorrectedAttributionReviewRequiredError extends Error {
  override name = "CorrectedAttributionReviewRequiredError";
  constructor() {
    super("Review bill assignments for corrected payments before using current spending totals.");
  }
}

export function correctedAttributionSourceIds(
  sources: readonly LedgerSourceTransactionDto[],
  attributions: readonly { sourceId: string; splits: readonly unknown[] }[],
): ReadonlySet<string> {
  const replaced = new Set(
    sources.flatMap((source) =>
      source.status === "posted" && source.supersedesSourceId ? [source.supersedesSourceId] : [],
    ),
  );
  return new Set(
    attributions
      .filter((item) => item.splits.length > 0 && replaced.has(item.sourceId))
      .map((item) => item.sourceId),
  );
}
