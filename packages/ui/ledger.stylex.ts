import * as stylex from "@stylexjs/stylex";

import { tokens } from "./tokens.stylex";

export const styles = stylex.create({
  form: {
    display: "grid",
    gap: tokens.space5,
    minWidth: 0,
  },
  fields: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    minWidth: 0,
    "@container field-group (min-width: 36rem) and (max-width: 48rem)": {
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    },
    "@container field-group (max-width: 35.99rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  manualFields: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    minWidth: 0,
    "@container field-group (max-width: 35.99rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  fullWidth: { gridColumn: "1 / -1" },
  amountField: { minWidth: 0 },
  amountError: {
    color: tokens.colorDanger,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    fontWeight: 600,
    lineHeight: 1.4,
    margin: 0,
  },
  note: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    margin: 0,
  },
  readonlyNote: {
    color: tokens.colorTextFaint,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    letterSpacing: "0.03em",
    lineHeight: 1.4,
    margin: 0,
    textTransform: "uppercase",
  },
  matchRecords: {
    display: "grid",
    gap: tokens.space2,
    gridColumn: "1 / -1",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    minWidth: 0,
    "@container field-group (max-width: 35.99rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  matchRecord: {
    backgroundColor: tokens.colorSurfaceSubtle,
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    display: "grid",
    gap: tokens.space1,
    minWidth: 0,
    padding: tokens.space3,
  },
  matchRecordLabel: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    letterSpacing: "0.035em",
    lineHeight: 1.35,
    textTransform: "uppercase",
  },
  matchRecordAccount: {
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    fontWeight: 650,
    lineHeight: 1.3,
  },
  matchRecordAmount: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontFeatureSettings: '"tnum" 1, "lnum" 1',
    fontSize: "1rem",
    fontVariantNumeric: "tabular-nums lining-nums",
    fontWeight: 650,
    letterSpacing: "-0.025em",
    lineHeight: 1.15,
  },
  matchRecordMeta: {
    color: tokens.colorTextFaint,
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    letterSpacing: "0.02em",
    lineHeight: 1.4,
  },
});
