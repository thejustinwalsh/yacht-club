"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import type { ViewSelection } from "@nkzw/fate";
import * as stylex from "@stylexjs/stylex";
import {
  ROBINHOOD_ACTIVITY_MAX_BYTES,
  parseRobinhoodActivityCsv,
  type RobinhoodActivityPreview,
} from "../../packages/domain/src/robinhood-activity";
import { Button, Cluster, Field, Stack, Surface } from "../../packages/ui";
import {
  DataTableControl,
  DataTableHeader,
  dataTableStyles,
} from "../../packages/ui/data-table-control";
import { formatQuantity } from "../../packages/ui/investment-decision";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { tokens } from "../../packages/ui/tokens.stylex";

import { SelectField } from "../../packages/ui/select";
import { RobinhoodActivationReviewPanel } from "./robinhood-activation-review";
import type { RobinhoodActivationReview } from "../../packages/domain/src/robinhood-activation";
import {
  createRobinhoodReportClient,
  robinhoodReportView,
  robinhoodReportsView,
  type RobinhoodReportsRecord,
  type RobinhoodReportRecord,
} from "../../packages/data/src/robinhood-report-client";

const pageSize = 50;
const styles = stylex.create({
  heading: { margin: 0, fontFamily: tokens.fontHeading, fontSize: "1.25rem", fontWeight: 650 },
  note: { margin: 0, color: tokens.colorTextMuted, fontSize: "0.875rem", lineHeight: 1.5 },
  metadata: {
    margin: 0,
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    overflowWrap: "anywhere",
  },
  issues: {
    margin: 0,
    paddingInlineStart: tokens.space4,
    color: tokens.colorWarning,
    fontSize: "0.875rem",
  },
  file: { colorScheme: "light dark" },
});

