import * as stylex from "@stylexjs/stylex";
import type { MortgageReconciliationResult } from "../domain/src/mortgage-reconciliation";
import { Stack } from "./layout";
import { ReviewRow } from "./setup";
import { Status } from "./status";
import { formatMoneyValue } from "./money-input";
import { tokens } from "./tokens.stylex";

const styles = stylex.create({
  summary: {
    cursor: "pointer",
    minHeight: 44,
    paddingBlock: tokens.space3,
    fontSize: "0.875rem",
  },
  rows: { listStyle: "none", padding: 0, margin: 0 },
  note: {
    margin: 0,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    lineHeight: 1.5,
    color: tokens.colorTextMuted,
  },
});

export function MortgageBalanceComparison({
  comparison,
}: {
  comparison: MortgageReconciliationResult;
}) {
  if (comparison.status === "unavailable") {
    const reason = comparison.reason;
    if (reason.kind === "eligibility") return null;
    const explanation =
      reason.kind === "unsupported-original-schedule"
        ? reason.scheduleStatus === "non-amortizing"
          ? "The contractual payment does not reduce principal under the saved interest rate. Check the loan terms."
          : "The saved payment does not repay the loan within the original term. Check the payment and term against your agreement."
        : reason.kind === "next-payment-outside-schedule"
          ? "The next payment date is outside the original schedule. Check the first payment date, term and current statement."
          : reason.kind === "statement-cutoff-outside-payment-period"
            ? "The statement date does not fall between the previous scheduled payment and the next payment. Review the statement dates."
            : "The loan schedule extends beyond the supported calendar. Check the dates and term.";
    return (
      <Stack gap="sm" align="start">
        <Status tone="warning">Schedule needs review</Status>
        <p {...stylex.props(styles.note)}>{explanation}</p>
      </Stack>
    );
  }
  const matched = comparison.status === "matches-contractual-schedule";
  return (
    <Stack gap="sm">
      <div>
        <Status tone={matched ? "info" : "warning"}>
          {matched
            ? "Matches contractual schedule"
            : "Balance differs from schedule"}
        </Status>
      </div>
      <details open={!matched}>
        <summary {...stylex.props(styles.summary)}>Schedule comparison</summary>
        <ul {...stylex.props(styles.rows)}>
          <ReviewRow
            title="Scheduled principal"
            amount={formatMoneyValue(comparison.expectedPrincipal)}
          />
          <ReviewRow
            title="Statement principal"
            amount={formatMoneyValue(comparison.observedPrincipal)}
          />
          <ReviewRow
            title="Statement minus schedule"
            amount={formatMoneyValue(comparison.difference)}
          />
        </ul>
        <p {...stylex.props(styles.note)}>
          Assumes every scheduled payment was made, with no extra principal.
          This comparison does not verify payment history.
        </p>
        {!matched ? (
          <p {...stylex.props(styles.note)}>
            Review applied payments and any principal adjustments with your
            servicer. Your saved balance has not been changed.
          </p>
        ) : null}
      </details>
    </Stack>
  );
}
