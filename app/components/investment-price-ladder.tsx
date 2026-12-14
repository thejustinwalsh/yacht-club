"use client";
import type {
  InvestmentLotDto,
  InvestmentQuoteDto,
  SellRuleDto,
  UnitPriceDto,
} from "../../packages/domain/src/investment-rules";
import {
  investmentPriceMarks,
  type InvestmentPriceMark,
} from "../../packages/charts/investment-ladder";
import { PriceLadder } from "../../packages/charts/price-ladder";
import * as stylex from "@stylexjs/stylex";
import { tokens } from "../../packages/ui/tokens.stylex";
import { Button, Text } from "../../packages/ui";
import { formatUnitPrice } from "../../packages/ui/investment-decision";
import { SelectionProvider, useInspection, useSelection } from "./selection";
import { useRenderCoordinator } from "./render-coordinator";
import { useAppTheme } from "./app-state";
type Props = {
  lot: InvestmentLotDto;
  quote: InvestmentQuoteDto | null;
  rule?: SellRuleDto;
};
const styles = stylex.create({
  root: { display: "grid", gap: tokens.space2, minWidth: 0 },
  heading: { margin: 0, fontFamily: tokens.fontHeading, fontSize: "1rem", color: tokens.colorText },
  labels: {
    display: "grid",
    gridAutoFlow: "column",
    gridAutoColumns: "minmax(0, 1fr)",
    gap: tokens.space1,
  },
  choice: {
    alignContent: "start",
    display: "grid",
    justifyContent: "start",
    textAlign: "start",
    minHeight: 44,
    paddingInline: tokens.space1,
    gap: tokens.space1,
  },
  observedChoice: {
    borderInlineStartColor: tokens.colorViolet,
    borderInlineStartStyle: "solid",
    borderInlineStartWidth: 2,
  },
  labelStack: { display: "grid", gap: tokens.space1, textAlign: "start", minWidth: 0 },
  label: {
    fontFamily: tokens.fontUi,
    fontSize: "0.6875rem",
    color: tokens.colorTextMuted,
    fontWeight: 400,
  },
  value: {
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1rem, 1.3vw, 1.25rem)",
    fontWeight: 650,
    overflowWrap: "anywhere",
    lineHeight: 1.15,
  },
  observedValue: { color: tokens.colorViolet },
  active: { backgroundColor: tokens.colorSurfaceSubtle, borderRadius: tokens.radiusSm },
  distances: {
    borderBlockStartColor: tokens.colorBorder,
    borderBlockStartStyle: "solid",
    borderBlockStartWidth: 1,
    display: "grid",
    gap: tokens.space2,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    minWidth: 0,
    paddingBlockStart: tokens.space2,
  },
  distance: { display: "grid", gap: tokens.space1, minWidth: 0 },
  distanceLabel: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    letterSpacing: "0.04em",
    lineHeight: 1.25,
    textTransform: "uppercase",
  },
  distanceValue: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(0.875rem, 1.2vw, 1.125rem)",
    fontWeight: 650,
    fontVariantNumeric: "tabular-nums lining-nums",
    overflowWrap: "anywhere",
  },
  plot: { position: "relative", minWidth: 0 },
  hit: {
    position: "absolute",
    top: "50%",
    transform: "translate(-50%, -50%)",
    width: 44,
    height: 44,
    padding: 0,
    appearance: "none",
    borderStyle: "none",
    borderWidth: 0,
    boxShadow: "none",
    borderRadius: "50%",
    backgroundColor: "transparent",
    cursor: "pointer",
    ":focus-visible": { outline: "2px solid", outlineColor: tokens.colorFocus, outlineOffset: 2 },
  },
});
function Choice({ mark }: { mark: InvestmentPriceMark }) {
  const inspection = useInspection(mark.id);
  return (
    <Button
      variant="quiet"
      {...stylex.props(
        styles.choice,
        mark.id === "observed" && styles.observedChoice,
        inspection.selected && styles.active,
      )}
      {...inspection.props}
      aria-pressed={inspection.pinned}
    >
      <span {...stylex.props(styles.labelStack)}>
        <span {...stylex.props(styles.label)}>{mark.label}</span>
        <span {...stylex.props(styles.value, mark.id === "observed" && styles.observedValue)}>
          {mark.approximate ? "≈ " : ""}
          {formatUnitPrice(mark.price)}
        </span>
      </span>
    </Button>
  );
}
function Content(props: Props) {
  const markers = investmentPriceMarks(props.lot, props.quote, props.rule);
  const basis = markers.find((mark) => mark.id === "basis");
  const observed = markers.find((mark) => mark.id === "observed");
  const threshold = markers.find((mark) => mark.id === "threshold");
  const scheduler = useRenderCoordinator();
  const { theme } = useAppTheme();
  const selection = useSelection();
  if (!markers.length)
    return <Text>No per-unit comparison is available for a zero-quantity lot.</Text>;
  const colors =
    theme === "dark"
      ? { basis: "#aaa5b5", observed: "#b49aff", threshold: "#d9ef24" }
      : { basis: "#676171", observed: "#6435d7", threshold: "#718000" };
  return (
    <section aria-label="Price comparison" {...stylex.props(styles.root)}>
      <h3 {...stylex.props(styles.heading)}>Price ladder</h3>
      <div {...stylex.props(styles.labels)}>
        {[...markers]
          .sort((a, b) => a.position - b.position)
          .map((mark) => (
            <Choice key={mark.id} mark={mark} />
          ))}
      </div>
      <div {...stylex.props(styles.plot)}>
        <PriceLadder
          markers={markers.map((m) => ({ ...m, color: colors[m.id] }))}
          observedId="observed"
          selectedId={selection.selectedId ?? null}
          theme={theme}
          scheduler={scheduler}
          ariaLabel="Basis, observed price and your rule threshold on a shared price scale"
        />
        {markers.map((mark) => (
          <button
            key={mark.id}
            type="button"
            {...stylex.props(styles.hit)}
            style={{ left: `${7 + mark.position * 86}%` }}
            aria-label={`Inspect ${mark.label}: ${formatUnitPrice(mark.price)}`}
            aria-pressed={selection.pinnedId === mark.id}
            onPointerEnter={() => selection.hover(mark.id)}
            onPointerLeave={() => selection.hover(null)}
            onFocus={() => selection.focus(mark.id)}
            onBlur={() => selection.focus(null)}
            onClick={() => selection.pin(selection.pinnedId === mark.id ? null : mark.id)}
            onKeyDown={(event) => {
              if (event.key === "Escape") selection.clear();
            }}
          />
        ))}
      </div>
      {basis && observed ? (
        <div role="group" aria-label="Price distances" {...stylex.props(styles.distances)}>
          <Distance
            label="Basis to observed"
            value={formatPriceDelta(basis.price, observed.price)}
          />
          {threshold ? (
            <Distance
              label="Observed to threshold"
              value={formatPriceDelta(observed.price, threshold.price)}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Distance({ label, value }: { label: string; value: string }) {
  return (
    <div {...stylex.props(styles.distance)}>
      <span {...stylex.props(styles.distanceLabel)}>{label}</span>
      <span {...stylex.props(styles.distanceValue)}>{value}</span>
    </div>
  );
}

function formatPriceDelta(from: UnitPriceDto, to: UnitPriceDto): string {
  if (from.currency !== to.currency) throw new TypeError("Price distances must use one currency.");
  const scale = Math.max(from.scale, to.scale);
  const fromAtoms = BigInt(from.minorAtoms) * 10n ** BigInt(scale - from.scale);
  const toAtoms = BigInt(to.minorAtoms) * 10n ** BigInt(scale - to.scale);
  const difference = toAtoms - fromAtoms;
  const sign = difference > 0n ? "+" : difference < 0n ? "−" : "";
  return `${sign}${formatUnitPrice({
    currency: from.currency,
    minorAtoms: String(difference < 0n ? -difference : difference),
    scale,
  })}`;
}
export function InvestmentPriceLadder(props: Props) {
  return (
    <SelectionProvider id={`investment-price:${props.lot.id}:${props.rule?.id ?? "none"}`}>
      <Content {...props} />
    </SelectionProvider>
  );
}
