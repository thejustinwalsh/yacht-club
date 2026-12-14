"use client";

import * as stylex from "@stylexjs/stylex";
import type { CalendarDate } from "../../packages/domain/src/schedules";
import type { ReservePolicyDto } from "../../packages/domain/src/goal-policy";
import { projectReserveProgress } from "../../packages/charts/reserve-progress-geometry";
import { BudgetBreakdownRing } from "../../packages/charts/budget-breakdown";
import type { BudgetRingSegment } from "../../packages/charts/budget-breakdown";
import { tokens } from "../../packages/ui/tokens.stylex";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { formatPlanCalendarDate } from "../../packages/ui/plan-period-header";
import { useInspection, useSelection } from "./selection";
import { useRenderCoordinator } from "./render-coordinator";
import { useAppTheme } from "./app-state";

const styles = stylex.create({
  root: {
    containerType: "inline-size",
    containerName: "reserve-meter",
    display: "grid",
    gap: tokens.space2,
    minWidth: 0,
  },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: ".9375rem",
    fontWeight: 650,
    lineHeight: 1.2,
    margin: 0,
  },
  body: {
    display: "grid",
    gridTemplateColumns: "minmax(5.5rem, 7rem) minmax(0, 1fr)",
    gap: tokens.space3,
    alignItems: "center",
    "@container reserve-meter (max-width: 18rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
      justifyItems: "start",
      gap: tokens.space2,
    },
  },
  plot: { width: "100%", maxWidth: 112, minWidth: 0 },
  values: {
    display: "grid",
    gap: tokens.space2,
    minWidth: 0,
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    "@container reserve-meter (max-width: 38rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  primary: {
    fontFamily: tokens.fontHero,
    fontSize: "clamp(1.25rem, 4cqi, 1.75rem)",
    fontVariantNumeric: "tabular-nums",
    lineHeight: 1,
    overflowWrap: "anywhere",
  },
  label: { color: tokens.colorTextMuted, fontSize: ".8125rem", lineHeight: 1.3 },
  minimum: { alignSelf: "center" },
  meta: {
    display: "flex",
    flexWrap: "wrap",
    gap: `0 ${tokens.space2}`,
    color: tokens.colorTextFaint,
    fontFamily: tokens.fontMono,
    fontSize: ".75rem",
    lineHeight: 1.45,
  },
  status: {
    color: tokens.colorTextMuted,
    fontSize: ".8125rem",
    lineHeight: 1.35,
    margin: 0,
  },
});

function sourceText(value: string) {
  return value.trim() || "Source not specified";
}

