import type { HTMLAttributes } from "react";
import * as stylex from "@stylexjs/stylex";

import { mergeClassName } from "./shared";
import { tokens } from "./tokens.stylex";
import { AnimatedNumber } from "./animated-number";

export type AmountProps = HTMLAttributes<HTMLSpanElement> & {
  /** Locale-formatted display value from an exact domain calculation. */
  children: string;
  tone?: "default" | "positive" | "negative" | "muted";
  size?: "body" | "display" | "hero";
};

const styles = stylex.create({
  amount: {
    color: tokens.colorText,
    display: "inline-block",
    fontFamily: tokens.fontUi,
    fontFeatureSettings: '"tnum" 1, "lnum" 1',
    fontVariantNumeric: "tabular-nums lining-nums",
    fontWeight: 650,
    letterSpacing: "-0.03em",
    lineHeight: 1,
    maxWidth: "100%",
    overflowWrap: "anywhere",
    whiteSpace: "normal",
  },
  body: { fontSize: "1.125rem" },
  display: {
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.75rem, 3vw, 2rem)",
    fontWeight: 650,
  },
  hero: {
    fontFamily: tokens.fontHero,
    fontSize: "clamp(2.75rem, 8vw, 6.5rem)",
    fontWeight: 400,
    letterSpacing: "0.01em",
  },
  positive: { color: tokens.colorSuccess },
  negative: { color: tokens.colorDanger },
  muted: { color: tokens.colorTextMuted },
});

export function Amount({
  children,
  className,
  size = "body",
  tone = "default",
  ...props
}: AmountProps) {
  const styleProps = stylex.props(
    styles.amount,
    styles[size],
    tone === "default" ? null : styles[tone],
  );
  return (
    <span
      {...props}
      {...styleProps}
      className={mergeClassName(styleProps.className, className)}
    >
      {size === "hero" ? <AnimatedNumber value={children} /> : children}
    </span>
  );
}
