import * as stylex from "@stylexjs/stylex";

import { tokens } from "./tokens.stylex";

export const styles = stylex.create({
  root: {
    containerName: "mortgage-scenario-editor",
    containerType: "inline-size",
    display: "grid",
    gap: tokens.space4,
    minWidth: 0,
  },
  twoColumn: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    "@container mortgage-scenario-editor (max-width: 42rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  lotList: {
    maxBlockSize: "22rem",
    overflowY: "auto",
    scrollbarGutter: "stable",
    display: "grid",
    gap: tokens.space2,
    listStyle: "none",
    margin: 0,
    padding: 0,
  },
  lotRow: {
    alignItems: "start",
    borderColor: tokens.colorBorder,
    borderStyle: "solid",
    borderWidth: 1,
    borderRadius: tokens.radiusSm,
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "minmax(0, 1fr) minmax(8rem, 12rem)",
    padding: tokens.space3,
    "@container mortgage-scenario-editor (max-width: 42rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  lotChoice: {
    alignItems: "start",
    display: "flex",
    gap: tokens.space2,
    minWidth: 0,
  },
  checkbox: {
    accentColor: tokens.colorPrimary,
    flex: "0 0 auto",
    height: "1.25rem",
    margin: 0,
    width: "1.25rem",
  },
  lotCopy: {
    display: "grid",
    gap: tokens.space1,
    minWidth: 0,
  },
  lotLabel: {
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    fontSize: "0.9375rem",
    fontWeight: 650,
    lineHeight: 1.3,
  },
  metadata: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    lineHeight: 1.4,
  },
  missing: {
    color: tokens.colorWarning,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
  },
  contributionList: {
    display: "grid",
    gap: tokens.space3,
    listStyle: "none",
    margin: 0,
    padding: 0,
  },
  contributionRow: {
    alignItems: "end",
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "minmax(10rem, 1fr) minmax(10rem, 1fr) auto",
    "@container mortgage-scenario-editor (max-width: 42rem)": {
      alignItems: "stretch",
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  remove: {
    alignSelf: "end",
  },
  actions: {
    alignItems: "center",
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space3,
    justifyContent: "space-between",
    paddingBlockStart: tokens.space4,
  },
  errorSlot: {
    color: tokens.colorDanger,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    fontWeight: 600,
    lineHeight: 1.4,
    minHeight: "1.2rem",
  },
});
