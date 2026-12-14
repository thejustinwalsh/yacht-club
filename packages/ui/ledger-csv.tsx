"use client";

import {
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type HTMLAttributes,
} from "react";
import * as stylex from "@stylexjs/stylex";

import {
  canonicalLedgerCsvExample,
  MAX_LEDGER_CSV_BYTES,
  stageLedgerCsv,
  type LedgerCsvIssue,
} from "../domain/src/ledger-csv";
import type { LedgerSourceTransactionDto } from "../domain/src/ledger-reconciliation";
import { Button } from "./button";
import { Amount } from "./amount";
import { Field } from "./field";
import { formatMoneyValue } from "./money-input";
import { DecisionActions, FieldGroup } from "./setup";
import { mergeClassName } from "./shared";
import { Status } from "./status";
import { Timestamp } from "./timestamp";
import { styles } from "./ledger.stylex";
import { styles as csvStyles } from "./ledger-csv.stylex";

const previewLimit = 24;

export type LedgerCsvImportAccount = Readonly<{
  id: string;
  label: string;
  currency: string;
}>;

export type LedgerCsvImportProps = Omit<
  HTMLAttributes<HTMLElement>,
  "children"
> & {
  accounts: readonly LedgerCsvImportAccount[];
  /** Included in every deterministic imported source ID; do not infer a namespace. */
  sourceNamespace: string;
  onCommit(
    transactions: readonly LedgerSourceTransactionDto[],
    requestId: string,
  ): Promise<void>;
  readOnly?: boolean;
};

type StagedCsv = Readonly<{
  accountId: string;
  accountCurrency: string;
  fileName: string;
  issues: readonly LedgerCsvIssue[];
  requestId: string;
  rowCount: number;
  sourceNamespace: string;
  transactions: readonly LedgerSourceTransactionDto[];
}>;

/**
 * Reads a selected CSV only in browser memory, stages it through the domain
 * parser, and sends its normalized transactions only after explicit confirm.
 */
