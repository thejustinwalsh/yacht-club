"use client";
import Link from "next/link";
import * as stylex from "@stylexjs/stylex";
import { tokens } from "../../packages/ui/tokens.stylex";
const styles = stylex.create({
  nav: { display: "flex", gap: tokens.space2, flexWrap: "wrap", marginBottom: tokens.space5 },
  link: {
    display: "inline-flex",
    alignItems: "center",
    minHeight: 44,
    paddingInline: tokens.space4,
    borderRadius: tokens.radiusSm,
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    textDecoration: "none",
    ":hover": { backgroundColor: tokens.colorSurfaceRaised },
    ":focus-visible": { outline: `2px solid ${tokens.colorFocus}`, outlineOffset: 2 },
  },
  active: { backgroundColor: tokens.colorSurfaceRaised, color: tokens.colorText, fontWeight: 600 },
});
export function ReviewNavigation({ current }: { current: "paycheck" | "month-end" | "planning" }) {
  return (
    <nav aria-label="Review types" {...stylex.props(styles.nav)}>
      <Link
        href="/paycheck-reviews"
        aria-current={current === "paycheck" ? "page" : undefined}
        {...stylex.props(styles.link, current === "paycheck" && styles.active)}
      >
        Paychecks
      </Link>
      <Link
        href="/month-end-reviews"
        aria-current={current === "month-end" ? "page" : undefined}
        {...stylex.props(styles.link, current === "month-end" && styles.active)}
      >
        Month-end
      </Link>
      <Link
        href="/plan-requests"
        aria-current={current === "planning" ? "page" : undefined}
        {...stylex.props(styles.link, current === "planning" && styles.active)}
      >
        Plan requests
      </Link>
    </nav>
  );
}
