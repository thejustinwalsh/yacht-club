import { isCalendarDate } from "./schedules.ts";

export interface HoldingPeriodEvidence {
  readonly eligibleLongTermOn: string;
  readonly policyId: string;
  readonly policyRevision: number;
  readonly sourceEvidenceId: string;
}

export type HoldingPeriodResult =
  | { readonly status: "unknown"; readonly reason: "missing-policy-evidence" }
  | {
      readonly status: "short-term" | "long-term";
      readonly daysUntilLongTerm: number;
      readonly approaching: boolean;
      readonly evidence: HoldingPeriodEvidence;
    };

/**
 * Displays an eligibility date established by a supported tax policy. It does
 * not infer tax treatment from acquisition dates or recommend delaying a sale.
 * Dates are household calendar dates, independent of the browser timezone.
 */
export function evaluateHoldingPeriod(input: {
  readonly asOfOn: string;
  readonly evidence: HoldingPeriodEvidence | null;
  readonly noticeDays: number;
}): HoldingPeriodResult {
  if (!isCalendarDate(input.asOfOn)) throw new RangeError("As-of date must be a real calendar date.");
  if (!Number.isSafeInteger(input.noticeDays) || input.noticeDays < 0) {
    throw new RangeError("Notice window must be a nonnegative integer.");
  }
  const evidence = input.evidence;
  if (evidence === null) return { status: "unknown", reason: "missing-policy-evidence" };
  if (!isCalendarDate(evidence.eligibleLongTermOn)) throw new RangeError("Eligibility date must be a real calendar date.");
  for (const id of [evidence.policyId, evidence.sourceEvidenceId]) {
    if (typeof id !== "string" || id.trim().length === 0 || id.length > 128) {
      throw new RangeError("Holding-period evidence needs bounded source and policy identifiers.");
    }
  }
  if (!Number.isSafeInteger(evidence.policyRevision) || evidence.policyRevision < 1) {
    throw new RangeError("Policy revision must be a positive integer.");
  }
  const days = Math.round((Date.parse(`${evidence.eligibleLongTermOn}T00:00:00Z`) - Date.parse(`${input.asOfOn}T00:00:00Z`)) / 86_400_000);
  return {
    status: days > 0 ? "short-term" : "long-term",
    daysUntilLongTerm: Math.max(0, days),
    approaching: days > 0 && days <= input.noticeDays,
    evidence: { ...evidence },
  };
}