export function LedgerCsvImport({
  accounts,
  className,
  onCommit,
  readOnly = false,
  sourceNamespace,
  ...props
}: LedgerCsvImportProps) {
  const [accountId, setAccountId] = useState("");
  const [commitError, setCommitError] = useState<string | undefined>();
  const [commitMessage, setCommitMessage] = useState<string | undefined>();
  const [fileError, setFileError] = useState<string | undefined>();
  const [isCommitting, setIsCommitting] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [staged, setStaged] = useState<StagedCsv | null>(null);
  const commitInFlight = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const stageVersion = useRef(0);
  const account = accounts.find((candidate) => candidate.id === accountId);
  const disabled = readOnly || isCommitting || isReading;

  const resetStage = () => {
    stageVersion.current += 1;
    setCommitError(undefined);
    setCommitMessage(undefined);
    setFileError(undefined);
    setIsReading(false);
    setStaged(null);
    if (fileInput.current) fileInput.current.value = "";
  };

  const changeAccount = (nextAccountId: string) => {
    if (commitInFlight.current) return;
    setAccountId(nextAccountId);
    resetStage();
  };

  const stageFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (readOnly || commitInFlight.current) return;
    resetStage();
    if (!file) return;
    if (!account) {
      setFileError(
        "Choose the account this activity belongs to before selecting a file.",
      );
      return;
    }
    if (file.size > MAX_LEDGER_CSV_BYTES) {
      setFileError("Choose a CSV smaller than 1 MB.");
      return;
    }
    if (!sourceNamespace.trim()) {
      setFileError("This import needs an approved source namespace.");
      return;
    }

    const version = stageVersion.current;
    setIsReading(true);
    try {
      const csvText = await file.text();
      if (version !== stageVersion.current) return;
      const result = stageLedgerCsv({
        csvText,
        accountId: account.id,
        sourceNamespace,
      });
      const currencyIssues = result.transactions.some(
        (transaction) => transaction.amount.currency !== account.currency,
      )
        ? [
            {
              row: 0,
              message: `All entries must use ${account.currency}, the currency for ${account.label}.`,
            },
          ]
        : [];
      setStaged({
        accountId: account.id,
        accountCurrency: account.currency,
        fileName: file.name || "CSV file",
        issues: Object.freeze([...result.issues, ...currencyIssues]),
        requestId: createRequestId(),
        rowCount: result.rowCount,
        sourceNamespace,
        transactions: result.transactions,
      });
    } catch (reason) {
      if (version === stageVersion.current) {
        setFileError(messageFrom(reason, "The CSV could not be staged."));
      }
    } finally {
      if (version === stageVersion.current) setIsReading(false);
    }
  };

  const commit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !staged ||
      !account ||
      staged.accountId !== account.id ||
      staged.accountCurrency !== account.currency ||
      staged.sourceNamespace !== sourceNamespace ||
      readOnly
    ) {
      setCommitError(
        "The account or import source changed. Stage the file again before importing.",
      );
      return;
    }
    if (staged.issues.length > 0 || staged.transactions.length === 0) return;
    if (commitInFlight.current) return;
    commitInFlight.current = true;
    const version = stageVersion.current;
    setCommitError(undefined);
    setCommitMessage(undefined);
    setIsCommitting(true);
    try {
      await onCommit(staged.transactions, staged.requestId);
      if (version === stageVersion.current) {
        setCommitMessage(
          `Completed ${staged.transactions.length} staged ${staged.transactions.length === 1 ? "entry" : "entries"}.`,
        );
      }
    } catch (reason) {
      if (version === stageVersion.current) {
        setCommitError(
          messageFrom(reason, "The staged entries could not be imported."),
        );
      }
    } finally {
      commitInFlight.current = false;
      setIsCommitting(false);
    }
  };

  const issues = staged?.issues ?? [];
  const stageIsCurrent =
    staged !== null &&
    account !== undefined &&
    staged.accountId === account.id &&
    staged.accountCurrency === account.currency &&
    staged.sourceNamespace === sourceNamespace;
  const stageIsEmpty = staged !== null && staged.transactions.length === 0;
  const canCommit =
    stageIsCurrent &&
    staged.issues.length === 0 &&
    !stageIsEmpty &&
    !disabled &&
    commitMessage === undefined;
  const formProps = stylex.props(styles.form);
  return (
    <form
      {...props}
      {...formProps}
      noValidate
      onSubmit={commit}
      className={mergeClassName(formProps.className, className)}
    >
      <FieldGroup
        legend="Import activity from CSV"
        description="Your file is checked on this device first. Nothing is added until you confirm the staged entries."
        state={
          readOnly
            ? "readonly"
            : isReading || isCommitting
              ? "loading"
              : issues.length > 0 ||
                  fileError ||
                  stageIsEmpty ||
                  (!stageIsCurrent && staged !== null)
                ? "invalid"
                : "default"
        }
      >
        <div {...stylex.props(styles.manualFields)}>
          <Field
            label="Account"
            hint="The CSV currency must match this account."
            required
          >
            <select
              disabled={disabled}
              onChange={(event) => changeAccount(event.target.value)}
              value={accountId}
            >
              <option value="">Choose account</option>
              {accounts.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.label} ({candidate.currency})
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="CSV file"
            error={fileError}
            hint="Maximum 1 MB. The file stays in this browser until you confirm."
            required
          >
            <input
              ref={fileInput}
              accept=".csv,text/csv"
              disabled={disabled || !account}
              onChange={stageFile}
              type="file"
            />
          </Field>
        </div>
        <Button
          disabled={disabled}
          onClick={downloadTemplate}
          size="compact"
          type="button"
          variant="quiet"
        >
          Download CSV template
        </Button>
        {staged ? <CsvPreview staged={staged} /> : null}
      </FieldGroup>
      <DecisionActions
        message={
          commitError ??
          commitMessage ??
          (readOnly
            ? "Read-only access prevents imports."
            : isReading
              ? "Checking file…"
              : isCommitting
                ? "Importing staged entries…"
                : stageIsEmpty
                  ? "This CSV has no entries to import."
                  : !stageIsCurrent && staged !== null
                    ? "Stage the file again because its account or import source changed."
                    : issues.length > 0
                      ? "Fix the listed rows before importing."
                      : undefined)
        }
        primary={
          <Button disabled={!canCommit} type="submit">
            Confirm import
          </Button>
        }
        state={
          readOnly
            ? "readonly"
            : isReading || isCommitting
              ? "loading"
              : commitError ||
                  issues.length > 0 ||
                  fileError ||
                  stageIsEmpty ||
                  (!stageIsCurrent && staged !== null)
                ? "invalid"
                : "ready"
        }
      />
    </form>
  );
}