/** Keep the immutable source review separate from its explicitly confirmed holdings. */
export function RobinhoodActivityReview({
  onClose,
  householdId,
  accounts,
  onActivated,
  onReviewImportedHoldings,
}: {
  onClose(): void;
  householdId: string;
  accounts: readonly { id: string; name: string }[];
  onActivated(): void;
  onReviewImportedHoldings(reportId: string, accountId: string, sourceLotCount: number): void;
}) {
  const [client] = useState(createRobinhoodReportClient);
  const [reports, setReports] = useState<RobinhoodReportsRecord["reports"]>([]);
  const [accountId, setAccountId] = useState("");
  const [savedReportId, setSavedReportId] = useState<string | null>(null);
  const [activation, setActivation] = useState<RobinhoodReportRecord["activation"]>(null);
  const [context, setContext] = useState<RobinhoodReportRecord["context"]>(null);
  const [activating, setActivating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sourceText, setSourceText] = useState("");
  const [serviceError, setServiceError] = useState<string | null>(null);
  const requestId = useRef<string | null>(null);
  const loadReports = useCallback(async () => {
    const refs = await client.request(
      { robinhoodReports: { args: { householdId }, view: robinhoodReportsView } },
      { mode: "network-only" },
    );
    const snapshot = await client.readView<
      RobinhoodReportsRecord,
      ViewSelection<typeof robinhoodReportsView>,
      typeof robinhoodReportsView
    >(robinhoodReportsView, refs.robinhoodReports);
    return snapshot.data.reports;
  }, [client, householdId]);
  useEffect(() => {
    let cancelled = false;
    void loadReports().then(
      (items) => {
        if (!cancelled) setReports(items);
      },
      () => {
        if (!cancelled)
          setServiceError("Saved reports could not be loaded. Reopen the review to try again.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loadReports]);
  const [preview, setPreview] = useState<RobinhoodActivityPreview | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [page, setPage] = useState(0);
  const generation = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const current = ++generation.current;
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setReading(true);
    try {
      if (file.size > ROBINHOOD_ACTIVITY_MAX_BYTES)
        throw new Error("Choose a CSV file smaller than 2 MB.");
      const csvText = await file.text();
      const parsed = parseRobinhoodActivityCsv(csvText);
      if (current !== generation.current) return;
      if (parsed.issues.length && parsed.rows.length === 0) {
        setError(parsed.issues[0]?.message ?? "This report could not be read.");
        return;
      }
      if (parsed.rowCount === 0) {
        setError("This report has no activity rows.");
        return;
      }
      setSourceText(csvText);
      setSavedReportId(null);
      setActivation(null);
      setContext(null);
      requestId.current = null;
      setServiceError(null);
      setPreview(parsed);
      setFileName(file.name);
      setPage(0);
    } catch (reason) {
      if (current === generation.current)
        setError(reason instanceof Error ? reason.message : "This report could not be read.");
    } finally {
      if (current === generation.current) setReading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }
  async function restore(reportId: string) {
    const current = ++generation.current;
    setReading(true);
    setServiceError(null);
    try {
      const refs = await client.request(
        { robinhoodReport: { args: { householdId, reportId }, view: robinhoodReportView } },
        { mode: "network-only" },
      );
      const snapshot = await client.readView<
        RobinhoodReportRecord,
        ViewSelection<typeof robinhoodReportView>,
        typeof robinhoodReportView
      >(robinhoodReportView, refs.robinhoodReport);
      if (current !== generation.current) return;
      const report = snapshot.data.report;
      setPreview(parseRobinhoodActivityCsv(report.csvText));
      setSourceText(report.csvText);
      setFileName(report.fileName);
      setAccountId(report.accountId);
      setSavedReportId(report.id);
      setActivation(snapshot.data.activation);
      setContext(snapshot.data.context);
      setPage(0);
      setError(null);
      requestId.current = null;
    } catch {
      if (current === generation.current)
        setServiceError("This report could not be opened. Try again.");
    } finally {
      if (current === generation.current) setReading(false);
    }
  }
  async function saveReport() {
    if (!preview || !accountId || saving) return;
    const current = generation.current;
    setSaving(true);
    setServiceError(null);
    requestId.current ??= crypto.randomUUID();
    try {
      const result = await client.mutations.investment.saveRobinhoodReport({
        input: {
          householdId,
          accountId,
          requestId: requestId.current,
          fileName,
          csvText: sourceText,
        },
        view: robinhoodReportView,
      });
      if (result.error || !result.result) throw new Error("Report save was not confirmed.");
      if (current !== generation.current) return;
      setSavedReportId(result.result.report.id);
      setActivation(result.result.activation);
      setContext(result.result.context);
      if (!result.result.activation) {
        try {
          const refs = await client.request(
            {
              robinhoodReport: {
                args: { householdId, reportId: result.result.report.id },
                view: robinhoodReportView,
              },
            },
            { mode: "network-only" },
          );
          const detail = await client.readView<
            RobinhoodReportRecord,
            ViewSelection<typeof robinhoodReportView>,
            typeof robinhoodReportView
          >(robinhoodReportView, refs.robinhoodReport);
          if (current === generation.current) setContext(detail.data.context);
        } catch {
          if (current === generation.current)
            setServiceError(
              "Report saved. Holdings review could not be loaded. Reopen it to try again.",
            );
        }
      }
      try {
        const updatedReports = await loadReports();
        if (current === generation.current) setReports(updatedReports);
      } catch {
        if (current === generation.current)
          setServiceError("Report saved. Reopen the review to refresh the report list.");
      }
    } catch {
      if (current === generation.current)
        setServiceError("The report save was not confirmed. Try again.");
    } finally {
      if (current === generation.current) setSaving(false);
    }
  }
  async function activateReport(review: RobinhoodActivationReview) {
    const current = generation.current;
    setActivating(true);
    try {
      const result = await client.mutations.investment.activateRobinhoodReport({
        input: review,
        view: robinhoodReportView,
      });
      if (result.error || !result.result?.activation)
        throw new Error(
          result.error?.message ??
            "Holdings were not confirmed. Check the report and account for existing imports, then try again.",
        );
      if (current !== generation.current) return;
      setActivation(result.result.activation);
      onActivated();
    } finally {
      if (current === generation.current) setActivating(false);
    }
  }
  const rows = preview?.rows ?? [];
  const displayed = rows.slice(page * pageSize, (page + 1) * pageSize);
  const needsReview = rows.filter((row) => row.kind === "needs-review").length;
  const sales = rows.filter((row) => row.kind === "sell").length;

  return (
    <Surface as="section" padding="md" aria-label="Robinhood activity review">
      <Stack gap="md">
        <Cluster justify="between">
          <h2 {...stylex.props(styles.heading)}>Robinhood activity</h2>
          <Button
            variant="quiet"
            onClick={() => {
              generation.current += 1;
              onClose();
            }}
          >
            Close review
          </Button>
        </Cluster>
        {reports.length ? (
          <SelectField
            label="Saved reports"
            value={savedReportId ?? ""}
            options={reports.map((report) => ({
              id: report.id,
              label: `${report.fileName} · ${accounts.find((account) => account.id === report.accountId)?.name ?? "Brokerage account"} · ${report.createdAt.slice(0, 10)}`,
            }))}
            disabled={reading || saving || activating}
            onChange={(id) => {
              void restore(id);
            }}
            placeholder="Open a saved report"
          />
        ) : null}
        {serviceError ? (
          <p role="alert" {...stylex.props(styles.note)}>
            {serviceError}
          </p>
        ) : null}
        <Field
          label="Robinhood activity CSV"
          error={error ?? undefined}
          hint="Robinhood → Reports and statements → Account activity report. Choose the full available history."
        >
          <input
            {...stylex.props(styles.file)}
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            disabled={reading || saving || activating}
            onChange={readFile}
          />
        </Field>
        {reading ? (
          <p role="status" {...stylex.props(styles.note)}>
            Reading report…
          </p>
        ) : null}
        {preview ? (
          <>
            <p {...stylex.props(styles.metadata)}>
              {fileName} · {rows.length} parsed rows
            </p>
            <Cluster align="end">
              <SelectField
                label="Brokerage account"
                value={accountId}
                options={accounts.map((account) => ({ id: account.id, label: account.name }))}
                disabled={reading || saving || !!savedReportId}
                onChange={(id) => {
                  setAccountId(id);
                  requestId.current = null;
                }}
                placeholder="Choose an account"
              />
              {!savedReportId ? (
                <Button
                  disabled={reading || saving || !accountId}
                  onClick={() => {
                    void saveReport();
                  }}
                >
                  {saving ? "Saving…" : "Save report"}
                </Button>
              ) : null}
            </Cluster>
            {!accounts.length ? (
              <p {...stylex.props(styles.note)}>
                Create a USD investment account in Accounts, then return to save this report.
              </p>
            ) : null}
            <p role="status" {...stylex.props(styles.note)}>
              {activation
                ? `Holdings updated. ${activation.activeLotCount} remaining ${activation.activeLotCount === 1 ? "lot" : "lots"} when this report was applied.`
                : savedReportId
                  ? "Report saved for review. Holdings have not changed."
                  : "Activity preview only. Holdings have not changed."}
              {!activation &&
                !savedReportId &&
                (sales
                  ? ` ${sales} sale ${sales === 1 ? "entry needs" : "entries need"} lot allocation before remaining holdings can be confirmed.`
                  : " Acquisition basis and current holdings still need confirmation.")}
              {!activation &&
                !savedReportId &&
                (needsReview
                  ? ` ${needsReview} ${needsReview === 1 ? "event needs" : "events need"} review.`
                  : "")}
            </p>
            {activation && savedReportId ? (
              <Button
                variant="secondary"
                disabled={reading || saving || activating}
                onClick={() => {
                  onReviewImportedHoldings(
                    savedReportId,
                    activation.accountId,
                    activation.sourceLotCount,
                  );
                }}
              >
                Review imported holdings
              </Button>
            ) : null}
            {savedReportId && !activation && context ? (
              <RobinhoodActivationReviewPanel
                householdId={householdId}
                reportId={savedReportId}
                preview={preview}
                context={context}
                reportLabels={Object.fromEntries(
                  reports.map((report) => [
                    report.id,
                    `${report.fileName} · ${new Date(report.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`,
                  ]),
                )}
                onActivate={activateReport}
                disabled={reading || saving || activating}
              />
            ) : null}
            {preview.issues.length ? (
              <div role="alert">
                <p {...stylex.props(styles.note)}>
                  {preview.issues.length} report {preview.issues.length === 1 ? "issue" : "issues"};
                  this preview is incomplete.
                </p>
                <ul {...stylex.props(styles.issues)}>
                  {preview.issues.slice(0, 20).map((issue, index) => (
                    <li key={`${issue.row}:${index}`}>
                      Row {issue.row}: {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <DataTableControl
              csvData={{
                headers: preview.headers,
                rows: rows.map((row) => row.cells),
                fileName: "robinhood-reviewed-activity",
              }}
            >
              <table aria-label="Robinhood activity" {...stylex.props(dataTableStyles.table)}>
                <DataTableHeader>
                  {[
                    "Activity date",
                    "Instrument",
                    "Description",
                    "Code",
                    "Quantity",
                    "Amount (USD)",
                    "Review",
                  ].map((label) => (
                    <th
                      key={label}
                      scope="col"
                      {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}
                    >
                      {label}
                    </th>
                  ))}
                </DataTableHeader>
                <tbody>
                  {displayed.map((row) => (
                    <tr key={row.row}>
                      <th
                        scope="row"
                        {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}
                      >
                        {row.activityOn}
                      </th>
                      <td {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}>
                        {row.instrument || "—"}
                      </td>
                      <td {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}>
                        {row.description || "—"}
                      </td>
                      <td {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}>
                        {row.code}
                      </td>
                      <td {...stylex.props(dataTableStyles.cell)}>
                        {row.quantity ? formatQuantity(row.quantity) : "—"}
                      </td>
                      <td {...stylex.props(dataTableStyles.cell)}>
                        {row.amount ? formatMoneyValue(row.amount) : "—"}
                      </td>
                      <td {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}>
                        {row.kind === "needs-review"
                          ? "Needs review"
                          : row.kind === "cash-dividend"
                            ? "Cash dividend"
                            : row.kind === "buy"
                              ? "Purchase"
                              : "Sale"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableControl>
            <Cluster justify="between">
              <p {...stylex.props(styles.metadata)}>
                Rows {page * pageSize + 1}–{Math.min((page + 1) * pageSize, rows.length)} of{" "}
                {rows.length} · CSV includes all parsed source rows
              </p>
              <Cluster>
                <Button
                  variant="secondary"
                  disabled={page === 0}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous rows
                </Button>
                <Button
                  variant="secondary"
                  disabled={(page + 1) * pageSize >= rows.length}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next rows
                </Button>
              </Cluster>
            </Cluster>
          </>
        ) : (
          <p {...stylex.props(styles.note)}>
            Review purchases, sales and other activity before reconciling remaining investment lots.
          </p>
        )}
      </Stack>
    </Surface>
  );
}
