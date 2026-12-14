"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";
import Link from "next/link";
import {
  createMortgageClient,
  mortgagePayoffView,
  type MortgagePayoffRecord,
} from "../../packages/data/src/mortgage-client";
import type { MortgagePayoffRequest } from "../../packages/domain/src/mortgage-payoff-request";
import { MortgagePayoffChart } from "../../packages/charts/mortgage-payoff-chart";
import { Button, Cluster, MoneyField } from "../../packages/ui";
import { PendingSignal } from "../../packages/ui/pending-feedback";
import { DataTableHeader, DataTableDisclosure } from "../../packages/ui/data-table-control";
import { tokens } from "../../packages/ui/tokens.stylex";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { SelectionProvider, useInspection, useSelection } from "./selection";
import { useRenderCoordinator } from "./render-coordinator";
import { useAppTheme } from "./app-state";
import type { HouseholdInvestmentCoverageRecord } from "../../packages/data/src/saved-investment-coverage-client";
import type { MoneyDto } from "../../packages/domain/src/money";
import { createMortgageCoverageBenchmark } from "../../packages/domain/src/mortgage-coverage-benchmark";
import {
  PlanMortgageCoverageChart,
  PlanMortgageCoverageData,
} from "./plan-mortgage-coverage-chart";

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space5, minWidth: 0 },
  planRoot: { gap: tokens.space2 },
  planExplorer: { containerName: "payoff-explorer", containerType: "inline-size" },
  planComparison: {
    gridTemplateColumns: "minmax(0, 1fr)",
    "@container payoff-explorer (min-width: 42rem)": {
      gridTemplateColumns: "minmax(10rem, 12rem) minmax(0, 1fr)",
      columnGap: tokens.space4,
    },
  },
  heading: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.5rem",
    letterSpacing: "-0.035em",
    margin: 0,
  },
  form: { display: "grid", gap: tokens.space3, minWidth: 0 },
  toolForm: { maxWidth: "36rem" },
  formRow: {
    alignItems: "end",
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "minmax(0, 1fr) auto",
    "@media (max-width: 34rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  compareButton: {
    alignSelf: "start",
    marginBlockStart: "1.75rem",
    "@media (max-width: 34rem)": { marginBlockStart: 0 },
  },
  chartFrame: { display: "grid", gap: tokens.space3, minWidth: 0 },
  planChartFrame: {
    gap: tokens.space2,
    gridColumn: 1,
    gridRow: 2,
    "@container payoff-explorer (min-width: 42rem)": {
      gridColumn: 2,
      gridRow: 1,
    },
  },
  chartMeta: {
    color: tokens.colorTextMuted,
    display: "flex",
    flexWrap: "wrap",
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    justifyContent: "space-between",
    gap: tokens.space2,
  },
  metrics: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    "@media (max-width: 38rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  planMetrics: {
    alignContent: "start",
    gap: tokens.space2,
    gridColumn: 1,
    gridRow: 1,
    "@media (max-width: 38rem)": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
    "@container payoff-explorer (min-width: 42rem)": {
      gridColumn: 1,
      gridRow: 1,
      gridTemplateColumns: "minmax(0, 1fr)",
      alignContent: "center",
      gap: tokens.space2,
    },
  },
  planFinalMetric: { "@media (max-width: 38rem)": { gridColumn: "1 / -1" } },
  planChoices: {
    gap: tokens.space2,
    gridColumn: 1,
    gridRow: 3,
    "@container payoff-explorer (min-width: 42rem)": {
      gridColumn: 2,
      gridRow: 2,
      alignSelf: "start",
    },
  },
  planMetricValue: {
    fontSize: "clamp(1.05rem, 2vw, 1.35rem)",
    lineHeight: 1.15,
    overflowWrap: "anywhere",
  },
  planFullWidth: { gridColumn: "1 / -1" },
  metric: { display: "grid", gap: tokens.space1, minWidth: 0 },
  metricLabel: { color: tokens.colorTextMuted, fontSize: "0.8125rem" },
  metricValue: {
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.15rem, 3vw, 1.6rem)",
    fontVariantNumeric: "tabular-nums",
    lineHeight: 1.05,
  },
  disclosureGroup: { display: "grid", gap: tokens.space2 },
  swatch: {
    display: "inline-block",
    width: 10,
    height: 10,
    borderRadius: "50%",
    marginInlineEnd: tokens.space2,
  },
  baseline: { backgroundColor: tokens.colorAccent },
  accelerated: { backgroundColor: tokens.colorViolet },
  rows: { padding: 0, margin: 0, listStyle: "none" },
  note: {
    margin: 0,
    color: tokens.colorTextMuted,
    fontSize: "0.875rem",
    lineHeight: 1.5,
  },
  disclosure: { cursor: "pointer", minHeight: 44, paddingBlock: tokens.space3 },
  scroll: { minWidth: 0 },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "0.8125rem",
    fontVariantNumeric: "tabular-nums",
  },
  cell: {
    padding: tokens.space2,
    textAlign: "start",
    whiteSpace: "nowrap",
    borderBottom: `1px solid ${tokens.colorBorder}`,
  },
});

