import * as stylex from "@stylexjs/stylex";
import { tokens } from "../ui/tokens.stylex";
import type { MarketCandle } from "./market-series-types";

const styles = stylex.create({
  root: { display: "grid", gap: 12, color: tokens.colorText, minWidth: 0 },
  time: {
    fontFamily: tokens.fontMono,
    fontSize: 11,
    color: tokens.colorTextMuted,
    display: "flex",
    gap: 12,
    flexWrap: "wrap",
  },
  grid: {
    display: "grid",
    gridTemplateColumns: {
      default: "repeat(4, minmax(0, 1fr))",
      "@media (max-width: 520px)": "repeat(2, minmax(0, 1fr))",
    },
    gap: 16,
    margin: 0,
  },
  cell: {
    display: "grid",
    gap: 6,
    minWidth: 0,
    borderTop: `1px solid ${tokens.colorBorder}`,
    paddingTop: 10,
  },
  label: {
    fontFamily: tokens.fontUi,
    fontSize: 11,
    color: tokens.colorTextMuted,
  },
  value: {
    margin: 0,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(14px, 1.5vw, 20px)",
    fontVariantNumeric: "tabular-nums",
    fontWeight: 500,
    overflowWrap: "anywhere",
  },
});
function price(value: string) {
  const [whole, fraction] = value.split(".");
  return `$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${`.${(fraction ?? "").padEnd(2, "0")}`}`;
}
/** Semantic DOM values remain exact; GPU presentation never supplies financial text. */
export function MarketCandleReadout({
  candle,
  selected,
}: {
  candle?: MarketCandle;
  selected: boolean;
}) {
  if (!candle) return null;
  return (
    <div
      {...stylex.props(styles.root)}
      data-market-inspection=""
      aria-live="polite"
      aria-atomic="true"
    >
      <div {...stylex.props(styles.time)}>
        <span>{selected ? "Selected candle" : "Latest candle"}</span>
        <time dateTime={new Date(candle.time * 1000).toISOString()}>
          {new Date(candle.time * 1000).toLocaleString([], {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
      </div>
      <dl {...stylex.props(styles.grid)}>
        {(
          [
            ["Open", candle.open],
            ["High", candle.high],
            ["Low", candle.low],
            ["Close", candle.close],
          ] as const
        ).map(([label, value]) => (
          <div key={label} {...stylex.props(styles.cell)}>
            <dt {...stylex.props(styles.label)}>{label}</dt>
            <dd {...stylex.props(styles.value)}>{price(value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
