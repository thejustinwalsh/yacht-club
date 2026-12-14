import * as stylex from "@stylexjs/stylex";

import { tokens } from "./tokens.stylex";

export const styles = stylex.create({
  form: { display: "grid", gap: tokens.space5, minWidth: 0 },
  fields: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    minWidth: 0,
    "@media (max-width: 42rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  wide: { gridColumn: "1 / -1" },
  delayed: {
    alignItems: "center",
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    color: tokens.colorText,
    cursor: "pointer",
    display: "flex",
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    fontWeight: 600,
    gap: tokens.space2,
    minHeight: 44,
    paddingInline: tokens.space3,
  },
  delayedDisabled: { cursor: "not-allowed", opacity: 0.6 },
  checkbox: {
    accentColor: tokens.colorPrimary,
    height: 18,
    margin: 0,
    width: 18,
  },
  hint: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    margin: 0,
  },
  fieldError: {
    color: tokens.colorDanger,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    fontWeight: 600,
    lineHeight: 1.4,
    margin: 0,
  },
});
