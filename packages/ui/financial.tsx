import { DataTableDisclosure } from "./data-table-control";
import type { HTMLAttributes, ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";

import { mergeClassName } from "./shared";
import { tokens } from "./tokens.stylex";

export type MetricProps = HTMLAttributes<HTMLDivElement> & {
  label: ReactNode;
  value: ReactNode;
  context?: ReactNode;
  /** A small color mark, icon, or status mark placed beside the metric. */
  accent?: ReactNode;
  tone?: "default" | "accent" | "violet";
};

export type SectionHeadingProps = HTMLAttributes<HTMLDivElement> & {
  kicker?: ReactNode;
  title: ReactNode;
  action?: ReactNode;
  as?: "h2" | "h3";
};

export type ReviewCardProps = HTMLAttributes<HTMLElement> & {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** A button or compact action cluster. */
  children?: ReactNode;
};

export type KeyValueProps = HTMLAttributes<HTMLDivElement> & {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  emphasis?: "default" | "strong";
};

export type ChartFrameProps = HTMLAttributes<HTMLElement> & {
  density?: "standard" | "compact";
  title: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  caption?: ReactNode;
  dataDisclosure?: ReactNode;
  /** Exact values, available through an accessible disclosure below the chart. */
  dataTable?: ReactNode;
};

const styles = stylex.create({
  metric: {
    alignItems: "start",
    display: "grid",
    gap: tokens.space2,
    gridTemplateColumns: "auto minmax(0, 1fr)",
    minWidth: 0,
  },
  metricWithoutAccent: { gridTemplateColumns: "minmax(0, 1fr)" },
  metricContent: { display: "grid", gap: tokens.space1, minWidth: 0 },
  metricAccent: {
    alignItems: "center",
    color: "inherit",
    display: "inline-flex",
    minHeight: "1.125rem",
    paddingTop: "0.125rem",
  },
  metricDefault: { color: tokens.colorText },
  metricAccentTone: { color: tokens.colorAccent },
  metricViolet: { color: tokens.colorViolet },
  metricLabel: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    fontWeight: 500,
    letterSpacing: "0.11em",
    lineHeight: 1.3,
    textTransform: "uppercase",
  },
  metricValue: {
    color: "inherit",
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.25rem, 2.4vw, 1.75rem)",
    fontWeight: 650,
    letterSpacing: "-0.045em",
    lineHeight: 1,
    minWidth: 0,
    overflowWrap: "anywhere",
  },
  metricContext: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.35,
    overflowWrap: "anywhere",
  },

  sectionHeading: {
    alignItems: "end",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space3,
    justifyContent: "space-between",
    minWidth: 0,
  },
  sectionCopy: { display: "grid", gap: tokens.space1, minWidth: 0 },
  kicker: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    fontWeight: 500,
    letterSpacing: "0.11em",
    lineHeight: 1.3,
    textTransform: "uppercase",
  },
  sectionTitle: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.375rem, 2.2vw, 2rem)",
    fontWeight: 650,
    letterSpacing: "-0.055em",
    lineHeight: 1,
    margin: 0,
  },
  sectionAction: { flex: "0 1 auto", minWidth: 0, maxWidth: "100%" },

  review: {
    backgroundColor: tokens.colorSurface,
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    color: tokens.colorText,
    display: "grid",
    gap: tokens.space5,
    minWidth: 0,
    padding: tokens.space5,
  },
  reviewHeader: {
    alignItems: "start",
    display: "flex",
    gap: tokens.space3,
    minWidth: 0,
  },
  reviewIcon: {
    alignItems: "center",
    backgroundColor: tokens.colorPrimary,
    borderRadius: tokens.radiusPill,
    color: tokens.colorPrimaryText,
    display: "flex",
    flex: "0 0 auto",
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  reviewCopy: { display: "grid", gap: tokens.space1, minWidth: 0 },
  reviewTitle: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "1.0625rem",
    fontWeight: 650,
    letterSpacing: "-0.035em",
    lineHeight: 1.15,
    margin: 0,
  },
  reviewDescription: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    lineHeight: 1.45,
    margin: 0,
  },
  reviewAction: { display: "flex", minWidth: 0 },

  keyValue: {
    alignItems: "baseline",
    borderBlockEndColor: tokens.colorBorder,
    borderBlockEndStyle: "solid",
    borderBlockEndWidth: 1,
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "minmax(0, 1fr) auto",
    minWidth: 0,
    paddingBlock: tokens.space3,
  },
  keyLabel: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.35,
    minWidth: 0,
  },
  keyValueCell: {
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    fontSize: "0.9375rem",
    fontVariantNumeric: "tabular-nums lining-nums",
    fontWeight: 600,
    lineHeight: 1.2,
    margin: 0,
    minWidth: 0,
    overflowWrap: "anywhere",
    textAlign: "end",
  },
  keyStrong: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.125rem",
    letterSpacing: "-0.035em",
  },
  keyDetail: {
    color: tokens.colorTextFaint,
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    gridColumn: "1 / -1",
    letterSpacing: "0.04em",
    lineHeight: 1.3,
  },

  chartFrame: {
    backgroundColor: tokens.colorSurface,
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    color: tokens.colorText,
    display: "grid",
    gap: tokens.space4,
    margin: 0,
    minWidth: 0,
    padding: tokens.space5,
  },
  chartCompact: { gap: tokens.space2, padding: tokens.space4 },
  chartHeader: {
    alignItems: "start",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space3,
    justifyContent: "space-between",
    minWidth: 0,
  },
  chartCopy: { display: "grid", gap: tokens.space1, minWidth: 0 },
  chartTitle: {
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "1.25rem",
    fontWeight: 650,
    letterSpacing: "-0.05em",
    lineHeight: 1.05,
    margin: 0,
  },
  chartDetail: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.35,
    margin: 0,
  },
  chartAction: { flex: "0 0 auto" },
  chartBody: { minWidth: 0 },
  chartFooter: {
    alignItems: "start",
    color: tokens.colorTextFaint,
    display: "flex",
    flexWrap: "wrap",
    fontFamily: tokens.fontUi,
    fontSize: "0.6875rem",
    gap: tokens.space3,
    justifyContent: "space-between",
    lineHeight: 1.35,
  },
  chartDisclosure: {
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    letterSpacing: "0.03em",
  },
});

