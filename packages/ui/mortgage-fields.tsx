"use client";

import { useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";

import {
  parseSaveMortgageStatementRequest,
  type MortgageStatementDto,
} from "../domain/src/mortgage-statement";
import { Button } from "./button";
import { CalendarDateField } from "./date-picker";
import { Field } from "./field";
import { MoneyField } from "./money-field";
import { DecisionActions, FieldGroup } from "./setup";
import { SelectField } from "./select";
import { styles } from "./mortgage-fields.stylex";
import { MortgageStatementPaymentSummary } from "./mortgage-statement-payment-summary";

export type MortgageAccountOption = Readonly<{
  id: string;
  name: string;
  currency: string;
}>;

export type MortgageObligationOption = Readonly<{
  id: string;
  label: string;
}>;

export type MortgageStatementEditorValue = Readonly<{
  accountId: string;
  obligationId: string;
  principalMinor: string | null;
  asOfOn: string;
  nextPaymentOn: string;
  annualInterestRatePercent: string;
  monthlyPrincipalAndInterestMinor: string | null;
  monthlyEscrowMinor: string | null;
  monthlyMortgageInsuranceMinor: string | null;
  monthlyOtherChargesMinor: string | null;
  totalMonthlyPaymentMinor: string | null;
  source: string;
}>;

export type MortgageStatementEditorProps = Readonly<{
  statementId: string;
  planSetupRevision: number;
  currency: string;
  accounts: readonly MortgageAccountOption[];
  obligations: readonly MortgageObligationOption[];
  value: MortgageStatementEditorValue;
  onChange(value: MortgageStatementEditorValue): void;
  onSubmit(statement: MortgageStatementDto): Promise<void>;
  pending: boolean;
  readOnly: boolean;
  lockLinks?: boolean;
  error?: string;
  onCancel?(): void;
}>;

/**
 * Controlled evidence entry for one servicer statement. Blank payment
 * components remain unknown; the server owns IDs, revisions, and persistence.
 */
export function MortgageStatementEditor({
  accounts,
  currency,
  error: externalError,
  obligations,
  onCancel,
  onChange,
  onSubmit,
  pending,
  planSetupRevision,
  lockLinks = false,
  readOnly,
  statementId,
  value,
}: MortgageStatementEditorProps) {
  const [localError, setLocalError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const disabled = pending || submitting || readOnly;
  const matchingAccounts = accounts.filter((account) => account.currency === currency);
  const error = externalError ?? localError;
  const change = (next: MortgageStatementEditorValue) => {
    setLocalError(undefined);
    onChange(next);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    if (!event.currentTarget.checkValidity()) {
      setLocalError("Check the statement fields before saving.");
      return;
    }
    if (!matchingAccounts.some((account) => account.id === value.accountId)) {
      setLocalError(`Choose an account that uses ${currency}.`);
      return;
    }
    if (!obligations.some((obligation) => obligation.id === value.obligationId)) {
      setLocalError("Choose the linked monthly budget bill.");
      return;
    }
    let statement: MortgageStatementDto;
    try {
      statement = parseSaveMortgageStatementRequest({
        householdId: "editor",
        requestId: "editor",
        expectedRevision: 0,
        statement: {
          id: statementId,
          accountId: value.accountId,
          obligationId: value.obligationId,
          planSetupRevision,
          principal: money(value.principalMinor, currency),
          asOfOn: value.asOfOn,
          nextPaymentOn: value.nextPaymentOn,
          annualInterestRatePercent: value.annualInterestRatePercent,
          monthlyPrincipalAndInterest: nullableMoney(
            value.monthlyPrincipalAndInterestMinor,
            currency,
          ),
          monthlyEscrow: nullableMoney(value.monthlyEscrowMinor, currency),
          monthlyMortgageInsurance: nullableMoney(value.monthlyMortgageInsuranceMinor, currency),
          monthlyOtherCharges: nullableMoney(value.monthlyOtherChargesMinor, currency),
          totalMonthlyPayment: nullableMoney(value.totalMonthlyPaymentMinor, currency),
          source: value.source,
        },
      }).statement;
    } catch (reason) {
      setLocalError(messageFrom(reason, "Check the mortgage statement."));
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(statement);
    } catch (reason) {
      setLocalError(messageFrom(reason, "Mortgage statement could not be saved."));
    } finally {
      setSubmitting(false);
    }
  };

  const state = error
    ? "invalid"
    : readOnly
      ? "readonly"
      : pending || submitting
        ? "loading"
        : "default";

  return (
    <form {...stylex.props(styles.form)} noValidate onSubmit={submit}>
      {error ? (
        <p role="alert" {...stylex.props(styles.formError)}>
          {error}
        </p>
      ) : null}
      <div {...stylex.props(styles.links)}>
        <SelectField
          disabled={disabled || lockLinks || matchingAccounts.length === 0}
          label="Account"
          onChange={(accountId) => change({ ...value, accountId })}
          options={matchingAccounts.map((account) => ({
            id: account.id,
            label: account.name,
          }))}
          placeholder={matchingAccounts.length === 0 ? `No ${currency} accounts` : "Choose account"}
          required
          value={value.accountId}
        />
        <SelectField
          disabled={disabled || lockLinks || obligations.length === 0}
          label="Monthly budget bill"
          onChange={(obligationId) => change({ ...value, obligationId })}
          options={obligations.map((obligation) => ({
            id: obligation.id,
            label: obligation.label,
          }))}
          placeholder={obligations.length === 0 ? "No monthly budget bills" : "Choose bill"}
          required
          value={value.obligationId}
        />
      </div>
      <p {...stylex.props(styles.currencyHint)}>Amounts in {currency}</p>

      <div {...stylex.props(styles.statementSplit)}>
        <FieldGroup
          className={stylex.props(styles.balanceGroup).className}
          bordered={false}
          legend="Balance"
          state={state}
        >
          <div {...stylex.props(styles.column)}>
            <MoneyField
              currency={currency}
              disabled={disabled}
              label="Principal"
              minor={value.principalMinor}
              onChange={(principalMinor) => change({ ...value, principalMinor })}
              showCurrencyHint={false}
            />
            <CalendarDateField
              disabled={disabled}
              label="Statement date"
              onChange={(asOfOn) => change({ ...value, asOfOn })}
              required
              value={value.asOfOn}
            />
            <Field label="Note interest rate" required>
              <input
                autoComplete="off"
                disabled={disabled}
                inputMode="decimal"
                maxLength={10}
                onChange={(event) =>
                  change({
                    ...value,
                    annualInterestRatePercent: event.target.value,
                  })
                }
                value={value.annualInterestRatePercent}
              />
            </Field>
          </div>
        </FieldGroup>

        <FieldGroup
          className={stylex.props(styles.paymentGroup).className}
          bordered={false}
          legend="Payment"
          state={state}
        >
          <div {...stylex.props(styles.column)}>
            <CalendarDateField
              disabled={disabled}
              label="Next payment date"
              onChange={(nextPaymentOn) => change({ ...value, nextPaymentOn })}
              required
              value={value.nextPaymentOn}
            />
            <MoneyField
              currency={currency}
              disabled={disabled}
              required={false}
              label="Principal & interest"
              minor={value.monthlyPrincipalAndInterestMinor}
              onChange={(monthlyPrincipalAndInterestMinor) =>
                change({ ...value, monthlyPrincipalAndInterestMinor })
              }
              showCurrencyHint={false}
            />
            <MoneyField
              currency={currency}
              disabled={disabled}
              required={false}
              label="Escrow"
              minor={value.monthlyEscrowMinor}
              onChange={(monthlyEscrowMinor) => change({ ...value, monthlyEscrowMinor })}
              showCurrencyHint={false}
            />
            <MoneyField
              currency={currency}
              disabled={disabled}
              required={false}
              label="Mortgage insurance"
              minor={value.monthlyMortgageInsuranceMinor}
              onChange={(monthlyMortgageInsuranceMinor) =>
                change({ ...value, monthlyMortgageInsuranceMinor })
              }
              showCurrencyHint={false}
            />
            <MoneyField
              currency={currency}
              disabled={disabled}
              required={false}
              label="Other charges"
              minor={value.monthlyOtherChargesMinor}
              onChange={(monthlyOtherChargesMinor) =>
                change({ ...value, monthlyOtherChargesMinor })
              }
              showCurrencyHint={false}
            />
            <MoneyField
              currency={currency}
              disabled={disabled}
              required={false}
              label="Total payment"
              minor={value.totalMonthlyPaymentMinor}
              onChange={(totalMonthlyPaymentMinor) =>
                change({ ...value, totalMonthlyPaymentMinor })
              }
              showCurrencyHint={false}
            />
            <MortgageStatementPaymentSummary currency={currency} value={value} />
            <p {...stylex.props(styles.paymentHint)}>
              Blank components are unknown; enter 0 when confirmed.
            </p>
          </div>
        </FieldGroup>
        <Field className={stylex.props(styles.sourceGroup).className} label="Source" required>
          <input
            autoComplete="off"
            disabled={disabled}
            maxLength={256}
            onChange={(event) => change({ ...value, source: event.target.value })}
            value={value.source}
          />
        </Field>
      </div>

      <DecisionActions
        message={
          readOnly
            ? "Read-only access prevents changes."
            : pending || submitting
              ? "Saving…"
              : undefined
        }
        primary={
          <Button disabled={disabled} type="submit">
            Save statement
          </Button>
        }
        secondary={
          onCancel ? (
            <Button disabled={disabled} onClick={onCancel} type="button" variant="secondary">
              Cancel
            </Button>
          ) : undefined
        }
        state={
          readOnly ? "readonly" : pending || submitting ? "loading" : error ? "invalid" : "ready"
        }
      />
    </form>
  );
}

function money(minor: string | null, currency: string) {
  return { currency, minor: minor ?? "" };
}

function nullableMoney(minor: string | null, currency: string) {
  return minor === null ? null : { currency, minor };
}

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}
