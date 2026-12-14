"use client";

import * as stylex from "@stylexjs/stylex";

import type { OfflinePlanProjection } from "../domain/src/offline-plan.ts";
import { SavedPlanSummary } from "./saved-plan-summary";
import { Text } from "./text";
import { tokens } from "./tokens.stylex";
import { formatMoneyValue } from "./money-input";

const styles = stylex.create({
  footer: { display: "grid", gap: tokens.space1 },
  period: { color: tokens.colorTextMuted },
});

function calendarDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(Date.UTC(year!, month! - 1, day!)),
  );
}

function periodLabel(period: OfflinePlanProjection["preview"]["period"]): string {
  if (!period) return "Pay period not available";
  return `${calendarDate(period.startsOn)} – ${calendarDate(period.endsOn)}`;
}

export function OfflinePlanSummary({ plan }: { plan: OfflinePlanProjection }) {
  const safeToSpend = plan.preview.safeToSpend
    ? formatMoneyValue(plan.preview.safeToSpend)
    : "Not yet known";
  const reserved = plan.preview.reserved
    ? formatMoneyValue(plan.preview.reserved)
    : "Not yet known";
  const nextPayday = plan.preview.nextExpectedPaydayOn
    ? calendarDate(plan.preview.nextExpectedPaydayOn)
    : "Not yet known";
  return (
    <SavedPlanSummary
      amount={safeToSpend}
      reserved={reserved}
      nextPayday={nextPayday}
      status={<span>Saved snapshot · {plan.preview.status}</span>}
      footer={
        <div {...stylex.props(styles.footer)}>
          <Text size="sm">
            Plan as of <time dateTime={plan.source.asOf}>{calendarDate(plan.source.asOf)}</time>
          </Text>
          <Text size="sm" tone="muted">
            <span {...stylex.props(styles.period)}>{periodLabel(plan.preview.period)}</span>
          </Text>
        </div>
      }
    />
  );
}
