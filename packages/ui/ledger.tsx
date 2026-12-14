"use client";
import { InstantField } from "./instant-field";

import { useState, type FormEvent, type FormHTMLAttributes } from "react";
import * as stylex from "@stylexjs/stylex";

import { Button } from "./button";
import { Field } from "./field";
import { MoneyField } from "./money-field";
import { formatMoneyValue } from "./money-input";
import { SelectField } from "./select";
import { DecisionActions, FieldGroup } from "./setup";
import { mergeClassName } from "./shared";
import { styles } from "./ledger.stylex";

export const accountKinds = ["checking", "savings", "credit", "investment", "cash"] as const;
export type AccountKind = (typeof accountKinds)[number];

export const ledgerClassifications = [
  "purchase",
  "refund",
  "income",
  "paycheck",
  "opening-balance",
  "transfer",
  "card-repayment",
] as const;
export type LedgerClassification = (typeof ledgerClassifications)[number];

export const ledgerPostingStatuses = ["posted", "pending"] as const;
export type LedgerPostingStatus = (typeof ledgerPostingStatuses)[number];
export type EntryDirection = "inflow" | "outflow";

/** Create/edit fields; record IDs and household scope belong to the server boundary. */
export type AccountEditorValue = Readonly<{
  name: string;
  kind: AccountKind | null;
  currency: string;
}>;

export type AccountEditorErrors = Readonly<{
  name?: string;
  kind?: string;
  currency?: string;
  form?: string;
}>;

export type AccountEditorProps = Omit<
  FormHTMLAttributes<HTMLFormElement>,
  "children" | "onChange" | "onSubmit"
> & {
  value: AccountEditorValue;
  onChange(value: AccountEditorValue): void;
  onSubmit(value: AccountEditorValue): Promise<void>;
  errors?: AccountEditorErrors;
  pending?: boolean;
  readOnly?: boolean;
  submitLabel?: string;
};

/** An account option supplies the authoritative currency for an entry amount. */
export type ManualEntryAccount = Readonly<{
  id: string;
  label: string;
  currency: string;
}>;

/**
 * `amountMinor` is always unsigned. The write adapter derives the signed domain
 * amount from `direction`; classifications are deliberately never inferred.
 */
export type ManualEntryEditorValue = Readonly<{
  accountId: string;
  amountMinor: string | null;
  direction: EntryDirection | null;
  classification: LedgerClassification | null;
  status: LedgerPostingStatus | null;
  /** An explicit ISO-8601 UTC instant ending in Z, never an inferred local time. */
  timestamp: string;
}>;

export type ManualEntryEditorErrors = Readonly<{
  accountId?: string;
  amountMinor?: string;
  direction?: string;
  classification?: string;
  status?: string;
  timestamp?: string;
  form?: string;
}>;

export type ManualEntryEditorProps = Omit<
  FormHTMLAttributes<HTMLFormElement>,
  "children" | "onChange" | "onSubmit"
> & {
  value: ManualEntryEditorValue;
  accounts: readonly ManualEntryAccount[];
  onChange(value: ManualEntryEditorValue): void;
  onSubmit(value: ManualEntryEditorValue): Promise<void>;
  errors?: ManualEntryEditorErrors;
  pending?: boolean;
  readOnly?: boolean;
  postingPending?: boolean;
  submitLabel?: string;
};

export type TransferMatchEditorValue = Readonly<{
  debitSourceId: string;
  creditSourceId: string;
}>;

export type TransferMatchSource = Readonly<{
  sourceId: string;
  accountId: string;
  accountLabel: string;
  amount: Readonly<{ currency: string; minor: string }>;
  classification: LedgerClassification;
  status: LedgerPostingStatus;
  postedAt: string;
}>;

export type TransferMatchEditorErrors = Readonly<{
  debitSourceId?: string;
  creditSourceId?: string;
  form?: string;
}>;

export type TransferMatchEditorProps = Omit<
  FormHTMLAttributes<HTMLFormElement>,
  "children" | "onChange" | "onSubmit"
> & {
  value: TransferMatchEditorValue;
  sources: readonly TransferMatchSource[];
  onChange(value: TransferMatchEditorValue): void;
  onSubmit(value: TransferMatchEditorValue): Promise<void>;
  errors?: TransferMatchEditorErrors;
  pending?: boolean;
  readOnly?: boolean;
  submitLabel?: string;
};

