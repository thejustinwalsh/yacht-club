"use client";
import { useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { HouseholdInvestmentsRecord } from "../../packages/data/src/investment-client";
import { summarizeInvestmentLot } from "../../packages/domain/src/investment-rules";
import {
  calculatePortfolioExposure,
  createPortfolioExposureGroups,
  type PortfolioExposureRow,
} from "../../packages/domain/src/portfolio-exposure";
import {
  PortfolioExposureChart,
  portfolioExposureColors,
} from "../../packages/charts/portfolio-exposure-chart";
import { Button, Surface } from "../../packages/ui";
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

const s = stylex.create({
  root: { display: "grid", gap: tokens.space2, minWidth: 0 },
  heading: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: tokens.space2,
    justifyContent: "space-between",
  },
  title: { margin: 0, fontFamily: tokens.fontHeading, fontSize: "1rem", letterSpacing: "-.025em" },
  subtotal: {
    fontFamily: tokens.fontHeading,
    fontVariantNumeric: "tabular-nums",
    fontSize: "1rem",
  },
  legend: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))",
    gap: tokens.space2,
    minWidth: 0,
  },
  choice: {
    display: "flex",
    alignItems: "center",
    gap: tokens.space2,
    paddingInline: tokens.space2,
    textAlign: "start",
    minWidth: 0,
  },
  active: { backgroundColor: tokens.colorSurfaceSubtle },
  swatch: { width: 7, height: 7, flexShrink: 0, borderRadius: 2 },
  legendText: { display: "grid", gap: tokens.space1, minWidth: 0 },
  label: { overflowWrap: "anywhere", fontSize: "0.75rem" },
  share: { fontFamily: tokens.fontMono, fontSize: "0.6875rem", color: tokens.colorTextMuted },
  note: { margin: 0, fontSize: "0.75rem", color: tokens.colorTextMuted, lineHeight: 1.5 },
  tail: {
    display: "grid",
    gap: tokens.space2,
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 12rem), 1fr))",
  },
});

type Props = Readonly<{
  record: HouseholdInvestmentsRecord;
  selectedLotId: string;
  currency: string;
  evaluatedAt: string;
  disabled: boolean;
  onSelectLot: (id: string) => void;
}>;

