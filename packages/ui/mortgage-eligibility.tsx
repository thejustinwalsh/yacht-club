import * as stylex from "@stylexjs/stylex";
import type {
  MortgageEligibilityAssessment,
  MortgageEligibilityBlocker,
} from "../domain/src/mortgage-eligibility";
import { Stack } from "./layout";
import { Status } from "./status";
import { tokens } from "./tokens.stylex";

const explanations: Record<MortgageEligibilityBlocker, string> = {
  "terms-missing": "Add the loan terms from your agreement or servicer.",
  "terms-statement-revision-stale":
    "Review the loan terms against the current statement.",
  "terms-statement-mortgage-mismatch":
    "The terms and statement identify different loans.",
  "terms-statement-account-mismatch":
    "The terms and statement identify different accounts.",
  "terms-statement-currency-mismatch":
    "The terms and statement use different currencies.",
  "terms-effective-after-household-as-of":
    "The loan terms have a future effective date.",
  "statement-after-household-as-of": "The statement date is in the future.",
  "rate-type-not-fixed":
    "A confirmed fixed interest rate is required for this comparison.",
  "amortization-not-fully-amortizing":
    "A confirmed fully amortizing loan is required for this comparison.",
  "payment-frequency-not-monthly":
    "A confirmed monthly payment schedule is required for this comparison.",
  "interest-convention-not-monthly-note-rate":
    "Confirm that interest uses the monthly note rate. Other interest methods need a different calculation.",
  "servicing-status-not-current":
    "The loan must be confirmed current, without forbearance or modification, for this comparison.",
  "original-principal-unknown":
    "Enter the original principal from the loan agreement.",
  "original-term-months-unknown": "Enter the original term in months.",
  "first-contractual-payment-date-unknown":
    "Enter the first contractual payment date.",
  "terms-note-rate-unknown": "Enter the loan agreement’s note interest rate.",
  "terms-monthly-principal-and-interest-unknown":
    "Enter the contractual principal and interest payment.",
  "statement-monthly-principal-and-interest-unknown":
    "Enter the statement’s principal and interest payment.",
  "note-rate-mismatch":
    "The loan terms and statement show different note interest rates.",
  "monthly-principal-and-interest-mismatch":
    "The loan terms and statement show different principal and interest payments.",
  "prepayment-penalty-unknown":
    "Check whether the loan has a prepayment penalty.",
  "prepayment-penalty-known-not-modeled":
    "This comparison cannot yet include the loan’s prepayment penalty.",
  "extra-principal-application-unknown":
    "Confirm how the servicer applies extra principal payments.",
};

const styles = stylex.create({
  details: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    lineHeight: 1.5,
  },
  summary: {
    cursor: "pointer",
    minHeight: 44,
    paddingBlock: tokens.space3,
    ":focus-visible": {
      outline: `2px solid ${tokens.colorFocus}`,
      outlineOffset: 3,
    },
  },
  list: {
    margin: 0,
    paddingInlineStart: tokens.space5,
    display: "grid",
    gap: tokens.space2,
  },
  note: {
    margin: 0,
    color: tokens.colorTextMuted,
    fontSize: "0.875rem",
    lineHeight: 1.5,
  },
});

/** A disclosure of server-assessed evidence, never client permission to project. */
export function MortgageEligibility({
  assessment,
}: {
  assessment: MortgageEligibilityAssessment | null;
}) {
  if (!assessment)
    return (
      <p {...stylex.props(styles.note)}>
        Save a household time zone before checking loan evidence.
      </p>
    );
  if (assessment.status === "requires-reconciliation")
    return (
      <Stack gap="sm" align="start">
        <Status tone="info">Balance reconciliation needed</Status>
        <p {...stylex.props(styles.note)}>
          The loan facts are complete. The statement balance still needs to be
          checked against the payment schedule before showing a payoff
          comparison.
        </p>
      </Stack>
    );
  return (
    <details {...stylex.props(styles.details)}>
      <summary {...stylex.props(styles.summary)}>
        Payoff comparison unavailable · {assessment.blockers.length}{" "}
        {assessment.blockers.length === 1 ? "item" : "items"} to review
      </summary>
      <ul {...stylex.props(styles.list)}>
        {assessment.blockers.map((blocker) => (
          <li key={blocker}>{explanations[blocker]}</li>
        ))}
      </ul>
    </details>
  );
}
