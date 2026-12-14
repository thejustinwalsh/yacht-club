import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { isCalendarDate } from "../domain/src/schedules";
import { tokens } from "./tokens.stylex";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const styles = stylex.create({
  wrapper: {
    containerName: "plan-period-header",
    containerType: "inline-size",
    minWidth: 0,
  },
  root: {
    alignItems: { default: "end", "@container plan-period-header (max-width: 26rem)": "end" },
    display: "flex",
    gap: {
      default: tokens.space4,
      "@container plan-period-header (max-width: 26rem)": tokens.space2,
    },
    flexDirection: "row",
    justifyContent: "space-between",
    minWidth: 0,
    paddingBlock: { default: tokens.space2, "@container plan-period-header (max-width: 26rem)": 0 },
  },
  period: {
    display: "grid",
    gap: tokens.space1,
    flex: "1 1 auto",
    minWidth: 0,
  },
  label: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.6875rem",
    letterSpacing: "0.08em",
    lineHeight: 1.2,
    textTransform: "uppercase",
  },
  range: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.125rem, 4cqi, 1.375rem)",
    fontWeight: 650,
    letterSpacing: "-0.035em",
    lineHeight: 1.15,
    margin: 0,
    overflowWrap: "anywhere",
  },
  secondary: {
    color: tokens.colorTextMuted,
    display: "grid",
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    gap: tokens.space1,
    lineHeight: 1.35,
    flex: "0 1 auto",
    minWidth: 0,
    textAlign: { default: "end", "@container plan-period-header (max-width: 26rem)": "start" },
  },
  source: {
    color: tokens.colorTextFaint,
    minWidth: 0,
    overflowWrap: "anywhere",
  },
  payday: { whiteSpace: "nowrap" },
});

export function formatPlanCalendarDate(value: string | null): string | null {
  if (value === null || !isCalendarDate(value)) return null;
  const [year, month, day] = value.split("-");
  return `${MONTHS[Number(month) - 1]} ${Number(day)}, ${year}`;
}

export function formatPlanPeriodRange(startsOn: string | null, endsOn: string | null): string {
  const start = formatPlanCalendarDate(startsOn);
  const end = formatPlanCalendarDate(endsOn);
  if (!start || !end) return "Period not set";
  const startYear = startsOn!.slice(0, 4);
  const endYear = endsOn!.slice(0, 4);
  if (startYear === endYear) {
    const startWithoutYear = start.slice(0, -6);
    return `${startWithoutYear} – ${end}`;
  }
  return `${start} – ${end}`;
}

export type PlanPeriodHeaderProps = Readonly<{
  startsOn: string | null;
  endsOn: string | null;
  nextPayday: string | null;
  source: ReactNode;
}>;

export function PlanPeriodHeader({ startsOn, endsOn, nextPayday, source }: PlanPeriodHeaderProps) {
  const payday = formatPlanCalendarDate(nextPayday);
  return (
    <div {...stylex.props(styles.wrapper)}>
      <div {...stylex.props(styles.root)}>
        <div {...stylex.props(styles.period)}>
          <span {...stylex.props(styles.label)}>Pay period</span>
          <p {...stylex.props(styles.range)}>{formatPlanPeriodRange(startsOn, endsOn)}</p>
        </div>
        <div {...stylex.props(styles.secondary)}>
          <span {...stylex.props(styles.payday)}>Next payday {payday ?? "Not set"}</span>
          <span {...stylex.props(styles.source)}>{source}</span>
        </div>
      </div>
    </div>
  );
}
