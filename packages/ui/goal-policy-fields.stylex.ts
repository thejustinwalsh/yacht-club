import * as stylex from "@stylexjs/stylex";

import { tokens } from "./tokens.stylex";

/** Visual contract: compact editorial sections, bordered repeatable rows, and no filled card wall. */
export const styles = stylex.create({
  form: {
    containerType: "inline-size",
    containerName: "goal-policy",
    display: "grid",
    gap: tokens.space6,
    minWidth: 0,
  },
  heading: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.5rem, 3vw, 2.25rem)",
    fontWeight: 700,
    letterSpacing: "-0.04em",
    lineHeight: 1,
    margin: 0,
  },
  section: { display: "grid", gap: tokens.space4, minWidth: 0 },
  fields: {
    display: "grid",
    gap: tokens.space4,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    minWidth: 0,
    "@container goal-policy (max-width: 42rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  full: { gridColumn: "1 / -1" },
  row: {
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
    display: "grid",
    gap: tokens.space4,
    minWidth: 0,
    paddingBlockStart: tokens.space4,
  },
  rowHeader: {
    alignItems: "center",
    display: "flex",
    gap: tokens.space3,
    justifyContent: "space-between",
  },
  rowLabel: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.8125rem",
    letterSpacing: "0.04em",
    margin: 0,
  },
  action: { justifySelf: "start" },
  meta: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    margin: 0,
  },
  notice: {
    backgroundColor: tokens.colorDangerSurface,
    borderColor: tokens.colorDanger,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    lineHeight: 1.4,
    margin: 0,
    padding: tokens.space3,
  },
  unknown: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.8125rem",
    margin: 0,
  },
});
