"use client";
import * as stylex from "@stylexjs/stylex";
import type { HouseholdLedgerRecord } from "../../packages/data/src/ledger-client";
import { formatMoneyValue } from "../../packages/ui/money-input";
import type { ProviderAccountBalancesProjection } from "../../packages/storage/provider-account-balances";
import { Timestamp } from "../../packages/ui/timestamp";
import { tokens } from "../../packages/ui/tokens.stylex";

type Account = HouseholdLedgerRecord["accounts"][number];
type Balance = ProviderAccountBalancesProjection["accounts"][number];
type Source = HouseholdLedgerRecord["sources"][number];

const styles = stylex.create({
  row: {
    alignItems: "center",
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "1.25rem minmax(0, 1fr) minmax(7rem, auto)",
    minWidth: 0,
    minHeight: 44,
    listStyle: "none",
    margin: 0,
    padding: 0,
    "@container surface (max-width: 20rem)": {
      gridTemplateColumns: "1.25rem minmax(0, 1fr)",
    },
  },
  item: {
    borderBlockEndColor: tokens.colorBorder,
    borderBlockEndStyle: "solid",
    borderBlockEndWidth: 1,
    minWidth: 0,
    paddingBlock: tokens.space3,
  },
  details: { minWidth: 0 },
  marker: {
    alignItems: "center",
    backgroundColor: tokens.colorSurfaceRaised,
    borderColor: tokens.colorBorderStrong,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    color: tokens.colorAccent,
    display: "inline-flex",
    height: "1.25rem",
    justifyContent: "center",
    width: "1.25rem",
  },
  copy: {
    display: "grid",
    gap: tokens.space1,
    minWidth: 0,
  },
  name: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "0.9375rem",
    fontWeight: 650,
    lineHeight: 1.2,
    margin: 0,
    overflowWrap: "anywhere",
  },
  metadata: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    lineHeight: 1.35,
    margin: 0,
  },
  balance: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "0.875rem",
    fontWeight: 650,
    fontVariantNumeric: "tabular-nums",
  },
  balanceArea: {
    display: "grid",
    gap: tokens.space1,
    justifyItems: "end",
    minWidth: 0,
    textAlign: "end",
    "@container surface (max-width: 20rem)": {
      gridColumn: "2",
      justifyItems: "start",
      textAlign: "start",
    },
  },
  unavailable: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.75rem",
    lineHeight: 1.35,
  },
  disclosureSummary: {
    cursor: "pointer",
    textUnderlineOffset: "0.2em",
    ":focus-visible": {
      outlineColor: tokens.colorFocus,
      outlineOffset: 2,
      outlineStyle: "solid",
      outlineWidth: 2,
    },
  },
  detailList: {
    display: "grid",
    gap: tokens.space1,
    listStyle: "none",
    margin: 0,
    padding: 0,
    paddingBlockStart: tokens.space3,
  },
  detail: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    lineHeight: 1.4,
    overflowWrap: "anywhere",
  },
  warning: { color: tokens.colorWarning },
  lastEntry: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    lineHeight: 1.4,
  },
  summaryHint: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.6875rem",
    lineHeight: 1.2,
    textDecorationLine: "underline",
    textUnderlineOffset: "0.2em",
  },
});

export function AccountSummary({
  account,
  lastEntry,
  balance,
}: Readonly<{
  account: Account;
  lastEntry: Source | null;
  balance: Balance | null;
}>) {
  return (
    <li {...stylex.props(styles.item)}>
      <details {...stylex.props(styles.details)}>
        <summary {...stylex.props(styles.row, styles.disclosureSummary)}>
          <span {...stylex.props(styles.marker)} aria-hidden="true">
            <AccountKindMark kind={account.kind} />
          </span>
          <div {...stylex.props(styles.copy)}>
            <p {...stylex.props(styles.name)}>{account.name}</p>
            <p {...stylex.props(styles.metadata)}>
              {account.kind} · {account.currency}
            </p>
          </div>
          <div {...stylex.props(styles.balanceArea)}>
            {balance?.balance ? (
              <span {...stylex.props(styles.balance)}>{formatMoneyValue(balance.balance)}</span>
            ) : (
              <span {...stylex.props(styles.unavailable)}>Balance unavailable</span>
            )}
            <span
              {...stylex.props(
                styles.summaryHint,
                balance?.balance && balance.reasons.length > 0 && styles.warning,
              )}
            >
              {balance?.balance && balance.reasons.length > 0
                ? balance.freshness === "stale"
                  ? "Older observation · Details"
                  : "Needs review · Details"
                : "Balance details"}
            </span>
          </div>
        </summary>
        <ul {...stylex.props(styles.detailList)}>
          {balance?.availableBalance !== null && balance?.availableBalance !== undefined ? (
            <li {...stylex.props(styles.detail)}>
              Available {formatMoneyValue(balance.availableBalance)}
            </li>
          ) : null}
          {balance?.balanceObservedAt ? (
            <li {...stylex.props(styles.detail)}>
              Observed <Timestamp value={balance.balanceObservedAt} />
            </li>
          ) : null}
          {balance?.receivedAt ? (
            <li {...stylex.props(styles.detail)}>
              Received <Timestamp value={balance.receivedAt} />
            </li>
          ) : null}
          <li {...stylex.props(styles.detail)}>
            {balance ? balanceSource(balance) : "No connected source"}
          </li>
          {balance?.reasons.length ? (
            <li {...stylex.props(styles.detail, styles.warning)}>
              {balance.reasons.map(balanceReason).join(" · ")}
            </li>
          ) : balance ? (
            <li {...stylex.props(styles.detail)}>{balanceFreshness(balance.freshness)}</li>
          ) : (
            <li {...stylex.props(styles.detail)}>No connected balance observation</li>
          )}
          <li {...stylex.props(styles.detail, styles.lastEntry)}>
            {lastEntry ? (
              <>
                Last entry <Timestamp value={lastEntry.postedAt} />
              </>
            ) : (
              "No recorded entry"
            )}
          </li>
        </ul>
      </details>
    </li>
  );
}

function AccountKindMark({ kind }: Readonly<{ kind: Account["kind"] }>) {
  const path =
    kind === "checking"
      ? "M3 6h10M3 9h10M4 12h8"
      : kind === "savings"
        ? "M3 6h10M4 6V4h8v2M4 9h8M4 12h8"
        : kind === "investment"
          ? "M3 12 6.5 8.5 9 10.5 13 5"
          : "M3 5h10v8H3z";
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none">
      <path
        d={path}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.25"
      />
    </svg>
  );
}

function balanceReason(reason: string): string {
  switch (reason) {
    case "stale-observation":
      return "Older observation";
    case "disconnected":
      return "Connection needs attention";
    case "partial-sync":
      return "Incomplete sync";
    case "currency-mismatch":
      return "Currency does not match";
    case "ambiguous-mapping":
      return "Multiple sources mapped here";
    case "missing-observation":
      return "No balance observation";
    case "future-observation":
      return "Observation date is in the future";
    case "invalid-observation":
      return "Provider balance could not be read";
    case "unsupported-currency":
      return "Currency is not supported for provider balances";
    default:
      return "Balance needs review";
  }
}

function balanceSource(balance: Balance): string {
  if (balance.provenance.length === 0) return "No connected source";
  return `${balance.provenance.length} connected ${balance.provenance.length === 1 ? "source" : "sources"} mapped`;
}

function balanceFreshness(freshness: Balance["freshness"]): string {
  switch (freshness) {
    case "fresh":
      return "Current observation";
    case "stale":
      return "Older observation";
    default:
      return "Observation freshness unknown";
  }
}