export function AccountEditor({
  className,
  errors: externalErrors,
  onChange,
  onSubmit,
  pending = false,
  readOnly = false,
  submitLabel = "Save account",
  value,
  ...props
}: AccountEditorProps) {
  const [localErrors, setLocalErrors] = useState<AccountEditorErrors>({});
  const errors = { ...localErrors, ...externalErrors };
  const disabled = pending || readOnly;

  const change = (next: AccountEditorValue) => {
    setLocalErrors({});
    onChange(next);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateAccount(value);
    if (hasErrors(validation)) {
      setLocalErrors(validation);
      return;
    }
    setLocalErrors({});
    try {
      await onSubmit(value);
    } catch (reason) {
      setLocalErrors({
        form: messageFrom(reason, "Account could not be saved."),
      });
    }
  };

  const formProps = stylex.props(styles.form);
  return (
    <form
      {...props}
      {...formProps}
      noValidate
      onSubmit={submit}
      className={mergeClassName(formProps.className, className)}
    >
      <FieldGroup
        legend="Account details"
        description="Give this account a clear name, a type, and its currency."
        state={
          readOnly ? "readonly" : pending ? "loading" : hasErrors(errors) ? "invalid" : "default"
        }
      >
        <div {...stylex.props(styles.fields)}>
          <Field label="Account name" error={errors.name} required>
            <input
              autoComplete="off"
              disabled={disabled}
              onChange={(event) => change({ ...value, name: event.target.value })}
              value={value.name}
            />
          </Field>
          <SelectField
            label="Account kind"
            error={errors.kind}
            required
            disabled={disabled}
            placeholder="Choose kind"
            options={accountKinds.map((kind) => ({ id: kind, label: kind }))}
            onChange={(kind) => change({ ...value, kind: accountKindFrom(kind) })}
            value={value.kind ?? ""}
          />
          <Field
            label="Currency"
            error={errors.currency}
            hint="Three-letter ISO code, for example USD."
            required
          >
            <input
              autoCapitalize="characters"
              autoComplete="off"
              disabled={disabled}
              inputMode="text"
              maxLength={3}
              onChange={(event) => change({ ...value, currency: event.target.value })}
              spellCheck={false}
              value={value.currency}
            />
          </Field>
        </div>
      </FieldGroup>
      <DecisionActions
        message={
          errors.form ??
          (readOnly
            ? "Read-only access prevents account changes."
            : pending
              ? "Saving account…"
              : undefined)
        }
        primary={
          <Button disabled={disabled} type="submit">
            {submitLabel}
          </Button>
        }
        state={
          readOnly ? "readonly" : pending ? "loading" : hasErrors(errors) ? "invalid" : "ready"
        }
      />
    </form>
  );
}

