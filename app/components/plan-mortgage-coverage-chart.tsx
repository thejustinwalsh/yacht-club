"use client";
import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import type { MortgageAssetConvergenceSnapshot } from "../../packages/domain/src/mortgage-asset-convergence";
import { MortgageAssetChart } from "../../packages/charts/mortgage-asset-chart";
import {
  DataTableDisclosure,
  DataTableHeader,
  dataTableStyles,
} from "../../packages/ui/data-table-control";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { tokens } from "../../packages/ui/tokens.stylex";
import { useAppTheme } from "./app-state";
import { useRenderCoordinator } from "./render-coordinator";
import { SelectionProvider, useSelection } from "./selection";

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space2, minWidth: 0 },
  comparison: {
    display: "grid",
    gap: tokens.space4,
    minWidth: 0,
    gridTemplateColumns: "minmax(0, 12rem) minmax(0, 1fr)",
    "@container payoff-explorer (max-width: 42rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  metrics: {
    display: "grid",
    gap: tokens.space2,
    alignContent: "center",
    minWidth: 0,
    "@container payoff-explorer (max-width: 42rem)": {
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
      gap: tokens.space3,
    },
  },
  metric: { display: "grid", gap: tokens.space1, minWidth: 0 },
  label: { color: tokens.colorTextMuted, fontSize: "0.8125rem" },
  amount: {
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.15rem, 2.4vw, 1.5rem)",
    lineHeight: 1.1,
    letterSpacing: "-.04em",
    fontVariantNumeric: "tabular-nums",
    overflowWrap: "anywhere",
  },
  legend: {
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space4,
    alignItems: "center",
    fontSize: "0.75rem",
  },
  key: { display: "flex", alignItems: "center", gap: tokens.space2 },
  swatch: { width: 24, height: 3, borderRadius: 2 },
  mortgage: { backgroundColor: tokens.colorAccent },
  funds: { backgroundColor: tokens.colorViolet },
  note: {
    margin: 0,
    color: tokens.colorTextMuted,
    fontSize: "0.75rem",
    lineHeight: 1.5,
    flex: "1 1 20rem",
  },
});

function Chart({
  snapshot,
  outcomes,
}: {
  snapshot: MortgageAssetConvergenceSnapshot;
  outcomes?: ReactNode;
}) {
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const selection = useSelection();
  const first = snapshot.samples[0];
  if (!first) return null;
  return (
    <div {...stylex.props(styles.root)} data-plan-mortgage-coverage="">
      <div {...stylex.props(styles.comparison)}>
        <div {...stylex.props(styles.metrics)}>
          <div {...stylex.props(styles.metric)}>
            <span {...stylex.props(styles.label)}>Current eligible funds</span>
            <strong {...stylex.props(styles.amount)}>
              {first.afterTaxAssets ? formatMoneyValue(first.afterTaxAssets) : "Unknown"}
            </strong>
          </div>
          <div {...stylex.props(styles.metric)}>
            <span {...stylex.props(styles.label)}>Mortgage principal</span>
            <strong {...stylex.props(styles.amount)}>
              {formatMoneyValue(first.mortgagePrincipal)}
            </strong>
          </div>
          {outcomes}
        </div>
        <MortgageAssetChart
          snapshot={snapshot}
          theme={theme}
          scheduler={scheduler}
          selectedDate={selection.pinnedId ?? null}
          onInspect={selection.hover}
          onActivate={selection.pin}
          ariaLabel="Mortgage balance and current eligible funds benchmark"
          assetsLabel="Current eligible funds"
          coverageLabel="Benchmark reached"
        />
      </div>
      <div {...stylex.props(styles.legend)}>
        <span {...stylex.props(styles.key)}>
          <span {...stylex.props(styles.swatch, styles.mortgage)} aria-hidden="true" />
          Mortgage balance
        </span>
        <span {...stylex.props(styles.key)}>
          <span {...stylex.props(styles.swatch, styles.funds)} aria-hidden="true" />
          Current eligible funds
        </span>
        <p {...stylex.props(styles.note)}>
          Current funds held constant; no future investment growth assumed.
        </p>
      </div>
    </div>
  );
}

export function PlanMortgageCoverageChart({
  snapshot,
  outcomes,
}: {
  snapshot: MortgageAssetConvergenceSnapshot;
  outcomes?: ReactNode;
}) {
  return (
    <SelectionProvider id={`plan-coverage:${snapshot.scenarioId}`}>
      <Chart snapshot={snapshot} outcomes={outcomes} />
    </SelectionProvider>
  );
}

export function PlanMortgageCoverageData({
  snapshot,
}: {
  snapshot: MortgageAssetConvergenceSnapshot;
}) {
  return (
    <DataTableDisclosure label="View comparison data">
      <table
        {...stylex.props(dataTableStyles.table)}
        aria-label="Mortgage and current eligible funds benchmark"
      >
        <DataTableHeader>
          {[
            "Date",
            "Mortgage principal",
            "Current eligible funds",
            "Mortgage less eligible funds",
          ].map((label) => (
            <th key={label} scope="col" {...stylex.props(dataTableStyles.cell)}>
              {label}
            </th>
          ))}
        </DataTableHeader>
        <tbody>
          {snapshot.samples.map((sample) => (
            <tr key={sample.date}>
              <th scope="row" {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}>
                {sample.date}
              </th>
              <td {...stylex.props(dataTableStyles.cell)}>
                {formatMoneyValue(sample.mortgagePrincipal)}
              </td>
              <td {...stylex.props(dataTableStyles.cell)}>
                {sample.afterTaxAssets ? formatMoneyValue(sample.afterTaxAssets) : "Unknown"}
              </td>
              <td {...stylex.props(dataTableStyles.cell)}>
                {sample.gap ? formatMoneyValue(sample.gap) : "Unknown"}
              </td>
              <td data-table-actions="" />
            </tr>
          ))}
        </tbody>
      </table>
    </DataTableDisclosure>
  );
}
