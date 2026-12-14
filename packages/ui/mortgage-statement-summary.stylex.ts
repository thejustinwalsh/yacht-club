import * as stylex from "@stylexjs/stylex";

import { tokens } from "./tokens.stylex";

export const styles = stylex.create({
  root: {
    containerName: "mortgage-statement-summary",
    containerType: "inline-size",
    display: "grid",
    gap: tokens.space4,
    minWidth: 0,
  },
  body: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.3fr) minmax(0, 1fr)",
    alignItems: "center",
    gap: tokens.space4,
    "@container mortgage-statement-summary (max-width: 42rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  identity: {
    display: "grid",
    gap: tokens.space3,
    minWidth: 0,
    containerType: "inline-size",
  },
  header: {
    alignItems: "start",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space4,
    justifyContent: "space-between",
    minWidth: 0,
  },
  hero: {
    display: "grid",
    gap: tokens.space2,
    minWidth: 0,
  },
  heroLabel: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    fontWeight: 500,
    letterSpacing: "0.12em",
    lineHeight: 1.25,
    textTransform: "uppercase",
  },
  status: {
    alignItems: "center",
    color: tokens.colorTextMuted,
    display: "flex",
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.35,
    minHeight: "1.25rem",
    minWidth: 0,
    maxWidth: "100%",
  },
  metrics: {
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
    display: "grid",
    gap: tokens.space4,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    margin: 0,
    minWidth: 0,
    paddingBlockStart: tokens.space4,
    "@container mortgage-statement-summary (max-width: 24rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  compactMetrics: {
    "@container mortgage-statement-summary (max-width: 42rem)": { display: "none" },
  },
  metric: {
    display: "grid",
    gap: tokens.space1,
    minWidth: 0,
  },
  metricLabel: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    fontWeight: 500,
    letterSpacing: "0.1em",
    lineHeight: 1.3,
    textTransform: "uppercase",
  },
  metricValue: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1rem, 3cqi, 1.5rem)",
    fontVariantNumeric: "tabular-nums lining-nums",
    fontWeight: 650,
    letterSpacing: "-0.035em",
    lineHeight: 1.05,
    margin: 0,
    minWidth: 0,
    overflowWrap: "anywhere",
  },
});
