import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { Timestamp } from "./timestamp";
import { tokens } from "./tokens.stylex";

const styles = stylex.create({
  row: {
    alignItems: "center",
    borderBlockEndColor: tokens.colorBorder,
    borderBlockEndStyle: "solid",
    borderBlockEndWidth: 1,
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns:
      "minmax(5rem, 0.8fr) minmax(8rem, 1.6fr) minmax(6rem, 1.2fr) minmax(7rem, 1.2fr) minmax(5.5rem, auto)",
    minWidth: 0,
    paddingBlock: tokens.space3,
    "@container surface (max-width: 34rem)": {
      alignItems: "start",
      gridTemplateColumns: "minmax(0, 1fr) auto",
      rowGap: tokens.space2,
    },
  },
  date: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    lineHeight: 1.35,
    overflowWrap: "anywhere",
    "@container surface (max-width: 34rem)": {
      gridColumn: "1 / -1",
      gridRow: "1",
    },
  },
  copy: {
    display: "grid",
    gap: tokens.space1,
    minWidth: 0,
    "@container surface (max-width: 34rem)": {
      gridColumn: "1",
      gridRow: "2",
    },
  },
  title: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "0.9375rem",
    fontWeight: 650,
    lineHeight: 1.2,
    margin: 0,
    overflowWrap: "anywhere",
  },
  source: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    lineHeight: 1.35,
    minWidth: 0,
  },
  account: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.35,
    minWidth: 0,
    overflowWrap: "anywhere",
    "@container surface (max-width: 34rem)": {
      gridColumn: "1 / -1",
      gridRow: "3",
    },
  },
  status: {
    alignItems: "center",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space2,
    minWidth: 0,
    "@container surface (max-width: 34rem)": {
      gridColumn: "1 / -1",
      gridRow: "4",
    },
  },
  amount: {
    color: tokens.colorText,
    fontFamily: tokens.fontMono,
    fontSize: "0.8125rem",
    fontVariantNumeric: "tabular-nums",
    lineHeight: 1.35,
    textAlign: "end",
    whiteSpace: "nowrap",
    "@container surface (max-width: 34rem)": {
      gridColumn: "2",
      gridRow: "2",
    },
  },
});

export function ActivityRow({
  account,
  action,
  amount,
  description,
  postedAt,
  source,
  status,
  title,
}: Readonly<{
  account: ReactNode;
  action?: ReactNode;
  amount: ReactNode;
  description?: ReactNode;
  postedAt: string;
  source?: ReactNode;
  status?: ReactNode;
  title: ReactNode;
}>) {
  return (
    <li {...stylex.props(styles.row)}>
      <span {...stylex.props(styles.date)}>
        <Timestamp value={postedAt} />
      </span>
      <div {...stylex.props(styles.copy)}>
        <p {...stylex.props(styles.title)}>{title}</p>
        {description ? (
          <span {...stylex.props(styles.source)}>{description}</span>
        ) : null}
        {source ? <span {...stylex.props(styles.source)}>{source}</span> : null}
      </div>
      <span {...stylex.props(styles.account)}>{account}</span>
      <div {...stylex.props(styles.status)}>
        {status}
        {action}
      </div>
      <span {...stylex.props(styles.amount)}>{amount}</span>
    </li>
  );
}