const metricToneStyles = {
  default: styles.metricDefault,
  accent: styles.metricAccentTone,
  violet: styles.metricViolet,
} as const;

export function Metric({
  accent,
  className,
  context,
  label,
  tone = "default",
  value,
  ...props
}: MetricProps) {
  const styleProps = stylex.props(
    styles.metric,
    !accent && styles.metricWithoutAccent,
    metricToneStyles[tone],
  );
  return (
    <div {...props} {...styleProps} className={mergeClassName(styleProps.className, className)}>
      {accent ? (
        <span {...stylex.props(styles.metricAccent)} aria-hidden="true">
          {accent}
        </span>
      ) : null}
      <div {...stylex.props(styles.metricContent)}>
        <span {...stylex.props(styles.metricLabel)}>{label}</span>
        <span {...stylex.props(styles.metricValue)}>{value}</span>
        {context ? <span {...stylex.props(styles.metricContext)}>{context}</span> : null}
      </div>
    </div>
  );
}

export function SectionHeading({
  action,
  as = "h2",
  className,
  kicker,
  title,
  ...props
}: SectionHeadingProps) {
  const styleProps = stylex.props(styles.sectionHeading);
  const heading = <>{title}</>;
  return (
    <div {...props} {...styleProps} className={mergeClassName(styleProps.className, className)}>
      <div {...stylex.props(styles.sectionCopy)}>
        {kicker ? <p {...stylex.props(styles.kicker)}>{kicker}</p> : null}
        {as === "h2" ? (
          <h2 {...stylex.props(styles.sectionTitle)}>{heading}</h2>
        ) : (
          <h3 {...stylex.props(styles.sectionTitle)}>{heading}</h3>
        )}
      </div>
      {action ? <div {...stylex.props(styles.sectionAction)}>{action}</div> : null}
    </div>
  );
}

export function ReviewCard({
  children,
  className,
  description,
  icon,
  title,
  ...props
}: ReviewCardProps) {
  const styleProps = stylex.props(styles.review);
  return (
    <article {...props} {...styleProps} className={mergeClassName(styleProps.className, className)}>
      <div {...stylex.props(styles.reviewHeader)}>
        <span {...stylex.props(styles.reviewIcon)} aria-hidden="true">
          {icon}
        </span>
        <div {...stylex.props(styles.reviewCopy)}>
          <h2 {...stylex.props(styles.reviewTitle)}>{title}</h2>
          {description ? <p {...stylex.props(styles.reviewDescription)}>{description}</p> : null}
        </div>
      </div>
      {children ? <div {...stylex.props(styles.reviewAction)}>{children}</div> : null}
    </article>
  );
}

/**
 * Use rows inside a `<dl>` to preserve the label/value relationship.
 */
export function KeyValue({
  className,
  detail,
  emphasis = "default",
  label,
  value,
  ...props
}: KeyValueProps) {
  const styleProps = stylex.props(styles.keyValue);
  return (
    <div {...props} {...styleProps} className={mergeClassName(styleProps.className, className)}>
      <dt {...stylex.props(styles.keyLabel)}>{label}</dt>
      <dd {...stylex.props(styles.keyValueCell, emphasis === "strong" ? styles.keyStrong : null)}>
        {value}
      </dd>
      {detail ? <div {...stylex.props(styles.keyDetail)}>{detail}</div> : null}
    </div>
  );
}

export function ChartFrame({
  action,
  caption,
  children,
  className,
  dataDisclosure,
  dataTable,
  detail,
  density = "standard",
  title,
  ...props
}: ChartFrameProps) {
  const styleProps = stylex.props(styles.chartFrame, density === "compact" && styles.chartCompact);
  return (
    <figure {...props} {...styleProps} className={mergeClassName(styleProps.className, className)}>
      <header {...stylex.props(styles.chartHeader)}>
        <div {...stylex.props(styles.chartCopy)}>
          <h2 {...stylex.props(styles.chartTitle)}>{title}</h2>
          {detail ? <p {...stylex.props(styles.chartDetail)}>{detail}</p> : null}
        </div>
        {action ? <div {...stylex.props(styles.chartAction)}>{action}</div> : null}
      </header>
      <div {...stylex.props(styles.chartBody)}>{children}</div>
      {caption || dataDisclosure || dataTable ? (
        <figcaption {...stylex.props(styles.chartFooter)}>
          {caption ? <span>{caption}</span> : null}
          {dataDisclosure ? (
            <div {...stylex.props(styles.chartDisclosure)}>{dataDisclosure}</div>
          ) : null}
          {dataTable ? <DataTableDisclosure>{dataTable}</DataTableDisclosure> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}
