import * as stylex from "@stylexjs/stylex";

import { tokens } from "./tokens.stylex";

export const styles = stylex.create({
  form: {
    containerName: "mortgage-statement-form",
    containerType: "inline-size",
    display: "grid",
    gap: tokens.space4,
    minWidth: 0,
  },
  links: {
    display: "grid",
    gap: tokens.space4,
    gridTemplateColumns: "minmax(0, 1fr)",
    minWidth: 0,
    borderBlockEndColor: tokens.colorBorder,
    borderBlockEndStyle: "solid",
    borderBlockEndWidth: 1,
    paddingBlockEnd: tokens.space4,
    "@container mortgage-statement-form (min-width: 42rem)": {
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    },
  },
  split: {
    alignItems: "start",
    display: "grid",
    gap: tokens.space5,
    gridTemplateColumns: "minmax(0, 1fr)",
    minWidth: 0,
    "@container mortgage-statement-form (min-width: 48rem)": {
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    },
  },
  statementSplit: {
    alignItems: "start",
    display: "grid",
    gap: tokens.space5,
    gridTemplateAreas: '"balance" "payment" "source"',
    gridTemplateColumns: "minmax(0, 1fr)",
    minWidth: 0,
    containerName: "mortgage-statement-groups",
    containerType: "inline-size",
    "@container mortgage-statement-form (min-width: 36rem)": {
      gridTemplateAreas: '"balance payment" "source payment"',
      gridTemplateColumns: "minmax(0, 0.8fr) minmax(0, 1.2fr)",
      gridTemplateRows: "minmax(0, 1fr) auto",
    },
  },
  balanceGroup: {
    gridArea: "balance",
    "@container mortgage-statement-groups (min-width: 36rem)": {
      borderInlineEndColor: tokens.colorBorder,
      borderInlineEndStyle: "solid",
      borderInlineEndWidth: 1,
      paddingInlineEnd: tokens.space5,
    },
  },
  paymentGroup: { gridArea: "payment" },
  column: { display: "grid", gap: tokens.space3, minWidth: 0 },
  currencyHint: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    lineHeight: 1.4,
    margin: 0,
  },
  formError: {
    color: tokens.colorDanger,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    fontWeight: 600,
    lineHeight: 1.45,
    margin: 0,
  },
  sourceGroup: { gridArea: "source", minWidth: 0, maxWidth: "28rem" },
  paymentHint: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    margin: 0,
  },
});