export function ManualEntryEditor({
  accounts,
  className,
  errors: externalErrors,
  onChange,
  onSubmit,
  pending = false,
  postingPending = false,
  readOnly = false,
  submitLabel = "Add entry",
  value,
  ...props
}: ManualEntryEditorProps) {
  const [localErrors, setLocalErrors] = useState<ManualEntryEditorErrors>({});
  const errors = { ...localErrors, ...externalErrors };
  const account = accounts.find((candidate) => candidate.id === value.accountId);
  const disabled = pending || readOnly;

  const change = (next: ManualEntryEditorValue) => {
    setLocalErrors({});
    onChange(next);
  };

  const changeAmount = (amountMinor: string | null) => {
    if (amountMinor !== null && amountMinor.startsWith("-")) {
      onChange({ ...value, amountMinor: amountMinor.slice(1) });
      setLocalErrors({
        amountMinor: "Enter a positive amount; choose the direction separately.",
      });
      return;
    }
    change({ ...value, amountMinor });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateManualEntry(value, accounts);
    if (hasErrors(validation)) {
      setLocalErrors(validation);
      return;
    }
    setLocalErrors({});
    try {
      await onSubmit(value);
    } catch (reason) {
      setLocalErrors({
        form: messageFrom(reason, "Entry could not be saved."),
      });
    }
  };

  const formProps = stylex.props(styles.form);
  return (
    <form
      {...props}
      {...formProps}
      noValidate
      onSubmit={submit}
      className={mergeClassName(formProps.className, className)}
    >
      <FieldGroup
        legend="Manual ledger entry"
        description={
          postingPending
            ? "Confirm the final amount and posting time. The original pending entry stays linked in your history."
            : "Choose every detail yourself so your activity stays clear."
        }
        state={
          readOnly ? "readonly" : pending ? "loading" : hasErrors(errors) ? "invalid" : "default"
        }
      >
        <div {...stylex.props(styles.manualFields)}>
          <Field label="Account" error={errors.accountId} required>
            <select
              disabled={disabled || postingPending}
              onChange={(event) =>
                change({
                  ...value,
                  accountId: event.target.value,
                  amountMinor: null,
                })
              }
              value={value.accountId}
            >
              <option value="">Choose account</option>
              {accounts.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.label} ({candidate.currency})
                </option>
              ))}
            </select>
          </Field>
          <div {...stylex.props(styles.amountField)}>
            <MoneyField
              currency={account?.currency ?? ""}
              disabled={disabled || account === undefined}
              label="Amount"
              minor={value.amountMinor}
              onChange={changeAmount}
            />
            {errors.amountMinor ? (
              <p {...stylex.props(styles.amountError)} role="alert">
                {errors.amountMinor}
              </p>
            ) : null}
          </div>
          <Field label="Direction" error={errors.direction} required>
            <select
              disabled={disabled || postingPending}
              onChange={(event) =>
                change({
                  ...value,
                  direction: directionFrom(event.target.value),
                })
              }
              value={value.direction ?? ""}
            >
              <option value="">Choose direction</option>
              <option value="inflow">Money into this account</option>
              <option value="outflow">Money out of this account</option>
            </select>
          </Field>
          <Field label="Classification" error={errors.classification} required>
            <select
              disabled={disabled || postingPending}
              onChange={(event) =>
                change({
                  ...value,
                  classification: classificationFrom(event.target.value),
                })
              }
              value={value.classification ?? ""}
            >
              <option value="">Choose classification</option>
              {ledgerClassifications.map((classification) => (
                <option key={classification} value={classification}>
                  {classification}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Posting status" error={errors.status} required>
            <select
              disabled={disabled || postingPending}
              onChange={(event) => change({ ...value, status: statusFrom(event.target.value) })}
              value={value.status ?? ""}
            >
              <option value="">Choose status</option>
              {ledgerPostingStatuses.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </Field>
          <InstantField
            value={value.timestamp}
            disabled={disabled}
            error={errors.timestamp}
            onChange={(timestamp) => change({ ...value, timestamp })}
          />
        </div>
        <p {...stylex.props(readOnly ? styles.readonlyNote : styles.note)}>
          {readOnly
            ? "Read-only access: entry values are visible but cannot be written."
            : "Enter a positive amount, then choose whether it came in or went out."}
        </p>
      </FieldGroup>
      <DecisionActions
        message={errors.form ?? (pending ? "Saving entry…" : undefined)}
        primary={
          <Button disabled={disabled} type="submit">
            {submitLabel}
          </Button>
        }
        state={
          readOnly ? "readonly" : pending ? "loading" : hasErrors(errors) ? "invalid" : "ready"
        }
      />
    </form>
  );
}

export function TransferMatchEditor({
  className,
  errors: externalErrors,
  onChange,
  onSubmit,
  pending = false,
  readOnly = false,
  sources,
  submitLabel = "Match entries",
  value,
  ...props
}: TransferMatchEditorProps) {
  const [localErrors, setLocalErrors] = useState<TransferMatchEditorErrors>({});
  const errors = { ...localErrors, ...externalErrors };
  const debit = sources.find((source) => source.sourceId === value.debitSourceId);
  const credit = sources.find((source) => source.sourceId === value.creditSourceId);
  const disabled = pending || readOnly;
  const debitOptions = sources.filter(
    (source) => isDebitCandidate(source) || source.sourceId === value.debitSourceId,
  );
  const creditOptions = sources.filter(
    (source) => isCreditCandidate(source, debit) || source.sourceId === value.creditSourceId,
  );

  const change = (next: TransferMatchEditorValue) => {
    setLocalErrors({});
    onChange(next);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateTransferMatch(value, sources);
    if (hasErrors(validation)) {
      setLocalErrors(validation);
      return;
    }
    setLocalErrors({});
    try {
      await onSubmit(value);
    } catch (reason) {
      setLocalErrors({
        form: messageFrom(reason, "Entries could not be matched."),
      });
    }
  };

  const formProps = stylex.props(styles.form);
  return (
    <form
      {...props}
      {...formProps}
      noValidate
      onSubmit={submit}
      className={mergeClassName(formProps.className, className)}
    >
      <FieldGroup
        legend="Match a transfer or card payment"
        description="Select the money leaving one account and the matching arrival in another account."
        state={
          readOnly ? "readonly" : pending ? "loading" : hasErrors(errors) ? "invalid" : "default"
        }
      >
        <div {...stylex.props(styles.manualFields)}>
          <Field label="Money leaving" error={errors.debitSourceId} required>
            <select
              disabled={disabled}
              onChange={(event) => change({ ...value, debitSourceId: event.target.value })}
              value={value.debitSourceId}
            >
              <option value="">Choose activity</option>
              {debitOptions.map((source) => (
                <option key={source.sourceId} value={source.sourceId}>
                  {optionLabel(source)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Money arriving" error={errors.creditSourceId} required>
            <select
              disabled={disabled || debit === undefined}
              onChange={(event) => change({ ...value, creditSourceId: event.target.value })}
              value={value.creditSourceId}
            >
              <option value="">Choose matching activity</option>
              {creditOptions.map((source) => (
                <option key={source.sourceId} value={source.sourceId}>
                  {optionLabel(source)}
                </option>
              ))}
            </select>
          </Field>
          {debit || credit ? (
            <div {...stylex.props(styles.matchRecords)} aria-label="Selected entries">
              <MatchRecord label="Money leaving" source={debit} />
              <MatchRecord label="Money arriving" source={credit} />
            </div>
          ) : null}
        </div>
        <p {...stylex.props(readOnly ? styles.readonlyNote : styles.note)}>
          {readOnly
            ? "Read-only access: matches cannot be changed."
            : "Only matching amounts, currency, status, and activity type are offered."}
        </p>
      </FieldGroup>
      <DecisionActions
        message={errors.form ?? (pending ? "Matching entries…" : undefined)}
        primary={
          <Button disabled={disabled} type="submit">
            {submitLabel}
          </Button>
        }
        state={
          readOnly ? "readonly" : pending ? "loading" : hasErrors(errors) ? "invalid" : "ready"
        }
      />
    </form>
  );
}

function MatchRecord({
  label,
  source,
}: Readonly<{ label: string; source: TransferMatchSource | undefined }>) {
  return (
    <div {...stylex.props(styles.matchRecord)}>
      <span {...stylex.props(styles.matchRecordLabel)}>{label}</span>
      {source ? (
        <>
          <span {...stylex.props(styles.matchRecordAccount)}>{source.accountLabel}</span>
          <span {...stylex.props(styles.matchRecordAmount)}>{formatMoneyValue(source.amount)}</span>
          <span {...stylex.props(styles.matchRecordMeta)}>
            {source.classification} · {source.status} · {source.postedAt}
          </span>
        </>
      ) : (
        <span {...stylex.props(styles.matchRecordMeta)}>No activity selected</span>
      )}
    </div>
  );
}

function validateAccount(value: AccountEditorValue): AccountEditorErrors {
  const errors: {
    name?: string;
    kind?: string;
    currency?: string;
    form?: string;
  } = {};
  if (!value.name.trim()) errors.name = "Enter an account name.";
  if (value.kind === null) errors.kind = "Choose an account kind.";
  if (!/^[A-Z]{3}$/.test(value.currency))
    errors.currency = "Use a three-letter uppercase currency code.";
  return errors;
}

function validateManualEntry(
  value: ManualEntryEditorValue,
  accounts: readonly ManualEntryAccount[],
): ManualEntryEditorErrors {
  const errors: {
    accountId?: string;
    amountMinor?: string;
    direction?: string;
    classification?: string;
    status?: string;
    timestamp?: string;
    form?: string;
  } = {};
  if (!value.accountId || !accounts.some((account) => account.id === value.accountId))
    errors.accountId = "Choose an available account.";
  if (!isUnsignedMinor(value.amountMinor)) {
    errors.amountMinor =
      value.amountMinor !== null && value.amountMinor.startsWith("-")
        ? "Enter a positive amount; choose the direction separately."
        : "Enter an exact positive amount.";
  } else if (value.amountMinor === "0" && value.classification !== "opening-balance") {
    errors.amountMinor = "Only an opening balance may be zero.";
  }
  if (value.direction === null) errors.direction = "Choose whether money moved in or out.";
  if (value.classification === null)
    errors.classification = "Choose a classification; it is never inferred.";
  if (value.status === null) errors.status = "Choose posted or pending.";
  if (!isUtcIsoInstant(value.timestamp))
    errors.timestamp = "Enter an explicit UTC ISO-8601 timestamp ending in Z.";
  return errors;
}

function validateTransferMatch(
  value: TransferMatchEditorValue,
  sources: readonly TransferMatchSource[],
): TransferMatchEditorErrors {
  const errors: {
    debitSourceId?: string;
    creditSourceId?: string;
    form?: string;
  } = {};
  const debit = sources.find((source) => source.sourceId === value.debitSourceId);
  const credit = sources.find((source) => source.sourceId === value.creditSourceId);
  if (!debit || !isDebitCandidate(debit)) {
    errors.debitSourceId = "Choose a transfer or card payment leaving an account.";
  }
  if (!credit || !isCreditCandidate(credit, undefined)) {
    errors.creditSourceId = "Choose the matching money arriving in another account.";
  }
  if (debit && credit) {
    if (debit.sourceId === credit.sourceId) {
      errors.creditSourceId = "Choose two different activities.";
    } else if (debit.accountId === credit.accountId) {
      errors.creditSourceId = "Choose activity from a different account.";
    } else if (debit.classification !== credit.classification) {
      errors.creditSourceId = "Both activities must have the same type.";
    } else if (debit.status !== credit.status) {
      errors.creditSourceId = "Both activities must have the same status.";
    } else if (!sameExactMagnitude(debit.amount, credit.amount)) {
      errors.creditSourceId = "Amounts and currencies must match exactly.";
    }
  }
  return errors;
}

function isDebitCandidate(source: TransferMatchSource): boolean {
  return isPairClassification(source.classification) && isNegativeMinor(source.amount.minor);
}

function isCreditCandidate(
  source: TransferMatchSource,
  debit: TransferMatchSource | undefined,
): boolean {
  if (!isPairClassification(source.classification) || !isPositiveMinor(source.amount.minor))
    return false;
  if (debit === undefined) return true;
  return (
    source.sourceId !== debit.sourceId &&
    source.accountId !== debit.accountId &&
    source.classification === debit.classification &&
    source.status === debit.status &&
    sameExactMagnitude(debit.amount, source.amount)
  );
}

function sameExactMagnitude(
  left: Readonly<{ currency: string; minor: string }>,
  right: Readonly<{ currency: string; minor: string }>,
): boolean {
  if (left.currency !== right.currency) return false;
  try {
    return BigInt(left.minor) + BigInt(right.minor) === 0n;
  } catch {
    return false;
  }
}

function isNegativeMinor(value: string): boolean {
  return /^-[1-9]\d*$/.test(value);
}

function isPositiveMinor(value: string): boolean {
  return /^[1-9]\d*$/.test(value);
}

function isPairClassification(value: LedgerClassification): value is "transfer" | "card-repayment" {
  return value === "transfer" || value === "card-repayment";
}

function optionLabel(source: TransferMatchSource): string {
  return `${source.accountLabel} · ${formatMoneyValue(source.amount)} · ${source.classification} · ${source.status}`;
}

function accountKindFrom(value: string): AccountKind | null {
  return accountKinds.includes(value as AccountKind) ? (value as AccountKind) : null;
}

function directionFrom(value: string): EntryDirection | null {
  return value === "inflow" || value === "outflow" ? value : null;
}

function classificationFrom(value: string): LedgerClassification | null {
  return ledgerClassifications.includes(value as LedgerClassification)
    ? (value as LedgerClassification)
    : null;
}

function statusFrom(value: string): LedgerPostingStatus | null {
  return ledgerPostingStatuses.includes(value as LedgerPostingStatus)
    ? (value as LedgerPostingStatus)
    : null;
}

function isUnsignedMinor(value: string | null): boolean {
  if (value === null || !/^(?:0|[1-9]\d*)$/.test(value)) return false;
  try {
    return BigInt(value) >= 0n;
  } catch {
    return false;
  }
}

function isUtcIsoInstant(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

function hasErrors(errors: Record<string, string | undefined>): boolean {
  return Object.values(errors).some((error) => error !== undefined);
}

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}