function SeriesChoice({
  id,
  children,
  active,
}: {
  id: "baseline" | "accelerated";
  children: string;
  active?: boolean;
}) {
  const behavior = useInspection(id);
  return (
    <Button
      size="compact"
      variant={(active ?? behavior.selected) ? "primary" : "quiet"}
      {...behavior.props}
      aria-pressed={active ?? behavior.pinned}
      aria-label={id === "baseline" ? "Scheduled payments" : "With extra principal"}
    >
      <span {...stylex.props(styles.swatch, styles[id])} aria-hidden="true" />
      {children}
    </Button>
  );
}

function Comparison({
  result,
  showAssumptions = true,
  planMode = false,
  extraUtility,
  coverageControls,
  coverageEvidence,
  statementOn,
  openingPrincipal,
}: {
  result: MortgagePayoffRecord;
  showAssumptions?: boolean;
  planMode?: boolean;
  extraUtility?: ReactNode;
  coverageControls?: ReactNode;
  coverageEvidence?: HouseholdInvestmentCoverageRecord | null;
  statementOn?: string;
  openingPrincipal?: MoneyDto;
}) {
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const selection = useSelection();
  if (result.status !== "available" || !result.comparison)
    return (
      <p role="status">
        {result.unavailableReasons.includes("strategy-revision-conflict")
          ? "Your budget changed. Reload to see the current saved payments."
          : result.unavailableReasons.includes("strategy-missing-percentage-base")
            ? "Your extra payment is a percentage of income. Its payoff date is unknown until those payment amounts are known."
            : result.unavailableReasons.includes("strategy-missing-income-schedule")
              ? "Add the pay schedule linked to your mortgage allocation to project your extra payments."
              : result.unavailableReasons.includes("strategy-currency-mismatch")
                ? "Your budget and mortgage use different currencies. Review their saved currencies before comparing."
                : "The saved evidence no longer supports this comparison. Reload and review the statement and loan terms."}
      </p>
    );
  const { baseline, accelerated, comparison } = result.comparison;
  const firstRow = baseline.rows[0] ?? accelerated.rows[0];
  const selected =
    selection.selectedId === "baseline" || selection.selectedId === "accelerated"
      ? selection.selectedId
      : null;
  const currentCoverage =
    coverageEvidence?.householdId === result.householdId &&
    coverageEvidence.snapshot?.investmentCoverage?.mortgageId === result.mortgageId &&
    coverageEvidence.snapshot.revision === result.strategyRevision &&
    coverageEvidence.result.status === "estimated"
      ? coverageEvidence
      : null;
  const benchmark =
    planMode &&
    result.projectionMode === "saved-strategy" &&
    statementOn &&
    openingPrincipal &&
    result.strategyRevision !== null
      ? createMortgageCoverageBenchmark({
          mortgageId: result.mortgageId,
          strategyRevision: result.strategyRevision,
          statementRevision: result.statementRevision,
          statementOn,
          openingPrincipal,
          projection: selection.pinnedId === "baseline" ? baseline : accelerated,
          coverage: currentCoverage?.result.coverage?.allocatedToGoal
            ? {
                strategyRevision: currentCoverage.result.provenance.strategyRevision,
                statementRevision: currentCoverage.result.provenance.mortgageStatementRevision,
                evaluatedAt: currentCoverage.result.provenance.evaluatedAt,
                expiresAt: currentCoverage.expiresAt,
                alreadyAllocatedToGoal: currentCoverage.result.coverage.alreadyAllocatedToGoal,
                allocatedToGoal: currentCoverage.result.coverage.allocatedToGoal,
              }
            : null,
          // The coverage loader publishes only fresh evidence and clears it at expiry.
          now: currentCoverage?.result.provenance.evaluatedAt ?? "",
        })
      : null;
  const outcomes = (
    <>
      {!planMode ? (
        <div
          {...stylex.props(styles.metric)}
          data-payoff-outcome="scheduled"
          data-payoff-value={baseline.payoffOn ?? baseline.status}
        >
          <span {...stylex.props(styles.metricLabel)}>
            {planMode ? "Scheduled" : "Scheduled payoff"}
          </span>
          <strong {...stylex.props(styles.metricValue, planMode && styles.planMetricValue)}>
            {baseline.payoffOn ??
              (baseline.status === "non-amortizing" ? "Payment too low" : "Beyond horizon")}
          </strong>
        </div>
      ) : null}
      <div
        {...stylex.props(styles.metric)}
        data-payoff-outcome="planned"
        data-payoff-value={accelerated.payoffOn ?? accelerated.status}
      >
        <span {...stylex.props(styles.metricLabel)}>
          {planMode ? "Planned payoff" : "With extra principal"}
        </span>
        <strong {...stylex.props(styles.metricValue, planMode && styles.planMetricValue)}>
          {accelerated.payoffOn ??
            (accelerated.status === "non-amortizing" ? "Payment too low" : "Beyond horizon")}
        </strong>
      </div>
      <div
        {...stylex.props(styles.metric, planMode && !benchmark ? styles.planFinalMetric : null)}
        data-payoff-outcome="savings"
        data-payoff-value={
          comparison
            ? `${comparison.interestSaved.currency}:${comparison.interestSaved.minor}:${comparison.paymentsSaved}`
            : "unavailable"
        }
      >
        <span {...stylex.props(styles.metricLabel)}>
          {planMode ? "Interest saved" : "Interest saved · payments fewer"}
        </span>
        <strong {...stylex.props(styles.metricValue, planMode && styles.planMetricValue)}>
          {comparison
            ? `${formatMoneyValue(comparison.interestSaved)}${planMode ? "" : ` · ${comparison.paymentsSaved}`}`
            : "Unavailable"}
        </strong>
        {planMode && comparison ? (
          <span {...stylex.props(styles.metricLabel)}>
            {comparison.paymentsSaved} fewer payments
          </span>
        ) : null}
      </div>
    </>
  );
  return (
    <div
      {...stylex.props(
        styles.root,
        planMode && styles.planRoot,
        planMode && !benchmark && styles.planComparison,
      )}
    >
      {benchmark ? (
        <PlanMortgageCoverageChart snapshot={benchmark} outcomes={outcomes} />
      ) : (
        <div {...stylex.props(styles.chartFrame, planMode ? styles.planChartFrame : null)}>
          {!planMode ? (
            <p className="sr-only">
              Projected principal · {firstRow ? formatMoneyValue(firstRow.openingPrincipal) : "0"}
            </p>
          ) : null}
          <MortgagePayoffChart
            baseline={baseline}
            accelerated={accelerated}
            theme={theme}
            scheduler={scheduler}
            selected={selected}
            height={planMode ? 200 : 300}
            onInspectSeries={(series, action) => {
              if (action === "hover") selection.hover(series);
              else if (action === "focus") selection.focus(series);
              else selection.pin(series);
            }}
          />
          <div className="sr-only">
            <span>Before {firstRow?.paymentOn}</span>
            <span>0 · {baseline.payoffOn ?? "Horizon"}</span>
          </div>
        </div>
      )}
      <Cluster
        className={planMode && !benchmark ? stylex.props(styles.planChoices).className : undefined}
      >
        <SeriesChoice
          id="baseline"
          active={benchmark ? selection.pinnedId === "baseline" : undefined}
        >
          {planMode ? "Scheduled" : "Scheduled payments"}
        </SeriesChoice>
        <SeriesChoice
          id="accelerated"
          active={benchmark ? selection.pinnedId !== "baseline" : undefined}
        >
          {planMode ? "Planned" : "With extra principal"}
        </SeriesChoice>
      </Cluster>
      {!benchmark ? (
        <div
          {...stylex.props(styles.metrics, planMode && !benchmark ? styles.planMetrics : null)}
          aria-label="Payoff outcomes"
        >
          {planMode && !benchmark ? (
            <div {...stylex.props(styles.metric)}>
              <span {...stylex.props(styles.metricLabel)}>Mortgage principal</span>
              <strong {...stylex.props(styles.metricValue, styles.planMetricValue)}>
                {firstRow ? formatMoneyValue(firstRow.openingPrincipal) : "Unknown"}
              </strong>
            </div>
          ) : null}
          {outcomes}
        </div>
      ) : null}
      {!planMode &&
      accelerated.model.extraPrincipalPolicy === "dated-events-on-next-contractual-payment" ? (
        <p {...stylex.props(styles.note)}>
          Budgeted extra payments apply at the next scheduled mortgage payment in this projection.
          Interest is calculated monthly.
        </p>
      ) : null}
      {!planMode ? (
        <div {...stylex.props(styles.disclosureGroup)}>
          {benchmark ? <PlanMortgageCoverageData snapshot={benchmark} /> : null}
          {showAssumptions ? (
            <details>
              <summary {...stylex.props(styles.disclosure)}>Calculation details</summary>
              <p {...stylex.props(styles.note)}>
                Uses the confirmed note rate and scheduled payments from the saved statement.
                Payment history is not independently verified; this is not a servicer payoff quote.
                Property taxes, insurance and other charges continue outside the principal schedule.
              </p>
            </details>
          ) : null}
          <DataTableDisclosure label="Payment schedule">
            <div
              {...stylex.props(styles.scroll)}
              tabIndex={0}
              role="region"
              aria-label="Extra-principal payment schedule"
            >
              <table {...stylex.props(styles.table)}>
                <caption hidden>
                  With extra principal · {result.extraMonthlyPrincipal.currency}
                </caption>
                <DataTableHeader>
                  {[
                    "Payment date",
                    "Principal & interest",
                    "Extra principal",
                    "Interest",
                    "Principal remaining",
                    ...(result.projectionMode === "saved-strategy"
                      ? ["Budgeted contributions"]
                      : []),
                  ].map((label) => (
                    <th key={label} scope="col" {...stylex.props(styles.cell)}>
                      {label}
                    </th>
                  ))}
                </DataTableHeader>
                <tbody>
                  {accelerated.rows.map((row) => (
                    <tr key={row.paymentOn}>
                      <th scope="row" {...stylex.props(styles.cell)}>
                        {row.paymentOn}
                      </th>
                      {[
                        row.scheduledPI,
                        row.extraPrincipal,
                        row.interest,
                        row.closingPrincipal,
                      ].map((amount, index) => (
                        <td key={index} {...stylex.props(styles.cell)}>
                          {formatMoneyValue(amount)}
                        </td>
                      ))}
                      {result.projectionMode === "saved-strategy" ? (
                        <td {...stylex.props(styles.cell)}>
                          {row.appliedExtraPrincipalEvents
                            ?.map((event) => `${event.on}: ${formatMoneyValue(event.amount)}`)
                            .join("; ") || "—"}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DataTableDisclosure>
          {extraUtility}
          {coverageControls}
        </div>
      ) : null}
      {planMode ? coverageControls : null}
    </div>
  );
}

export function MortgagePayoffExplorer({
  request,
  initialExtraMinor = "0",
  planMode = false,
  savedStrategyRevision,
  coverageEvidence,
  statementOn,
  openingPrincipal,
  coverageControls,
}: {
  initialExtraMinor?: string;
  planMode?: boolean;
  savedStrategyRevision?: number;
  coverageEvidence?: HouseholdInvestmentCoverageRecord | null;
  statementOn?: string;
  openingPrincipal?: MoneyDto;
  /** Plan's coverage editor shares the compact mortgage tools row. */
  coverageControls?: ReactNode;
  request: Pick<
    MortgagePayoffRequest,
    "householdId" | "mortgageId" | "statementRevision" | "termsRevision"
  > & {
    currency: string;
  };
}) {
  const [client] = useState(createMortgageClient);
  const [extra, setExtra] = useState<string | null>(initialExtraMinor);
  const [result, setResult] = useState<MortgagePayoffRecord | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSequence = useRef(0);
  const { householdId, mortgageId, statementRevision, termsRevision, currency } = request;
  const compare = useCallback(
    async (extraMinor: string | null) => {
      if (extraMinor !== null && (!/^\d+$/.test(extraMinor) || BigInt(extraMinor) < 0n)) {
        setError("Enter zero or a positive extra principal amount.");
        return;
      }
      const sequence = ++requestSequence.current;
      setPending(true);
      setError(null);
      try {
        const refs = await client.request(
          {
            mortgagePayoff: {
              args: {
                householdId,
                mortgageId,
                statementRevision,
                termsRevision,
                ...(extraMinor === null
                  ? { mode: "saved-strategy", strategyRevision: savedStrategyRevision ?? 0 }
                  : { extraMonthlyPrincipal: { currency, minor: extraMinor } }),
              },
              view: mortgagePayoffView,
            },
          },
          { mode: "network-only" },
        );
        const read = await client.readView<
          MortgagePayoffRecord,
          ViewSelection<typeof mortgagePayoffView>,
          typeof mortgagePayoffView
        >(mortgagePayoffView, refs.mortgagePayoff);
        if (sequence === requestSequence.current) setResult(read.data);
      } catch (reason) {
        if (sequence === requestSequence.current)
          setError(
            reason instanceof Error ? reason.message : "The comparison could not be loaded.",
          );
      } finally {
        if (sequence === requestSequence.current) setPending(false);
      }
    },
    [
      client,
      currency,
      householdId,
      mortgageId,
      statementRevision,
      termsRevision,
      savedStrategyRevision,
    ],
  );
  useEffect(() => {
    void compare(savedStrategyRevision === undefined ? initialExtraMinor : null);
    return () => {
      requestSequence.current += 1;
    };
  }, [compare, initialExtraMinor, savedStrategyRevision]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (extra !== null) await compare(extra);
  };
  const controls = (
    <form onSubmit={submit} {...stylex.props(styles.form, !planMode && styles.toolForm)}>
      <div {...stylex.props(styles.formRow)}>
        <MoneyField
          label="Monthly extra principal (what-if)"
          currency={request.currency}
          minor={extra}
          disabled={pending}
          onChange={(value) => {
            setExtra(value);
            setError(null);
          }}
        />
        <Button
          type="submit"
          disabled={pending || extra === null}
          {...stylex.props(styles.compareButton)}
        >
          {pending ? "Comparing…" : "Compare"}
        </Button>
      </div>
    </form>
  );
  return (
    <section
      aria-label="Payoff comparison"
      data-patch-narration-target="mortgage"
      {...stylex.props(styles.root, planMode && styles.planRoot, planMode && styles.planExplorer)}
    >
      {!planMode ? <h2 {...stylex.props(styles.heading)}>Payoff comparison</h2> : null}
      {!planMode ? controls : null}
      {error ? <p role="alert">{error}</p> : null}
      {result &&
      savedStrategyRevision !== undefined &&
      result.projectionMode !== "saved-strategy" ? (
        <Cluster>
          <p {...stylex.props(styles.note)}>What-if monthly payment</p>
          <Button variant="secondary" disabled={pending} onClick={() => void compare(null)}>
            Return to saved budget
          </Button>
        </Cluster>
      ) : null}
      {pending && !result ? <PendingSignal /> : null}
      {result ? (
        <SelectionProvider id={`mortgage-payoff:${request.mortgageId}`}>
          <Comparison
            result={result}
            showAssumptions={!planMode}
            planMode={planMode}
            coverageEvidence={coverageEvidence}
            statementOn={statementOn}
            openingPrincipal={openingPrincipal}
            coverageControls={coverageControls}
          />
        </SelectionProvider>
      ) : null}
      {!result || result.status !== "available" || !result.comparison ? coverageControls : null}
    </section>
  );
}