function Content({ record, selectedLotId, currency, evaluatedAt, disabled, onSelectLot }: Props) {
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const selection = useSelection();
  const [showOther, setShowOther] = useState(false);
  const exposure = useMemo(
    () =>
      calculatePortfolioExposure({
        currency,
        rows: record.book.lots.map(({ lot }): PortfolioExposureRow => {
          const saved = record.lotSummaries.find((item) => item.lot.lot.id === lot.id);
          const summary = saved
            ? summarizeInvestmentLot({
                lot,
                quote: saved.summary.quote ?? undefined,
                evaluatedAt,
                maxAgeSeconds: saved.quoteMaxAgeSeconds,
              })
            : null;
          const value = summary?.currentMarketValue ?? null;
          return {
            lotId: lot.id,
            assetId: lot.assetId,
            currency: lot.costBasis.currency,
            value,
            unavailableReason:
              value !== null
                ? null
                : summary?.freshness === "stale"
                  ? "stale-price"
                  : "missing-price",
          };
        }),
      }),
    [record, currency, evaluatedAt],
  );
  const groups = useMemo(() => createPortfolioExposureGroups(exposure), [exposure]);
  const chartRows = useMemo(
    () => groups.map((group) => ({ id: group.id, label: group.label, minor: group.value.minor })),
    [groups],
  );
  const selectedGroup = groups.find((group) => group.lotIds.includes(selectedLotId));
  const colors = portfolioExposureColors(theme);
  const activate = (id: string) => {
    const group = groups.find((item) => item.id === id);
    if (!group || disabled) return;
    selection.pin(id);
    if (id === "other") setShowOther((visible) => !visible);
    else onSelectLot(group.lotIds.includes(selectedLotId) ? selectedLotId : group.lotIds[0]!);
  };
  const tailIds = groups.find((group) => group.id === "other")?.assetIds ?? [];
  return (
    <Surface padding="md">
      <section
        {...stylex.props(s.root)}
        aria-label="Priced holdings"
        data-portfolio-holding-mix=""
        data-priced-subtotal-minor={exposure.totalPricedValue?.minor ?? "unknown"}
      >
        <div {...stylex.props(s.heading)}>
          <h2 {...stylex.props(s.title)}>Priced holdings</h2>
          <span {...stylex.props(s.subtotal)}>
            {exposure.totalPricedValue
              ? formatMoneyValue(exposure.totalPricedValue)
              : "Prices needed"}
          </span>
        </div>
        {exposure.positions.length ? (
          <>
            <PortfolioExposureChart
              rows={chartRows}
              currency={currency}
              selectedId={selection.selectedId ?? selectedGroup?.id ?? null}
              scheduler={scheduler}
              theme={theme}
              onInspect={selection.hover}
              onActivate={activate}
            />
            <div {...stylex.props(s.legend)} aria-label="Select a priced holding">
              {groups.map((group, index) => (
                <Button
                  key={group.id}
                  variant="quiet"
                  disabled={disabled}
                  onClick={() => activate(group.id)}
                  aria-pressed={selectedGroup?.id === group.id}
                  aria-expanded={group.id === "other" ? showOther : undefined}
                  {...stylex.props(
                    s.choice,
                    (selection.selectedId ?? selectedGroup?.id) === group.id && s.active,
                  )}
                >
                  <span
                    {...stylex.props(s.swatch)}
                    style={{ backgroundColor: colors[index % colors.length] }}
                    aria-hidden="true"
                  />
                  <span {...stylex.props(s.legendText)}>
                    <span {...stylex.props(s.label)}>{group.label}</span>
                    <span {...stylex.props(s.share)}>{shareLabel(group.shareBps)}</span>
                  </span>
                </Button>
              ))}
            </div>
            {showOther && tailIds.length ? (
              <div role="group" {...stylex.props(s.tail)} aria-label="Other priced holdings">
                {exposure.positions
                  .filter((position) => tailIds.includes(position.assetId))
                  .map((position) => (
                    <Button
                      key={position.assetId}
                      variant="quiet"
                      disabled={disabled}
                      onClick={() => onSelectLot(position.lotIds[0]!)}
                    >
                      {position.assetId} · {formatMoneyValue(position.value)}
                    </Button>
                  ))}
              </div>
            ) : null}
          </>
        ) : null}
        <p {...stylex.props(s.note)}>
          Shares of the {currency} priced subtotal
          {exposure.unavailableLots.length
            ? ` · ${exposure.unavailableLots.length} ${exposure.unavailableLots.length === 1 ? "lot needs" : "lots need"} a current price`
            : ""}
          {exposure.otherCurrencyLotCount
            ? ` · ${exposure.otherCurrencyLotCount} ${exposure.otherCurrencyLotCount === 1 ? "lot in another currency" : "lots in other currencies"}`
            : ""}
          .
        </p>
        <DataTableDisclosure label="View holdings data">
          <table
            {...stylex.props(dataTableStyles.table)}
            aria-label="Priced holdings and missing observations"
          >
            <DataTableHeader>
              {["Holding", "Current value", "Priced share", "Lots"].map((label) => (
                <th scope="col" key={label} {...stylex.props(dataTableStyles.cell)}>
                  {label}
                </th>
              ))}
            </DataTableHeader>
            <tbody>
              {exposure.positions.map((position) => (
                <tr key={position.assetId}>
                  <th scope="row" {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}>
                    {position.assetId}
                  </th>
                  <td {...stylex.props(dataTableStyles.cell)}>
                    {formatMoneyValue(position.value)}
                  </td>
                  <td {...stylex.props(dataTableStyles.cell)}>{shareLabel(position.shareBps)}</td>
                  <td {...stylex.props(dataTableStyles.cell)}>{position.lotIds.length}</td>
                  <td data-table-actions="" />
                </tr>
              ))}
              {exposure.unavailableLots.map((lot) => (
                <tr key={lot.lotId}>
                  <th scope="row" {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}>
                    <Button
                      variant="quiet"
                      disabled={disabled}
                      onClick={() => onSelectLot(lot.lotId)}
                    >
                      {lot.assetId}
                    </Button>
                  </th>
                  <td {...stylex.props(dataTableStyles.cell)}>
                    {lot.reason === "stale-price" ? "Price expired" : "Price needed"}
                  </td>
                  <td {...stylex.props(dataTableStyles.cell)}>Unknown</td>
                  <td {...stylex.props(dataTableStyles.cell)}>1</td>
                  <td data-table-actions="" />
                </tr>
              ))}
            </tbody>
          </table>
        </DataTableDisclosure>
      </section>
    </Surface>
  );
}

function shareLabel(bps: number | null): string {
  return bps === null ? "—" : `${Math.floor(bps / 100)}.${String(bps % 100).padStart(2, "0")}%`;
}

export function PortfolioHoldingMix(props: Props) {
  return (
    <SelectionProvider id={`portfolio-mix:${props.record.householdId}:${props.currency}`}>
      <Content {...props} />
    </SelectionProvider>
  );
}
