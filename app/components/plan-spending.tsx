"use client";
import { DataTableHeader } from "../../packages/ui/data-table-control";
import { useId } from "react";
import * as stylex from "@stylexjs/stylex";
import type { PayPeriodActivitySnapshot } from "../../packages/domain/src/pay-period-activity";
import { SpendingRhythm } from "../../packages/charts/spending-rhythm";
import { Button, IconButton, ChartFrame, Text } from "../../packages/ui";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { tokens } from "../../packages/ui/tokens.stylex";
import { SelectionProvider, useInspection, useSelection } from "./selection";
import { useRenderCoordinator } from "./render-coordinator";
import { useAppTheme } from "./app-state";

type Day = NonNullable<PayPeriodActivitySnapshot["dailyActivity"]>[number];
type SpendingActivity = Pick<PayPeriodActivitySnapshot, "dailyActivity" | "netSpending">;
const s = stylex.create({
  frame: {
    containerName: "plan-spending",
    containerType: "inline-size",
    "@media (min-width: 56.001rem)": {
      height: "100%",
      gridTemplateRows: "auto 1fr auto",
    },
  },
  table: {
    width: "100%",
    textAlign: "start",
    borderCollapse: "collapse",
    fontVariantNumeric: "tabular-nums",
    fontSize: ".8125rem",
  },
  cell: {
    paddingBlock: tokens.space2,
    paddingInline: tokens.space1,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: tokens.colorBorder,
  },
  selection: {
    minHeight: 24,
    "@container plan-spending (max-width: 28rem)": { minHeight: 44 },
    color: tokens.colorTextMuted,
    fontSize: ".8125rem",
    lineHeight: 1.5,
  },
});
function DayRow({ day }: { day: Day }) {
  const inspection = useInspection(day.date);
  return (
    <tr>
      <th {...stylex.props(s.cell)} scope="row">
        <Button
          size="compact"
          variant={inspection.selected ? "primary" : "quiet"}
          {...inspection.props}
          aria-pressed={inspection.pinned}
        >
          {day.date}
        </Button>
      </th>
      <td {...stylex.props(s.cell)}>{formatMoneyValue(day.spending)}</td>
      <td {...stylex.props(s.cell)}>{formatMoneyValue(day.refunds)}</td>
    </tr>
  );
}
function Content({
  activity,
  period,
  showData = true,
}: {
  activity: SpendingActivity;
  period: { startsOn: string; endsOn: string };
  showData?: boolean;
}) {
  const days = activity.dailyActivity ?? [];
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const selection = useSelection();
  const selected = days.find((day) => day.date === selection.selectedId);
  return (
    <ChartFrame
      className={stylex.props(s.frame).className}
      density="compact"
      title="Spending rhythm"
      detail="Purchases · refunds"
      action={
        <IconButton
          label="Clear selection"
          variant="quiet"
          onClick={selection.clear}
          disabled={!selection.pinnedId}
          style={{ visibility: selection.pinnedId ? "visible" : "hidden" }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4 4 8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </IconButton>
      }
      dataTable={
        showData ? (
          days.length ? (
            <table {...stylex.props(s.table)}>
              <caption>Recorded daily activity</caption>
              <DataTableHeader>
                <th scope="col">Date</th>
                <th scope="col">Purchases</th>
                <th scope="col">Refunds</th>
              </DataTableHeader>
              <tbody>
                {days.map((day) => (
                  <DayRow key={day.date} day={day} />
                ))}
              </tbody>
            </table>
          ) : undefined
        ) : undefined
      }
    >
      {days.length ? (
        <>
          <SpendingRhythm
            height={100}
            days={days}
            period={period}
            theme={theme}
            scheduler={scheduler}
            selectedId={selection.selectedId ?? null}
            onHover={selection.hover}
            onActivate={selection.pin}
          />
          <div {...stylex.props(s.selection)}>
            <span aria-live="polite">
              {selected ? (
                <>
                  {selected.date} · {formatMoneyValue(selected.spending)} purchases ·{" "}
                  {formatMoneyValue(selected.refunds)} refunds
                </>
              ) : (
                <>Net spending {formatMoneyValue(activity.netSpending)}</>
              )}
            </span>
          </div>
        </>
      ) : (
        <Text>No recorded spending.</Text>
      )}
    </ChartFrame>
  );
}
export function PlanSpending({
  activity,
  period,
  showData = true,
}: {
  activity: SpendingActivity;
  period: { startsOn: string; endsOn: string };
  showData?: boolean;
}) {
  const scopeId = useId();
  return (
    <SelectionProvider id={`spending-rhythm-${scopeId}`}>
      <Content activity={activity} period={period} showData={showData} />
    </SelectionProvider>
  );
}