function CsvPreview({ staged }: Readonly<{ staged: StagedCsv }>) {
  const shownTransactions = staged.transactions.slice(0, previewLimit);
  return (
    <section
      {...stylex.props(csvStyles.preview)}
      aria-label="Staged CSV preview"
    >
      <div {...stylex.props(csvStyles.summary)}>
        <Status tone={staged.issues.length > 0 ? "danger" : "success"}>
          {staged.issues.length > 0 ? "Needs review" : "Ready to import"}
        </Status>
        <p {...stylex.props(csvStyles.summaryText)}>
          {staged.fileName}: {staged.transactions.length} ready of{" "}
          {staged.rowCount} {staged.rowCount === 1 ? "row" : "rows"}.
        </p>
      </div>
      {staged.issues.length > 0 ? (
        <div {...stylex.props(csvStyles.issuePanel)} role="alert">
          <p {...stylex.props(csvStyles.issueTitle)}>
            {staged.issues.length}{" "}
            {staged.issues.length === 1 ? "row needs" : "rows need"} attention.
          </p>
          <ul {...stylex.props(csvStyles.issueList)}>
            {staged.issues.slice(0, previewLimit).map((issue, index) => (
              <li key={`${issue.row}-${index}`}>
                {issue.row === 0 ? "File" : `Row ${issue.row}`}: {issue.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div
        {...stylex.props(csvStyles.tableFrame)}
        tabIndex={0}
        aria-label="Staged CSV entries"
      >
        <table {...stylex.props(csvStyles.table)}>
          <caption {...stylex.props(csvStyles.caption)}>
            First {shownTransactions.length} staged{" "}
            {shownTransactions.length === 1 ? "entry" : "entries"}
          </caption>
          <thead {...stylex.props(csvStyles.headingVisuallyHidden)}>
            <tr>
              <th {...stylex.props(csvStyles.heading)} scope="col">
                Date
              </th>
              <th {...stylex.props(csvStyles.heading)} scope="col">
                Status
              </th>
              <th {...stylex.props(csvStyles.heading)} scope="col">
                Classification
              </th>
              <th
                {...stylex.props(csvStyles.heading, csvStyles.headingAmount)}
                scope="col"
              >
                Amount
              </th>
            </tr>
          </thead>
          <tbody {...stylex.props(csvStyles.tableBody)}>
            {shownTransactions.map((transaction) => (
              <tr {...stylex.props(csvStyles.row)} key={transaction.sourceId}>
                <td
                  {...stylex.props(
                    csvStyles.cell,
                    csvStyles.cellMeta,
                    csvStyles.cellDate,
                  )}
                >
                  <Timestamp value={transaction.postedAt} timeZone="UTC" />
                </td>
                <td {...stylex.props(csvStyles.cell)}>
                  <Status
                    tone={
                      transaction.status === "posted" ? "success" : "warning"
                    }
                  >
                    {transaction.status}
                  </Status>
                </td>
                <td {...stylex.props(csvStyles.cell)}>
                  {transaction.classification}
                </td>
                <td {...stylex.props(csvStyles.cell, csvStyles.cellAmount)}>
                  <Amount
                    size="body"
                    tone={amountTone(transaction.amount.minor)}
                  >
                    {formatMoneyValue(transaction.amount)}
                  </Amount>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {staged.transactions.length > previewLimit ? (
        <p {...stylex.props(csvStyles.footer)}>
          Showing the first {previewLimit} staged entries.
        </p>
      ) : null}
    </section>
  );
}

function createRequestId(): string {
  if (
    typeof crypto === "undefined" ||
    typeof crypto.randomUUID !== "function"
  ) {
    throw new Error("This browser cannot create a secure import request ID.");
  }
  return crypto.randomUUID();
}

function downloadTemplate() {
  const blob = new Blob([canonicalLedgerCsvExample], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "yacht-club-ledger-template.csv";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function amountTone(minor: string): "default" | "positive" | "negative" {
  return minor.startsWith("-")
    ? "negative"
    : minor === "0"
      ? "default"
      : "positive";
}

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}
