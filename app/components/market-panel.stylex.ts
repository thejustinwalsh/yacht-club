import * as stylex from "@stylexjs/stylex";
import { tokens } from "../../packages/ui/tokens.stylex";

const arrive = stylex.keyframes({
  from: { opacity: 0.7, transform: "translateX(-100%)" },
  to: { opacity: 0, transform: "translateX(100%)" },
});
export const styles = stylex.create({
  body: { display: "grid", gap: tokens.space4, minWidth: 0 },
  header: {
    display: "flex",
    alignItems: "end",
    justifyContent: "space-between",
    gap: tokens.space4,
    flexWrap: "wrap",
  },
  identity: { display: "grid", gap: tokens.space2 },
  price: {
    position: "relative",
    overflow: "hidden",
    width: "fit-content",
    paddingBlock: tokens.space2,
  },
  sheen: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    opacity: 0,
    backgroundImage:
      "linear-gradient(110deg, transparent 35%, rgb(255 255 255 / .14) 50%, transparent 65%)",
    animationName: arrive,
    animationDuration: "600ms",
    animationTimingFunction: "ease-out",
    "@media (prefers-reduced-motion: reduce)": { animationName: "none" },
  },
  footer: {
    display: "flex",
    justifyContent: "space-between",
    gap: tokens.space3,
    flexWrap: "wrap",
  },
  loading: { minHeight: "16rem", display: "grid", placeItems: "center" },
});
