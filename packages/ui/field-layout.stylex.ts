import * as stylex from "@stylexjs/stylex";

import { tokens } from "./tokens.stylex";

export const styles = stylex.create({
  container: {
    containerName: "yc-field-layout",
    containerType: "inline-size",
    minWidth: 0,
  },
  root: {
    alignItems: "start",
    display: "grid",
    minWidth: 0,
    columnGap: tokens.space4,
    rowGap: tokens.space2,
    "@container yc-field-layout (min-width: 28rem)": {
      gridTemplateColumns: "minmax(0, 9fr) minmax(0, 16fr)",
    },
  },
  label: { minWidth: 0 },
  rowLabel: {
    "@container yc-field-layout (min-width: 28rem)": {
      display: "flex",
      alignItems: "center",
      minHeight: 44,
    },
  },
  control: {
    display: "grid",
    gap: tokens.space2,
    minWidth: 0,
  },
});
