"use client";

import * as stylex from "@stylexjs/stylex";
import type { HouseholdStrategy } from "../../packages/domain/src/household-strategy";
import {
  projectBudgetBreakdown,
  projectBudgetCommitments,
  type BudgetPeriodContext,
  type BudgetBreakdownGroup,
  type BudgetBreakdownAllocation,
} from "../../packages/charts/budget-breakdown-geometry";
import { BudgetBreakdownRing } from "../../packages/charts/budget-breakdown";
import { tokens } from "../../packages/ui/tokens.stylex";
import { formatMoneyValue } from "../../packages/ui/money-input";
import {
  DataTableDisclosure,
  DataTableHeader,
  dataTableStyles,
} from "../../packages/ui/data-table-control";
import { useInspection, useSelection } from "./selection";
import { useRenderCoordinator } from "./render-coordinator";
import { useAppTheme } from "./app-state";

const styles = stylex.create({
  root: {
    containerType: "inline-size",
    containerName: "budget-breakdown",
    display: "grid",
    gap: tokens.space3,
    minWidth: 0,
    paddingBottom: tokens.space4,
    borderBottom: `1px solid ${tokens.colorBorder}`,
  },
  heading: {
    display: "flex",
    justifyContent: "space-between",
    gap: tokens.space3,
    flexWrap: "wrap",
    alignItems: "baseline",
  },
  title: { fontFamily: tokens.fontHeading, fontWeight: 600, fontSize: "1rem" },
  period: {
    fontFamily: tokens.fontMono,
    fontSize: ".6875rem",
    color: tokens.colorTextMuted,
  },
  composition: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 15rem) minmax(0, 1fr)",
    alignItems: "center",
    gap: tokens.space5,
    "@container budget-breakdown (min-width: 19.001rem) and (max-width: 30rem)": {
      gridTemplateColumns: "minmax(0, 9rem) minmax(0, 1fr)",
      alignItems: "start",
      gap: tokens.space3,
    },
    "@container budget-breakdown (max-width: 19rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
      gap: tokens.space3,
    },
  },
  plot: {
    position: "relative",
    maxWidth: 240,
    width: "100%",
    justifySelf: "center",
    "@container budget-breakdown (max-width: 30rem)": { maxWidth: 144 },
  },
  overviewComposition: {
    gridTemplateColumns: "minmax(0, 10rem) minmax(0, 1fr)",
    gap: tokens.space3,
    "@container budget-breakdown (max-width: 19rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  overviewPlot: { maxWidth: 160 },
  overviewSummary: { display: "grid", gap: tokens.space1 },
  overviewGroups: { gridTemplateColumns: "minmax(0, 1fr)" },
  overviewRoot: { gap: tokens.space2, paddingBottom: 0, borderBottomWidth: 0 },
  overviewCenter: { display: "none" },
  center: {
    position: "absolute",
    inset: "28% 15%",
    pointerEvents: "none",
    display: "grid",
    alignContent: "center",
    textAlign: "center",
    gap: tokens.space1,
    minWidth: 0,
    "@container budget-breakdown (max-width: 30rem)": { display: "none" },
  },
  compactSummary: {
    display: "none",
    minWidth: 0,
    "@container budget-breakdown (max-width: 30rem)": {
      display: "grid",
      gap: tokens.space1,
    },
  },
  amount: {
    fontFamily: tokens.fontHero,
    fontSize: "clamp(1.25rem, 2.4vw, 1.9rem)",
    lineHeight: 1.1,
    fontVariantNumeric: "tabular-nums",
    overflowWrap: "anywhere",
    "@container budget-breakdown (max-width: 30rem)": { fontSize: "1.9rem" },
  },
  label: {
    color: tokens.colorTextMuted,
    fontSize: ".6875rem",
    lineHeight: 1.3,
  },
  groups: {
    display: "grid",
    gap: tokens.space1,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    "@container budget-breakdown (max-width: 38rem)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  choice: {
    display: "grid",
    gridTemplateColumns: "8px minmax(0, 1fr) auto",
    gap: tokens.space3,
    alignItems: "center",
    textAlign: "start",
    appearance: "none",
    borderStyle: "none",
    borderWidth: 0,
    borderRadius: tokens.radiusSm,
    backgroundColor: "transparent",
    color: tokens.colorText,
    padding: tokens.space2,
    minHeight: 44,
    cursor: "pointer",
    font: "inherit",
    ":hover": { backgroundColor: tokens.colorSurfaceRaised },
    ":focus-visible": {
      outlineColor: tokens.colorFocus,
      outlineStyle: "solid",
      outlineWidth: 2,
      outlineOffset: 2,
    },
    "@container budget-breakdown (max-width: 30rem)": {
      gridTemplateColumns: "8px minmax(0, 1fr)",
      columnGap: tokens.space2,
      rowGap: tokens.space1,
      paddingBlock: tokens.space1,
      paddingInline: tokens.space1,
    },
  },
  selected: { backgroundColor: tokens.colorSurfaceRaised },
  swatch: {
    width: 6,
    height: 24,
    borderRadius: 2,
    "@container budget-breakdown (max-width: 30rem)": { gridRow: "1 / 3" },
  },
  groupLabel: {
    fontSize: ".8125rem",
    fontWeight: 500,
    minWidth: 0,
    overflowWrap: "anywhere",
  },
  groupMoney: {
    fontFamily: tokens.fontHeading,
    fontSize: ".875rem",
    fontVariantNumeric: "tabular-nums",
    minWidth: 0,
    overflowWrap: "anywhere",
    "@container budget-breakdown (max-width: 30rem)": { gridColumn: 2 },
  },
  details: { display: "grid", gap: tokens.space2, minWidth: 0 },
  info: { color: tokens.colorTextMuted, fontSize: ".75rem", margin: 0 },
  payroll: {
    paddingTop: tokens.space2,
    color: tokens.colorTextMuted,
    fontSize: ".8125rem",
    display: "flex",
    flexWrap: "wrap",
    gap: tokens.space3,
  },
  allocationDetails: { display: "grid", gap: 0, minWidth: 0, marginTop: tokens.space2 },
  allocationHeading: {
    margin: 0,
    paddingBlock: tokens.space2,
    fontFamily: tokens.fontMono,
    color: tokens.colorTextMuted,
    fontSize: ".6875rem",
    textTransform: "uppercase",
    letterSpacing: ".06em",
  },
  allocationRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    alignItems: "center",
    gap: tokens.space3,
    minWidth: 0,
    paddingBlock: tokens.space2,
    borderTop: `1px solid ${tokens.colorBorder}`,
  },
  allocationLabel: {
    minWidth: 0,
    fontSize: ".8125rem",
    fontWeight: 500,
    overflowWrap: "anywhere",
  },
  allocationMeta: {
    marginTop: "2px",
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: ".625rem",
    lineHeight: 1.35,
  },
  allocationAmount: {
    fontFamily: tokens.fontHeading,
    fontSize: ".875rem",
    fontVariantNumeric: "tabular-nums",
    textAlign: "end",
    whiteSpace: "nowrap",
  },
});
const palette = {
  dark: {
    obligation: "#FF784F",
    debt: "#F070A6",
    "mortgage-principal": "#B49AFF",
    reserve: "#D9EF24",
    investment: "#58CAD0",
    "budget-category": "#D9EF24",
  },
  light: {
    obligation: "#ED4B18",
    debt: "#BD3F79",
    "mortgage-principal": "#6435D7",
    reserve: "#718000",
    investment: "#198B9B",
    "budget-category": "#718000",
  },
};
function BudgetChoice({
  group,
  currency,
  color,
}: {
  group: BudgetBreakdownGroup;
  currency: string;
  color: string;
}) {
  const inspection = useInspection(group.kind);
  return (
    <button
      type="button"
      {...inspection.props}
      {...stylex.props(styles.choice, inspection.selected && styles.selected)}
      aria-pressed={inspection.pinned}
      data-budget-group={group.kind}
    >
      <span
        {...stylex.props(styles.swatch)}
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
      <span {...stylex.props(styles.groupLabel)}>{group.label}</span>
      <span
        {...stylex.props(styles.groupMoney)}
        aria-label={group.unresolvedCount && group.minor === "0" ? "Unknown amount" : undefined}
      >
        {group.unresolvedCount && group.minor === "0"
          ? "?"
          : group.unresolvedCount
            ? `${formatMoneyValue({ currency, minor: group.minor })} + ?`
            : formatMoneyValue({ currency, minor: group.minor })}
      </span>
    </button>
  );
}

