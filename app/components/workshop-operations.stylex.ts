import * as stylex from "@stylexjs/stylex";
import { tokens } from "../../packages/ui/tokens.stylex";

export const s = stylex.create({
  root: { display: "grid", gap: tokens.space5, minWidth: 0 },
  header: { display: "grid", gap: tokens.space2, maxWidth: "48rem" },
  eyebrow: {
    color: tokens.colorTextFaint,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    letterSpacing: "0.08em",
    margin: 0,
    textTransform: "uppercase",
  },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.5rem, 3vw, 2.25rem)",
    letterSpacing: "-0.05em",
    lineHeight: 1,
    margin: 0,
  },
  lead: { color: tokens.colorTextMuted, lineHeight: 1.5, margin: 0 },
  grid: {
    display: "grid",
    gap: tokens.space5,
    gridTemplateColumns: {
      default: "minmax(0, 1.05fr) minmax(0, 0.95fr)",
      "@media (max-width: 52rem)": "1fr",
    },
    alignItems: "start",
  },
  card: { display: "grid", gap: tokens.space4, minWidth: 0 },
  cardTitle: { fontFamily: tokens.fontHeading, fontSize: "1.25rem", margin: 0 },
  rows: { display: "grid", gap: tokens.space2, listStyle: "none", margin: 0, padding: 0 },
  actions: { display: "flex", flexWrap: "wrap", gap: tokens.space2 },
  note: { color: tokens.colorTextMuted, lineHeight: 1.45, margin: 0 },
});