/** Compact reported-balance coverage against one reserve policy target. */
export function ReserveMeter({
  reserve,
  policyAsOfOn,
  compact = false,
}: {
  reserve: ReservePolicyDto;
  policyAsOfOn: CalendarDate;
  compact?: boolean;
}) {
  const projection = projectReserveProgress({
    target: reserve.target,
    balance: reserve.balanceEvidence?.amount ?? null,
  });
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const selection = useSelection();
  const coveredId = `${reserve.id}:covered`;
  const remainingId = `${reserve.id}:remaining`;
  const coveredInspect = useInspection(coveredId);
  const remainingInspect = useInspection(remainingId);
  const selectedId = selection.selectedId;
  const segments: readonly BudgetRingSegment[] = projection.segments.map((segment) => ({
    kind: segment.kind === "covered" ? coveredId : remainingId,
    start: segment.start,
    end: segment.end,
    color:
      segment.kind === "covered"
        ? theme === "dark"
          ? "#B49AFF"
          : "#6435D7"
        : theme === "dark"
          ? "#38343E"
          : "#DDD9D0",
  }));
  const balance = reserve.balanceEvidence;
  const basis = reserve.targetBasis;
  const basisLabel = basis
    ? basis.monthlySpending
      ? `${basis.months} months of essentials · ${formatMoneyValue(basis.monthlySpending)}/mo`
      : `${basis.months} months of essentials · monthly amount needed`
    : "Target basis not recorded";
  const visibleKinds = new Set(segments.map((segment) => segment.kind));
  const selectedLabel =
    selectedId === coveredId && visibleKinds.has(coveredId)
      ? "Reported reserve covered"
      : selectedId === remainingId && visibleKinds.has(remainingId)
        ? "Target remaining"
        : null;
  const displayBalanceMinor =
    selectedLabel === "Target remaining"
      ? projection.remainingMinor
      : (balance?.amount.minor ?? null);

  return (
    <section
      {...stylex.props(styles.root)}
      aria-labelledby={`reserve-title-${reserve.id}`}
      data-reserve-id={reserve.id}
      data-reserve-state={projection.state}
      data-reserve-ratio={projection.ratio ?? "unknown"}
      data-reserve-covered-selected={coveredInspect.selected}
      data-reserve-remaining-selected={remainingInspect.selected}
    >
      <h3 id={`reserve-title-${reserve.id}`} {...stylex.props(styles.title)}>
        {reserve.label}
      </h3>
      <div {...stylex.props(styles.body)}>
        <div {...stylex.props(styles.plot)}>
          <BudgetBreakdownRing
            label={`${reserve.label} coverage`}
            segments={segments}
            theme={theme}
            scheduler={scheduler}
            selectedId={selectedId ?? null}
            onHover={selection.hover}
            onFocus={selection.focus}
            onActivate={(id) => selection.pin(selection.pinnedId === id ? null : id)}
            onClear={selection.clear}
          />
        </div>
        <div {...stylex.props(styles.values)}>
          <div>
            <div {...stylex.props(styles.primary)} aria-live="polite">
              {displayBalanceMinor !== null && projection.currency
                ? formatMoneyValue({ currency: projection.currency, minor: displayBalanceMinor })
                : "—"}
            </div>
            <div {...stylex.props(styles.label)}>
              {selectedLabel ?? (balance ? "Reported reserve" : "Reported reserve unknown")}
              {balance ? ` · ${formatPlanCalendarDate(balance.asOfOn)}` : ""}
            </div>
          </div>
          <div>
            <div {...stylex.props(styles.primary)}>
              {reserve.target ? formatMoneyValue(reserve.target) : "—"}
            </div>
            <div {...stylex.props(styles.label)}>Target</div>
          </div>
          {!compact ? (
            <div {...stylex.props(styles.minimum)}>
              <div {...stylex.props(styles.label)}>Minimum</div>
              <div>{formatMoneyValue(reserve.minimum)}</div>
            </div>
          ) : null}
          {projection.state === "zero-target" ? (
            <p {...stylex.props(styles.status)}>
              {compact ? "Target needed" : "A positive target is needed to show coverage."}
            </p>
          ) : projection.state === "unknown" ? (
            <p {...stylex.props(styles.status)}>
              {compact
                ? "Balance or target needed"
                : "Coverage is unknown until balance and target are reported."}
            </p>
          ) : null}
        </div>
      </div>
      {!compact ? (
        <div {...stylex.props(styles.meta)}>
          <span>{basisLabel}</span>
          {!balance || policyAsOfOn !== balance.asOfOn ? (
            <span>Policy {formatPlanCalendarDate(policyAsOfOn)}</span>
          ) : null}
          {basis && basis.source !== reserve.source && basis.source !== balance?.source ? (
            <span>Basis: {sourceText(basis.source)}</span>
          ) : null}
          {balance ? <span>Balance: {sourceText(balance.source)}</span> : null}
          {reserve.source && reserve.source !== balance?.source ? (
            <span>Policy: {sourceText(reserve.source)}</span>
          ) : null}
        </div>
      ) : null}
      {selectedLabel || projection.ratio !== null ? (
        <div role="status" aria-live="polite" {...stylex.props(styles.status)}>
          {selectedLabel ??
            (projection.ratio === null ? "" : `${Math.floor(projection.ratio * 100)}% of target`)}
        </div>
      ) : null}
    </section>
  );
}