function BudgetAllocationRow({
  allocation,
  currency,
}: {
  allocation: BudgetBreakdownAllocation;
  currency: string;
}) {
  const amount =
    allocation.minor === "0" && allocation.unresolvedCount > 0
      ? "?"
      : `${formatMoneyValue({ currency, minor: allocation.minor })}${allocation.unresolvedCount ? " + ?" : ""}`;
  const kindLabel = {
    obligation: "Commitment",
    debt: "Debt payoff",
    "mortgage-principal": "Extra principal",
    reserve: "Reserve",
    investment: "Investing",
    "budget-category": "Category",
  }[allocation.kind];
  const fundingLabel =
    allocation.funding === "available-cash" ? "Available cash" : "Payroll withheld";
  return (
    <div {...stylex.props(styles.allocationRow)} data-budget-allocation={allocation.allocationId}>
      <div>
        <div {...stylex.props(styles.allocationLabel)}>{allocation.label}</div>
        <div {...stylex.props(styles.allocationMeta)}>
          {kindLabel} · {fundingLabel}
          {allocation.unresolvedCount ? ` · ${allocation.unresolvedCount} unresolved` : ""}
        </div>
      </div>
      <strong {...stylex.props(styles.allocationAmount)}>{amount}</strong>
    </div>
  );
}
export function BudgetBreakdown({
  strategy,
  context,
  currency,
  showData = true,
  compact = false,
}: {
  strategy: HouseholdStrategy | null;
  context: BudgetPeriodContext;
  currency: string;
  showData?: boolean;
  compact?: boolean;
}) {
  const projection = strategy
    ? projectBudgetBreakdown(strategy, context)
    : projectBudgetCommitments(currency, context);
  const selection = useSelection();
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const selected = projection.cashGroups.find((group) => group.kind === selection.selectedId);
  // Hover and focus inspect the ring in place. Expand rows only after activation
  // so pointer movement cannot change the target's geometry during a click.
  const pinned = projection.cashGroups.find((group) => group.kind === selection.pinnedId);
  const pinnedAllocations = pinned
    ? projection.allocations.filter((allocation) => allocation.kind === pinned.kind)
    : [];
  const groups = projection.cashGroups.filter(
    (group) => BigInt(group.minor) > 0n || group.unresolvedCount > 0,
  );
  const inspectedMinor = selected?.minor ?? projection.cashTotal;
  const inspectedUnresolved = selected?.unresolvedCount ?? projection.cashUnresolvedCount;
  const amountUnknown = inspectedMinor === "0" && inspectedUnresolved > 0;
  const summaryLabel =
    (selected?.unresolvedCount ? `Known ${selected.label.toLowerCase()}` : selected?.label) ??
    (!strategy
      ? "Known commitments"
      : projection.cashUnresolvedCount
        ? "Known cash targets"
        : "Cash targets");
  const summaryAmount = amountUnknown
    ? "?"
    : !strategy && projection.cashTotal === "0"
      ? "—"
      : formatMoneyValue({ currency: projection.currency, minor: inspectedMinor });
  const dateLabel = (value: string) =>
    new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return (
    <div
      {...stylex.props(styles.root, compact && styles.overviewRoot)}
      data-budget-breakdown
      data-patch-narration-target="budget"
      data-budget-revision={projection.strategyRevision}
      data-budget-cash-minor={projection.cashTotal}
      data-budget-payroll-minor={projection.payrollTotal}
      data-budget-ring-state={projection.ringState}
    >
      <div {...stylex.props(styles.heading)}>
        {compact ? null : (
          <span {...stylex.props(styles.title)}>
            {strategy ? "Planned allocations" : "Commitments this period"}
          </span>
        )}
        <span {...stylex.props(styles.period)}>
          {dateLabel(context.period.startsOn)} – {dateLabel(context.period.endsOn)}
        </span>
      </div>
      {!compact ? (
        <div
          {...stylex.props(styles.compactSummary, compact && styles.overviewSummary)}
          aria-live="polite"
          aria-atomic="true"
        >
          <span {...stylex.props(styles.label)}>{summaryLabel}</span>
          <strong
            {...stylex.props(styles.amount)}
            aria-label={amountUnknown ? "Unknown amount" : undefined}
          >
            {summaryAmount}
          </strong>
        </div>
      ) : null}
      <div {...stylex.props(styles.composition, compact && styles.overviewComposition)}>
        <div {...stylex.props(styles.plot, compact && styles.overviewPlot)}>
          <BudgetBreakdownRing
            segments={projection.segments.map((segment) => ({
              ...segment,
              color: palette[theme][segment.kind],
            }))}
            theme={theme}
            scheduler={scheduler}
            selectedId={selection.selectedId ?? null}
            onHover={selection.hover}
            onFocus={selection.focus}
            onActivate={(id) => selection.pin(selection.pinnedId === id ? null : id)}
            onClear={selection.clear}
          />
          <div
            {...stylex.props(styles.center, compact && styles.overviewCenter)}
            aria-live="polite"
            aria-atomic="true"
          >
            <span {...stylex.props(styles.label)}>{summaryLabel}</span>
            <strong
              {...stylex.props(styles.amount)}
              aria-label={amountUnknown ? "Unknown amount" : undefined}
            >
              {summaryAmount}
            </strong>
          </div>
        </div>
        <div {...stylex.props(styles.details)}>
          {compact ? (
            <div {...stylex.props(styles.overviewSummary)} aria-live="polite" aria-atomic="true">
              <span {...stylex.props(styles.label)}>{summaryLabel}</span>
              <strong
                {...stylex.props(styles.amount)}
                aria-label={amountUnknown ? "Unknown amount" : undefined}
              >
                {summaryAmount}
              </strong>
            </div>
          ) : null}
          <div {...stylex.props(styles.groups, compact && styles.overviewGroups)}>
            {groups.map((group) => (
              <BudgetChoice
                key={group.kind}
                group={group}
                currency={projection.currency}
                color={palette[theme][group.kind]}
              />
            ))}
          </div>
          {!groups.length ? (
            <p {...stylex.props(styles.info)}>
              {strategy ? "No allocations due" : "No allocations"}
            </p>
          ) : null}
          {projection.cashUnresolvedCount > 0 ? (
            <p {...stylex.props(styles.info)}>
              {projection.cashUnresolvedCount} unresolved · known amounts shown
            </p>
          ) : null}
          {BigInt(projection.payrollTotal) > 0n || projection.payrollUnresolvedCount > 0 ? (
            <div {...stylex.props(styles.payroll)}>
              <span>Payroll withheld</span>
              <strong>
                {formatMoneyValue({
                  currency: projection.currency,
                  minor: projection.payrollTotal,
                })}
                {projection.payrollUnresolvedCount ? " + unknown" : ""}
              </strong>
            </div>
          ) : null}
          {!compact && pinned && pinnedAllocations.length ? (
            <section
              {...stylex.props(styles.allocationDetails)}
              aria-label={`${pinned.label} period allocations`}
            >
              <h3 {...stylex.props(styles.allocationHeading)}>{pinned.label}</h3>
              {pinnedAllocations.map((allocation) => (
                <BudgetAllocationRow
                  key={allocation.allocationId}
                  allocation={allocation}
                  currency={projection.currency}
                />
              ))}
            </section>
          ) : null}
        </div>
      </div>
      {showData ? (
        <DataTableDisclosure label="View budget data">
          <table {...stylex.props(dataTableStyles.table)} aria-label="Period budget amounts">
            <DataTableHeader>
              {["Category", "Funding", "Known planned amount", "Unresolved"].map((label) => (
                <th
                  key={label}
                  scope="col"
                  {...stylex.props(dataTableStyles.cell, dataTableStyles.header)}
                >
                  {label}
                </th>
              ))}
            </DataTableHeader>
            <tbody>
              {[
                ...projection.cashGroups.map((group) => ({
                  ...group,
                  funding: "Available cash",
                })),
                ...projection.payrollGroups.map((group) => ({
                  ...group,
                  funding: "Payroll withheld",
                })),
              ]
                .filter(
                  (group) =>
                    group.ruleIds.length > 0 ||
                    BigInt(group.minor) > 0n ||
                    group.unresolvedCount > 0,
                )
                .map((group) => (
                  <tr key={`${group.funding}:${group.kind}`}>
                    <th
                      scope="row"
                      {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}
                    >
                      {group.label}
                    </th>
                    <td {...stylex.props(dataTableStyles.cell)}>{group.funding}</td>
                    <td {...stylex.props(dataTableStyles.cell)}>
                      {formatMoneyValue({
                        currency: projection.currency,
                        minor: group.minor,
                      })}
                    </td>
                    <td {...stylex.props(dataTableStyles.cell)}>{group.unresolvedCount}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </DataTableDisclosure>
      ) : null}
    </div>
  );
}
