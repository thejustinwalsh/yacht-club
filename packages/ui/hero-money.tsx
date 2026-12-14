import * as stylex from "@stylexjs/stylex";
import { Amount } from "./amount";
import { tokens } from "./tokens.stylex";

const styles = stylex.create({
  amount: {
    alignItems: "baseline",
    display: "flex",
    fontFamily: tokens.fontHero,
    fontSize: "clamp(2.5rem, 15cqi, 6rem)",
    fontVariantNumeric: "tabular-nums lining-nums",
    fontWeight: 400,
    letterSpacing: "-0.02em",
    lineHeight: 0.95,
    maxWidth: "100%",
    minWidth: 0,
    whiteSpace: "nowrap",
  },
  currency: {
    color: tokens.colorTextMuted,
    flexShrink: 0,
    fontFamily: tokens.fontMono,
    fontSize: "0.28em",
    fontWeight: 500,
    letterSpacing: "0.08em",
    lineHeight: 1,
    marginInlineEnd: "0.28em",
    verticalAlign: "0.42em",
  },
  compact: { fontSize: "clamp(2.25rem, 8cqi, 3.5rem)" },
  number: {
    display: "inline-flex",
    flexShrink: 1,
    fontSize: "inherit",
    minWidth: 0,
    maxWidth: "100%",
    overflowWrap: "anywhere",
    whiteSpace: "normal",
  },
});

/** Exact formatted currency and numeric strings; animation never changes the stored value. */
export function HeroMoney({
  currency,
  value,
  compact = false,
}: Readonly<{ currency: string; value: string; compact?: boolean }>) {
  return (
    <div
      {...stylex.props(styles.amount, compact && styles.compact)}
      role="img"
      aria-label={`${currency} ${value}`}
    >
      <span {...stylex.props(styles.currency)} aria-hidden="true">
        {currency}
      </span>
      <Amount size="hero" aria-hidden="true" className={stylex.props(styles.number).className}>
        {value}
      </Amount>
    </div>
  );
}
