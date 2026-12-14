import * as stylex from "@stylexjs/stylex";

import { tokens } from "./tokens.stylex";

export const styles = stylex.create({
  form: {
    containerName: "mortgage-terms-form",
    containerType: "inline-size",
    display: "grid",
    gap: tokens.space4,
    minWidth: 0,
  },
  error: {
    color: tokens.colorDanger,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    fontWeight: 600,
    lineHeight: 1.45,
    margin: 0,
  },
  split: {
    alignItems: "start",
    display: "grid",
    gap: tokens.space5,
    gridTemplateColumns: "minmax(0, 1fr)",
    minWidth: 0,
    "@container mortgage-terms-form (min-width: 44rem)": {
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    },
  },
  column: { display: "grid", gap: tokens.space4, minWidth: 0 },
  group: {
    borderBlockEndColor: tokens.colorBorder,
    borderBlockEndStyle: "solid",
    borderBlockEndWidth: 1,
    paddingBlockEnd: tokens.space4,
  },
  currency: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    lineHeight: 1.4,
    margin: 0,
  },
  penaltyNote: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    margin: 0,
  },
  actions: {
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
    paddingBlockStart: tokens.space3,
  },
});
