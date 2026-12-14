import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";

import { Surface } from "./surface";
import { tokens } from "./tokens.stylex";
import { AnimatedNumber } from "./animated-number";
import { formatPlanCalendarDate } from "./plan-period-header";

export type SavedPlanSummaryProps = {
  label?: string;
  amount: string;
  reserved: string;
  nextPayday: string;
  showNextPayday?: boolean;
  density?: "comfortable" | "compact";
  status: ReactNode;
  footer?: ReactNode;
  className?: string;
};

const styles = stylex.create({
  root: {
    containerName: "saved-plan-summary",
    containerType: "inline-size",
    display: "grid",
    gap: tokens.space6,
  },
  unknownRoot: { gap: tokens.space3 },
  compactRoot: { gap: tokens.space2 },
  compactSummary: {
    display: "grid",
    alignItems: "center",
    minWidth: 0,
    gridTemplateColumns: "minmax(0, 1fr) minmax(8rem, 0.4fr)",
    gap: tokens.space3,
    "@container saved-plan-summary (max-width: 32rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  compactMetrics: {
    alignSelf: "center",
    display: "grid",
    gap: tokens.space2,
    minWidth: 0,
    borderInlineStart: `1px solid ${tokens.colorBorder}`,
    paddingInlineStart: tokens.space3,
    "@container saved-plan-summary (max-width: 32rem)": {
      borderInlineStartWidth: 0,
      paddingInlineStart: 0,
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    },
  },
  compactAmount: { fontSize: "clamp(2.5rem, 11cqi, 5rem)" },
  summary: {
    alignItems: "center",
    display: "grid",
    gap: tokens.space6,
    gridTemplateColumns: "minmax(0, 1.25fr) minmax(12rem, 0.75fr)",
    minWidth: 0,
    "@container saved-plan-summary (max-width: 42rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
      gap: tokens.space3,
    },
    "@media (max-width: 42rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  unknownSummary: {
    alignItems: "start",
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "minmax(0, 1.2fr) minmax(0, 0.8fr)",
    minWidth: 0,
    "@container saved-plan-summary (max-width: 18rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  hero: {
    borderInlineStartColor: tokens.colorAccent,
    borderInlineStartStyle: "solid",
    borderInlineStartWidth: 4,
    display: "grid",
    gap: tokens.space2,
    minWidth: 0,
    paddingInlineStart: tokens.space4,
  },
  heading: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    fontWeight: 500,
    letterSpacing: "0.12em",
    lineHeight: 1.25,
    margin: 0,
    textTransform: "uppercase",
  },
  amount: {
    color: tokens.colorText,
    display: "flex",
    alignItems: "baseline",
    fontFamily: tokens.fontHero,
    fontSize: "clamp(2.5rem, 12cqi, 5.5rem)",
    fontWeight: 400,
    letterSpacing: "-0.025em",
    lineHeight: 0.95,
    margin: 0,
    maxWidth: "100%",
    minWidth: 0,
    overflow: "visible",
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums lining-nums",
    "@container saved-plan-summary (max-width: 24rem)": {
      fontSize: "clamp(2rem, 20cqi, 4rem)",
    },
  },
  unknownAmount: {
    color: tokens.colorTextMuted,
    display: "block",
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.25rem, 6cqi, 2.75rem)",
    fontWeight: 600,
    letterSpacing: "-0.045em",
    lineHeight: 1.05,
    margin: 0,
    maxWidth: "100%",
    minWidth: 0,
    whiteSpace: "normal",
    overflowWrap: "anywhere",
  },
  unknownHero: { gap: tokens.space1, paddingInlineStart: tokens.space3 },
  currency: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.28em",
    fontWeight: 500,
    letterSpacing: "0.08em",
    lineHeight: 1,
    marginInlineEnd: "0.28em",
    verticalAlign: "0.42em",
    flexShrink: 0,
  },
  number: {
    display: "inline-flex",
    flexShrink: 0,
    whiteSpace: "nowrap",
  },
  status: {
    alignItems: "center",
    color: tokens.colorTextMuted,
    display: "flex",
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.35,
    minHeight: "1.25rem",
    minWidth: 0,
  },
  metrics: {
    alignSelf: "center",
    borderInlineStartColor: tokens.colorBorder,
    borderInlineStartStyle: "solid",
    borderInlineStartWidth: 1,
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "minmax(0, 1fr)",
    minWidth: 0,
    paddingInlineStart: tokens.space4,
    "@container saved-plan-summary (max-width: 42rem)": {
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
      borderInlineStartWidth: 0,
      paddingInlineStart: 0,
    },
  },
  unknownMetrics: {
    borderInlineStartWidth: 0,
    borderInlineStartColor: tokens.colorBorder,
    borderInlineStartStyle: "solid",
    gap: tokens.space2,
    gridTemplateColumns: "minmax(0, 1fr)",
    paddingBlockStart: 0,
    paddingInlineStart: 0,
    "@container saved-plan-summary (max-width: 18rem)": {
      borderBlockStartWidth: 1,
      borderInlineStartWidth: 0,
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
      paddingBlockStart: tokens.space2,
      paddingInlineStart: 0,
    },
  },
  metric: {
    display: "grid",
    gap: tokens.space1,
    minWidth: 0,
  },
  metricLabel: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    fontWeight: 500,
    letterSpacing: "0.1em",
    lineHeight: 1.3,
    textTransform: "uppercase",
  },
  metricValue: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.125rem, 2.5cqi, 1.5rem)",
    fontVariantNumeric: "tabular-nums lining-nums",
    fontWeight: 650,
    letterSpacing: "-0.045em",
    lineHeight: 1.05,
    minWidth: 0,
    overflowWrap: "normal",
    whiteSpace: "normal",
  },
  unknownMetricValue: {
    fontSize: "clamp(1rem, 5cqi, 1.25rem)",
    lineHeight: 1.1,
    overflowWrap: "anywhere",
  },
  calendarValue: {
    whiteSpace: "nowrap",
  },
  footer: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    minWidth: 0,
    paddingBlockStart: tokens.space1,
  },
  unknownFooter: { fontSize: "0.75rem", lineHeight: 1.3, paddingBlockStart: 0 },
});

