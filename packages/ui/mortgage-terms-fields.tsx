"use client";

import { useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";

import { parseSaveMortgageTermsRequest, type MortgageTermsDto } from "../domain/src/mortgage-terms";
import { Button } from "./button";
import { CalendarDateField } from "./date-picker";
import { Field } from "./field";
import { MoneyField } from "./money-field";
import { DecisionActions, FieldGroup } from "./setup";
import { SelectField } from "./select";
import { styles } from "./mortgage-terms-fields.stylex";

export type MortgageTermsEditorProps = Readonly<{
  value: MortgageTermsDto;
  onChange(value: MortgageTermsDto): void;
  onSubmit(terms: MortgageTermsDto): Promise<void>;
  pending: boolean;
  readOnly: boolean;
  canSave?: boolean;
  error?: string;
  onCancel?(): void;
}>;

const rateTypes = [
  { id: "fixed", label: "Fixed" },
  { id: "adjustable", label: "Adjustable" },
  { id: "unknown", label: "Unknown" },
] as const;
const repayments = [
  { id: "fully-amortizing", label: "Fully amortizing" },
  { id: "interest-only", label: "Interest only" },
  { id: "balloon", label: "Balloon" },
  { id: "negative-amortization", label: "Negative amortization" },
  { id: "unknown", label: "Unknown" },
] as const;
const paymentFrequencies = [
  { id: "monthly", label: "Monthly" },
  { id: "other", label: "Other" },
  { id: "unknown", label: "Unknown" },
] as const;
const interestConventions = [
  { id: "monthly-note-rate", label: "Monthly note rate" },
  { id: "other", label: "Other" },
  { id: "unknown", label: "Unknown" },
] as const;
const loanStatuses = [
  { id: "current", label: "Current" },
  { id: "delinquent", label: "Delinquent" },
  { id: "forbearance", label: "Forbearance" },
  { id: "modified", label: "Modified" },
  { id: "unknown", label: "Unknown" },
] as const;
const applications = [
  { id: "principal-only", label: "Principal only" },
  { id: "unknown", label: "Unknown" },
] as const;
const prepaymentPenalties = [
  { id: "none", label: "None" },
  { id: "known-not-modeled", label: "Known, not modeled" },
  { id: "unknown", label: "Unknown" },
] as const;

/**
 * Controlled entry for mortgage terms evidence. It intentionally collects
 * unsupported and unknown loan facts without claiming a scenario is ready.
 */
export function MortgageTermsEditor({
  error: externalError,
  onCancel,
  onChange,
  onSubmit,
  pending,
  readOnly,
  canSave = true,
  value,
}: MortgageTermsEditorProps) {
  const [localError, setLocalError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const disabled = readOnly || pending || submitting;
  const error = externalError ?? localError;
  const state = error
    ? "invalid"
    : readOnly
      ? "readonly"
      : pending || submitting
        ? "loading"
        : "default";
  const change = (next: MortgageTermsDto) => {
    setLocalError(undefined);
    onChange(next);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled || !canSave) return;
    if (!event.currentTarget.checkValidity()) {
      setLocalError("Check the loan terms fields before saving.");
      return;
    }
    let terms: MortgageTermsDto;
    try {
      terms = parseSaveMortgageTermsRequest({
        householdId: "editor",
        requestId: "editor",
        expectedRevision: 0,
        terms: value,
      }).terms;
    } catch (reason) {
      setLocalError(messageFrom(reason, "Check the loan terms."));
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(terms);
    } catch (reason) {
      setLocalError(messageFrom(reason, "Loan terms could not be saved."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form {...stylex.props(styles.form)} noValidate onSubmit={submit}>
      {error ? (
        <p role="alert" {...stylex.props(styles.error)}>
          {error}
        </p>
      ) : null}
      <p {...stylex.props(styles.currency)}>Amounts in {value.currency}</p>
      <div {...stylex.props(styles.split)}>
        <div {...stylex.props(styles.column)}>
          <FieldGroup
            className={stylex.props(styles.group).className}
            bordered={false}
            legend="Loan structure"
            state={state}
          >
            <div {...stylex.props(styles.column)}>
              <SelectField
                disabled={disabled}
                label="Rate type"
                layout="row"
                onChange={(rateType) =>
                  change({
                    ...value,
                    rateType: rateType as MortgageTermsDto["rateType"],
                  })
                }
                options={rateTypes}
                value={value.rateType}
              />
              <SelectField
                disabled={disabled}
                label="Repayment"
                layout="row"
                onChange={(amortization) =>
                  change({
                    ...value,
                    amortization: amortization as MortgageTermsDto["amortization"],
                  })
                }
                options={repayments}
                value={value.amortization}
              />
              <SelectField
                disabled={disabled}
                label="Payment frequency"
                layout="row"
                onChange={(paymentFrequency) =>
                  change({
                    ...value,
                    paymentFrequency: paymentFrequency as MortgageTermsDto["paymentFrequency"],
                  })
                }
                options={paymentFrequencies}
                value={value.paymentFrequency}
              />
              <SelectField
                disabled={disabled}
                label="Interest calculation"
                layout="row"
                onChange={(interestConvention) =>
                  change({
                    ...value,
                    interestConvention:
                      interestConvention as MortgageTermsDto["interestConvention"],
                  })
                }
                options={interestConventions}
                value={value.interestConvention}
              />
              <SelectField
                disabled={disabled}
                label="Loan status"
                layout="row"
                onChange={(servicingStatus) =>
                  change({
                    ...value,
                    servicingStatus: servicingStatus as MortgageTermsDto["servicingStatus"],
                  })
                }
                options={loanStatuses}
                value={value.servicingStatus}
              />
            </div>
          </FieldGroup>

          <FieldGroup
            className={stylex.props(styles.group).className}
            bordered={false}
            legend="Extra payments"
            state={state}
          >
            <div {...stylex.props(styles.column)}>
              <SelectField
                disabled={disabled}
                label="Application"
                layout="row"
                onChange={(extraPrincipalApplication) =>
                  change({
                    ...value,
                    extraPrincipalApplication:
                      extraPrincipalApplication as MortgageTermsDto["extraPrincipalApplication"],
                  })
                }
                options={applications}
                value={value.extraPrincipalApplication}
              />
              <SelectField
                disabled={disabled}
                label="Prepayment penalty"
                layout="row"
                onChange={(prepaymentPenalty) =>
                  change({
                    ...value,
                    prepaymentPenalty: prepaymentPenalty as MortgageTermsDto["prepaymentPenalty"],
                  })
                }
                options={prepaymentPenalties}
                value={value.prepaymentPenalty}
              />
              {value.prepaymentPenalty === "unknown" ? (
                <p {...stylex.props(styles.penaltyNote)}>
                  Unknown means the agreement has not confirmed whether a penalty applies.
                </p>
              ) : null}
            </div>
          </FieldGroup>
        </div>

        <div {...stylex.props(styles.column)}>
          <FieldGroup
            className={stylex.props(styles.group).className}
            bordered={false}
            legend="Contract"
            state={state}
          >
            <div {...stylex.props(styles.column)}>
              <MoneyField
                currency={value.currency}
                disabled={disabled}
                label="Original principal"
                layout="row"
                minor={value.originalPrincipal?.minor ?? null}
                onChange={(minor) =>
                  change({
                    ...value,
                    originalPrincipal: minor === null ? null : { currency: value.currency, minor },
                  })
                }
                required={false}
                showCurrencyHint={false}
              />
              <Field label="Original term (months)" layout="row">
                <input
                  disabled={disabled}
                  inputMode="numeric"
                  max={1200}
                  min={1}
                  onChange={(event) =>
                    change({
                      ...value,
                      originalTermMonths:
                        event.target.value === "" ? null : Number(event.target.value),
                    })
                  }
                  type="number"
                  value={value.originalTermMonths ?? ""}
                />
              </Field>
              <CalendarDateField
                disabled={disabled}
                label="First payment"
                layout="row"
                onChange={(firstContractualPaymentOn) =>
                  change({
                    ...value,
                    firstContractualPaymentOn: firstContractualPaymentOn || null,
                  })
                }
                value={value.firstContractualPaymentOn ?? ""}
              />
              <Field label="Note interest rate (%)" layout="row">
                <input
                  autoComplete="off"
                  disabled={disabled}
                  inputMode="decimal"
                  maxLength={10}
                  onChange={(event) =>
                    change({
                      ...value,
                      annualInterestRatePercent: event.target.value || null,
                    })
                  }
                  value={value.annualInterestRatePercent ?? ""}
                />
              </Field>
              <MoneyField
                currency={value.currency}
                disabled={disabled}
                label="Monthly principal & interest"
                layout="row"
                minor={value.monthlyPrincipalAndInterest?.minor ?? null}
                onChange={(minor) =>
                  change({
                    ...value,
                    monthlyPrincipalAndInterest:
                      minor === null ? null : { currency: value.currency, minor },
                  })
                }
                required={false}
                showCurrencyHint={false}
              />
            </div>
          </FieldGroup>

          <FieldGroup
            className={stylex.props(styles.group).className}
            bordered={false}
            legend="Source"
            state={state}
          >
            <div {...stylex.props(styles.column)}>
              <CalendarDateField
                disabled={disabled}
                label="Effective date"
                layout="row"
                onChange={(effectiveOn) => change({ ...value, effectiveOn })}
                required
                value={value.effectiveOn}
              />
              <Field label="Source" layout="row" required>
                <input
                  autoComplete="off"
                  disabled={disabled}
                  maxLength={256}
                  onChange={(event) => change({ ...value, source: event.target.value })}
                  value={value.source}
                />
              </Field>
            </div>
          </FieldGroup>
        </div>
      </div>

      <DecisionActions
        align="end"
        className={stylex.props(styles.actions).className}
        message={
          readOnly
            ? "Read-only access prevents changes."
            : pending || submitting
              ? "Saving…"
              : undefined
        }
        primary={
          <Button disabled={disabled || !canSave} type="submit">
            Save terms
          </Button>
        }
        secondary={
          onCancel ? (
            <Button
              disabled={pending || submitting}
              onClick={onCancel}
              type="button"
              variant="secondary"
            >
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

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}
