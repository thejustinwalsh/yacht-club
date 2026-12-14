import { formatMoneyValue } from "../ui/money-input.ts";
import type { MonthEndReviewRecord } from "../storage/month-end-reviews.ts";

export type SavedMonthEndReviewFact = Readonly<{
  title: string;
  message: string;
  status: "missing" | "unavailable" | "ready";
  source: Readonly<{
    kind: "saved-month-end-review";
    month: string | null;
    revision: number | null;
    createdAt: string | null;
    evidence: readonly Readonly<{
      category: string;
      sourceId: string;
      revision: number;
      provenance: string;
    }>[];
    coverage: Readonly<Record<string, "complete" | "incomplete">> | null;
    reconciliationFlags: readonly Readonly<{ id: string; resolved: boolean }>[];
    unavailableReasons: readonly string[];
  }>;
}>;

/** Narrates a saved owner-submitted month-end proposal and its evidence provenance. */
export function answerSavedMonthEndReview(
  record: MonthEndReviewRecord | null,
): SavedMonthEndReviewFact {
  if (record === null) {
    return {
      title: "Month-end review",
      message: "No saved month-end review is available.",
      status: "missing",
      source: emptySource(),
    };
  }

  const { evidence } = record.input;
  const source = {
    kind: "saved-month-end-review" as const,
    month: record.month,
    revision: record.revision,
    createdAt: record.createdAt,
    evidence: [
      { category: "cash accounts", ...evidence.references.cashAccounts },
      { category: "obligations", ...evidence.references.obligations },
      { category: "reserves", ...evidence.references.reserves },
      { category: "earmarks", ...evidence.references.earmarks },
      ...record.input.goals.map((goal) => ({ category: `goal ${goal.id}`, ...goal.reference })),
    ],
    coverage: evidence.coverage,
    reconciliationFlags: evidence.reconciliationFlags,
    unavailableReasons: record.result.status === "unavailable" ? record.result.reasons : [],
  };
  const title = `Month-end review for ${record.month}`;

  if (record.result.status === "unavailable") {
    return {
      title,
      message: capWords(
        `The saved owner-reconciled review is unavailable: ${record.result.reasons.map(reasonText).join("; ")}. No surplus proposal is available.`,
      ),
      status: "unavailable",
      source,
    };
  }

  const result = record.result;
  const allocations = result.allocations.map(
    (allocation) =>
      `${formatMoneyValue(allocation.amount)} proposed for ${record.input.goals.find((goal) => goal.id === allocation.goalId)?.label ?? "a configured goal"}`,
  );
  const allocationText = allocations.length ? allocations.join("; ") : "no goal allocations";
  return {
    title,
    message: capWords(
      `Saved owner-reconciled proposal for ${result.month}, closing ${result.closingOn}: cash ${formatMoneyValue(result.closingCash)}, protected ${formatMoneyValue(result.protected.total)}, surplus ${formatMoneyValue(result.surplus)}. ${allocationText}. Remainder ${formatMoneyValue(result.remainder)}. These are proposed allocations, not completed transfers.`,
    ),
    status: "ready",
    source,
  };
}

function emptySource(): SavedMonthEndReviewFact["source"] {
  return {
    kind: "saved-month-end-review",
    month: null,
    revision: null,
    createdAt: null,
    evidence: [],
    coverage: null,
    reconciliationFlags: [],
    unavailableReasons: [],
  };
}

function reasonText(reason: string): string {
  const descriptions: Record<string, string> = {
    "cash-accounts-incomplete": "cash-account coverage is incomplete",
    "obligations-incomplete": "obligation coverage is incomplete",
    "reserves-incomplete": "reserve coverage is incomplete",
    "earmarks-incomplete": "earmark coverage is incomplete",
    "ambiguous-goal-priority": "goal priorities do not determine an unambiguous allocation",
  };
  if (reason.startsWith("unresolved-reconciliation:")) {
    return `reconciliation item ${reason.slice("unresolved-reconciliation:".length)} is unresolved`;
  }
  return descriptions[reason] ?? reason;
}

function capWords(message: string): string {
  const words = message.trim().split(/\s+/);
  if (words.length <= 100) return message;
  return `${words.slice(0, 97).join(" ")}…`;
}