export function SavedPlanSummary({
  label = "Remaining after commitments",
  amount,
  className,
  footer,
  nextPayday,
  showNextPayday = true,
  density = "comfortable",
  reserved,
  status,
}: SavedPlanSummaryProps) {
  const [currency, numericAmount] = splitCurrency(amount);
  const amountIsUnknown = amount === "Not yet known";
  const formattedNextPayday = formatPlanCalendarDate(nextPayday);

  return (
    <Surface
      as="article"
      padding={amountIsUnknown || density === "compact" ? "md" : "lg"}
      className={className}
    >
      <div
        {...stylex.props(
          styles.root,
          amountIsUnknown ? styles.unknownRoot : null,
          density === "compact" && styles.compactRoot,
        )}
      >
        <div
          {...stylex.props(
            amountIsUnknown
              ? styles.unknownSummary
              : density === "compact"
                ? styles.compactSummary
                : styles.summary,
          )}
        >
          <div {...stylex.props(styles.hero, amountIsUnknown ? styles.unknownHero : null)}>
            <h2 {...stylex.props(styles.heading)}>{label}</h2>
            {amountIsUnknown ? (
              <p
                data-patch-narration-target="available-spending"
                {...stylex.props(styles.unknownAmount)}
              >
                {amount}
              </p>
            ) : (
              <p
                data-patch-narration-target="available-spending"
                {...stylex.props(styles.amount, density === "compact" && styles.compactAmount)}
              >
                {currency ? <span {...stylex.props(styles.currency)}>{currency}</span> : null}
                <span {...stylex.props(styles.number)}>
                  <AnimatedNumber value={numericAmount} />
                </span>
              </p>
            )}
            {status !== null && status !== undefined && status !== false ? (
              <div {...stylex.props(styles.status)}>{status}</div>
            ) : null}
          </div>

          <div
            {...stylex.props(
              density === "compact" ? styles.compactMetrics : styles.metrics,
              amountIsUnknown ? styles.unknownMetrics : null,
            )}
          >
            <div {...stylex.props(styles.metric)}>
              <span {...stylex.props(styles.metricLabel)}>Reserved</span>
              <span
                {...stylex.props(
                  styles.metricValue,
                  amountIsUnknown ? styles.unknownMetricValue : null,
                )}
              >
                {reserved}
              </span>
            </div>
            {showNextPayday ? (
              <div {...stylex.props(styles.metric)}>
                <span {...stylex.props(styles.metricLabel)}>Next payday</span>
                <span {...stylex.props(styles.metricValue)}>
                  {formattedNextPayday ? (
                    <time dateTime={nextPayday} {...stylex.props(styles.calendarValue)}>
                      {formattedNextPayday}
                    </time>
                  ) : (
                    nextPayday
                  )}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {footer ? (
          <div {...stylex.props(styles.footer, amountIsUnknown ? styles.unknownFooter : null)}>
            {footer}
          </div>
        ) : null}
      </div>
    </Surface>
  );
}

function splitCurrency(value: string): readonly [string, string] {
  const match = /^(−|-)?(\p{Sc}|[A-Z]{3})\s+(.+)$/u.exec(value.trim());
  const currency = match?.[2];
  const amount = match?.[3];
  return currency && amount ? [currency, `${match?.[1] ?? ""}${amount}`] : ["", value];
}
