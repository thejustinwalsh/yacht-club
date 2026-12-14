import * as stylex from "@stylexjs/stylex";
import { projectMortgagePaymentBreakdown } from "../domain/src/mortgage-statement";
import type { MoneyDto } from "../domain/src/money";
import type { MortgageStatementEditorValue } from "./mortgage-fields";
import { formatMoneyValue } from "./money-input";
import { tokens } from "./tokens.stylex";

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space2, minWidth: 0 },
  bar: {
    display: "flex",
    height: 10,
    overflow: "hidden",
    borderRadius: tokens.radiusPill,
    backgroundColor: tokens.colorSurfaceSubtle,
  },
  segment: {
    flexShrink: 0,
  },
  principal: { backgroundColor: tokens.colorViolet },
  escrow: { backgroundColor: tokens.colorAccent },
  insurance: { backgroundColor: tokens.colorSuccess },
  other: { backgroundColor: tokens.colorPrimary },
  unassigned: { backgroundColor: tokens.colorBorder },
  rows: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: tokens.space2,
    margin: 0,
    minWidth: 0,
  },
  row: { display: "grid", gap: tokens.space1, minWidth: 0 },
  label: {
    display: "flex",
    alignItems: "center",
    gap: tokens.space2,
    fontFamily: tokens.fontUi,
    fontSize: "0.75rem",
    color: tokens.colorTextMuted,
    overflowWrap: "anywhere",
  },
  dot: { width: 8, height: 8, borderRadius: tokens.radiusPill, flexShrink: 0 },
  value: {
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    fontVariantNumeric: "tabular-nums",
    margin: 0,
    overflowWrap: "anywhere",
  },
  note: {
    margin: 0,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    color: tokens.colorTextMuted,
  },
  mismatch: { color: tokens.colorDanger },
});

const labels = {
  "principal-interest": "Principal & interest",
  escrow: "Escrow",
  insurance: "Mortgage insurance",
  other: "Other charges",
};
const colors = {
  "principal-interest": styles.principal,
  escrow: styles.escrow,
  insurance: styles.insurance,
  other: styles.other,
};

/** Bounded visual ratio only; exact evidence and reconciliation stay in the domain. */
function width(minor: string, total: string) {
  return `${Number((BigInt(minor) * 1_000_000n) / BigInt(total)) / 10_000}%`;
}

export function MortgageStatementPaymentSummary({
  currency,
  value,
}: {
  currency: string;
  value: MortgageStatementEditorValue;
}) {
  const money = (minor: string | null): MoneyDto | null =>
    minor === null ? null : { currency, minor };
  const breakdown = projectMortgagePaymentBreakdown(currency, {
    monthlyPrincipalAndInterest: money(value.monthlyPrincipalAndInterestMinor),
    monthlyEscrow: money(value.monthlyEscrowMinor),
    monthlyMortgageInsurance: money(value.monthlyMortgageInsuranceMinor),
    monthlyOtherCharges: money(value.monthlyOtherChargesMinor),
    totalMonthlyPayment: money(value.totalMonthlyPaymentMinor),
  });
  const invalid = breakdown.status === "mismatch" || breakdown.status === "invalid-principal";
  const total = breakdown.total;
  if (total === null && breakdown.components.every((item) => item.amount === null)) return null;
  const showBar = !invalid && total !== null && BigInt(total.minor) > 0n;
  const note =
    breakdown.status === "matched"
      ? "Components match total payment."
      : breakdown.status === "mismatch"
        ? "Components differ from total payment. Review the amounts."
        : breakdown.status === "invalid-principal"
          ? "Principal & interest must be greater than zero."
          : breakdown.status === "unknown-total"
            ? "Enter the total payment to compare its components."
            : "Some components are unknown. Unassigned is not an estimate.";
  return (
    <div
      {...stylex.props(styles.root)}
      role="group"
      aria-label="Payment breakdown"
      data-payment-status={breakdown.status}
    >
      {showBar && total ? (
        <div {...stylex.props(styles.bar)} aria-hidden="true">
          {breakdown.components
            .filter((item) => item.amount !== null && item.amount.minor !== "0")
            .map((item) =>
              item.amount ? (
                <span
                  key={item.key}
                  {...stylex.props(styles.segment, colors[item.key])}
                  style={{ width: width(item.amount.minor, total.minor) }}
                />
              ) : null,
            )}
          {breakdown.unassigned && breakdown.unassigned.minor !== "0" ? (
            <span
              {...stylex.props(styles.segment, styles.unassigned)}
              style={{ width: width(breakdown.unassigned.minor, total.minor) }}
            />
          ) : null}
        </div>
      ) : null}
      <dl {...stylex.props(styles.rows)}>
        {breakdown.components
          .filter((item) => item.amount?.minor !== "0")
          .map((item) => (
            <div key={item.key} {...stylex.props(styles.row)}>
              <dt {...stylex.props(styles.label)}>
                <span {...stylex.props(styles.dot, colors[item.key])} aria-hidden="true" />
                {labels[item.key]}
              </dt>
              <dd {...stylex.props(styles.value)}>
                {item.amount ? formatMoneyValue(item.amount) : "Unknown"}
              </dd>
            </div>
          ))}
        {breakdown.unassigned && breakdown.unassigned.minor !== "0" ? (
          <div {...stylex.props(styles.row)}>
            <dt {...stylex.props(styles.label)}>
              <span {...stylex.props(styles.dot, styles.unassigned)} aria-hidden="true" />
              Unassigned
            </dt>
            <dd {...stylex.props(styles.value)}>{formatMoneyValue(breakdown.unassigned)}</dd>
          </div>
        ) : null}
      </dl>
      <p {...stylex.props(styles.note, invalid && styles.mismatch)}>{note}</p>
    </div>
  );
}
