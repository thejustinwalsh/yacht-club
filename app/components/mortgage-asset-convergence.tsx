"use client";
import { DataTableHeader } from "../../packages/ui/data-table-control";
import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import type { MortgageAssetConvergenceSnapshot } from "../../packages/domain/src/mortgage-asset-convergence";
import { MortgageAssetChart } from "../../packages/charts/mortgage-asset-chart";
import { Amount, Button, ChartFrame } from "../../packages/ui";
import { tokens } from "../../packages/ui/tokens.stylex";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { formatPlanCalendarDate } from "../../packages/ui/plan-period-header";
import { SelectionProvider, useInspection, useSelection } from "./selection";
import { useAppTheme } from "./app-state";
import { useRenderCoordinator } from "./render-coordinator";

const s = stylex.create({
  frame: { containerType: "inline-size", containerName: "convergence" },
  controls: { width: "min(18rem, 100cqi)", minWidth: 0 },
  content: { display: "grid", gap: tokens.space4, minWidth: 0 },
  evidence: { display: "grid", gap: tokens.space2, minWidth: 0 },
  body: {
    display: "grid",
    gridTemplateColumns: {
      default: "10rem minmax(0, 1fr)",
      "@container convergence (max-width: 42rem)": "minmax(0, 1fr)",
    },
    gap: tokens.space4,
    alignItems: "center",
  },
  plot: { minWidth: 0 },
  plotHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: tokens.space2,
    minHeight: 44,
  },
  footer: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: tokens.space2,
  },
  metrics: {
    display: "grid",
    gridTemplateColumns: {
      default: "minmax(0, 1fr)",
      "@container convergence (max-width: 42rem)": "repeat(2, minmax(0, 1fr))",
    },
    gap: tokens.space4,
  },
  metric: { display: "grid", gap: tokens.space2, minWidth: 0 },
  label: { color: tokens.colorTextMuted, fontSize: ".8125rem" },
  date: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: ".75rem",
    margin: 0,
  },
  legend: { display: "flex", flexWrap: "wrap", gap: tokens.space4, fontSize: ".8125rem" },
  legendItem: { display: "inline-flex", alignItems: "center", gap: tokens.space2 },
  marker: { width: 20, height: 3, borderRadius: 2 },
  table: {
    width: "100%",
    textAlign: "start",
    fontVariantNumeric: "tabular-nums",
    fontSize: ".8125rem",
  },
  cell: { paddingBlock: tokens.space2, paddingInline: tokens.space1 },
  selectionAction: {
    display: "flex",
    justifyContent: "flex-end",
    alignItems: "center",
    minHeight: "2rem",
  },
});
function SampleRow({ sample }: { sample: MortgageAssetConvergenceSnapshot["samples"][number] }) {
  const behavior = useInspection(sample.date);
  return (
    <tr>
      <th scope="row" {...stylex.props(s.cell)}>
        <Button
          size="compact"
          variant={behavior.selected ? "primary" : "quiet"}
          {...behavior.props}
          aria-pressed={behavior.pinned}
        >
          {sample.date}
        </Button>
      </th>
      <td {...stylex.props(s.cell)}>{formatMoneyValue(sample.mortgagePrincipal)}</td>
      <td {...stylex.props(s.cell)}>
        {sample.afterTaxAssets ? formatMoneyValue(sample.afterTaxAssets) : "Unknown"}
      </td>
    </tr>
  );
}
function Content({
  snapshot,
  controls,
  caption,
}: {
  snapshot: MortgageAssetConvergenceSnapshot;
  controls?: ReactNode;
  caption?: ReactNode;
}) {
  const selection = useSelection();
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const sample =
    snapshot.samples.find((row) => row.date === selection.selectedId) ?? snapshot.samples[0];
  const colors = theme === "dark" ? ["#ff784f", "#b49aff"] : ["#ed4b18", "#6435d7"];
  return (
    <ChartFrame
      {...stylex.props(s.frame)}
      title="Mortgage freedom"
      action={controls ? <div {...stylex.props(s.controls)}>{controls}</div> : undefined}
      dataTable={
        <table {...stylex.props(s.table)}>
          <caption>Scenario values by date</caption>
          <DataTableHeader>
            <th>Date</th>
            <th>Mortgage principal</th>
            <th>After-tax assets</th>
          </DataTableHeader>
          <tbody>
            {snapshot.samples.map((row) => (
              <SampleRow key={row.date} sample={row} />
            ))}
          </tbody>
        </table>
      }
    >
      <div {...stylex.props(s.content)}>
        <div {...stylex.props(s.body)}>
          <div {...stylex.props(s.metrics)}>
            <div {...stylex.props(s.metric)}>
              <span {...stylex.props(s.label)}>Mortgage principal</span>
              <Amount>{formatMoneyValue(sample.mortgagePrincipal)}</Amount>
            </div>
            <div {...stylex.props(s.metric)}>
              <span {...stylex.props(s.label)}>After-tax assets</span>
              <Amount>
                {sample.afterTaxAssets ? formatMoneyValue(sample.afterTaxAssets) : "Unknown"}
              </Amount>
            </div>
          </div>
          <div {...stylex.props(s.plot)}>
            <div {...stylex.props(s.plotHeader)}>
              <p {...stylex.props(s.date)}>{formatPlanCalendarDate(sample.date)}</p>
              <Button
                variant="quiet"
                onClick={selection.clear}
                disabled={!selection.pinnedId}
                style={{ visibility: selection.pinnedId ? "visible" : "hidden" }}
              >
                Clear selection
              </Button>
            </div>
            <MortgageAssetChart
              snapshot={snapshot}
              theme={theme}
              scheduler={scheduler}
              selectedDate={selection.selectedId ?? null}
              onInspect={selection.hover}
              onActivate={selection.pin}
            />
          </div>
        </div>
        <div {...stylex.props(s.evidence)}>
          <div {...stylex.props(s.footer)}>
            <span {...stylex.props(s.label)}>First observed coverage</span>
            <Amount>
              {snapshot.firstObservedCoverageOn
                ? formatPlanCalendarDate(snapshot.firstObservedCoverageOn)!
                : snapshot.horizonStatus === "not-covered-within-horizon"
                  ? "Not reached"
                  : "Not yet known"}
            </Amount>
          </div>
          <div {...stylex.props(s.legend)}>
            {["Mortgage principal", "After-tax assets"].map((label, index) => (
              <span key={label} {...stylex.props(s.legendItem)}>
                <span
                  {...stylex.props(s.marker)}
                  style={{ backgroundColor: colors[index] }}
                  aria-hidden="true"
                />
                {label}
              </span>
            ))}
          </div>
          {snapshot.unknownDates.length > 0 && (
            <p {...stylex.props(s.date)}>
              Asset values are unavailable for {snapshot.unknownDates.length} scenario dates.
            </p>
          )}
          {caption}
        </div>
      </div>
    </ChartFrame>
  );
}
export function MortgageAssetConvergence({
  snapshot,
  controls,
  caption,
}: {
  snapshot: MortgageAssetConvergenceSnapshot;
  controls?: ReactNode;
  caption?: ReactNode;
}) {
  return (
    <SelectionProvider id={`convergence-${snapshot.scenarioId}-${snapshot.assumptionRevision}`}>
      <Content snapshot={snapshot} controls={controls} caption={caption} />
    </SelectionProvider>
  );
}
