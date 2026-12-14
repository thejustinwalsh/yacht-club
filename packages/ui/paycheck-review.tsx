"use client";
import { SelectField } from "./select";

import { useEffect, useRef, useState, type FormEvent, type FormHTMLAttributes } from "react";
import * as stylex from "@stylexjs/stylex";

import type { MoneyDto } from "../domain/src/money";
import type { PaycheckReviewDto } from "../domain/src/paycheck-review";
import type { SetupValue } from "../domain/src/setup";
import { Amount } from "./amount";
import { Button } from "./button";
import { Metric } from "./financial";
import { MoneyField } from "./money-field";
import { formatMoneyValue } from "./money-input";
import { DecisionActions, FieldGroup } from "./setup";
import { mergeClassName } from "./shared";
import { Status } from "./status";
import { Surface } from "./surface";
import { AnimatedNumber } from "./animated-number";
import { formatPlanCalendarDate, formatPlanPeriodRange } from "./plan-period-header";
import { styles } from "./paycheck-review.stylex";

export type ReviewConfigurationValue = Readonly<{
  sourceIncomeId: string;
  savings: SetupValue<MoneyDto>;
  confirmedGrossPay?: MoneyDto | null;
}>;

export type ReviewIncomeSource = Readonly<{ id: string; label: string }>;

export type ReviewConfigurationEditorProps = Omit<
  FormHTMLAttributes<HTMLFormElement>,
  "children" | "onChange" | "onSubmit"
> & {
  value: ReviewConfigurationValue;
  incomeSources: readonly ReviewIncomeSource[];
  currency: string;
  onChange(value: ReviewConfigurationValue): void;
  onSubmit(value: ReviewConfigurationValue): Promise<void>;
  readOnly?: boolean;
  pending?: boolean;
  submitLabel?: string;
  grossOnly?: boolean;
};

export type PaycheckReviewSummaryProps = Readonly<{
  review: PaycheckReviewDto;
}>;

type SavingsDraft = Readonly<{
  status: SetupValue<MoneyDto>["status"];
  minor: string | null;
}>;

export function ReviewConfigurationEditor({
  className,
  currency,
  incomeSources,
  onChange,
  onSubmit,
  pending = false,
  readOnly = false,
  submitLabel = "Save review settings",
  grossOnly = false,
  value,
  ...props
}: ReviewConfigurationEditorProps) {
  const [savings, setSavings] = useState<SavingsDraft>(() => draftFrom(value.savings));
  const [grossInvalid, setGrossInvalid] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const lastEmitted = useRef(value.savings);
  const disabled = readOnly || pending;
  const configurationDisabled = disabled || grossOnly;

  useEffect(() => {
    if (!sameSetupValue(value.savings, lastEmitted.current)) {
      setSavings(draftFrom(value.savings));
      lastEmitted.current = value.savings;
    }
  }, [value.savings]);

  const emit = (next: ReviewConfigurationValue) => {
    setError(undefined);
    lastEmitted.current = next.savings;
    onChange(next);
  };

  const chooseSavingsStatus = (status: SavingsDraft["status"]) => {
    const next = {
      status,
      minor: status === "not-entered" ? null : savings.minor,
    } as SavingsDraft;
    setSavings(next);
    setError(undefined);
    if (status === "not-entered") emit({ ...value, savings: { status: "not-entered" } });
    else if (next.minor !== null && isNonnegativeMinor(next.minor)) {
      emit({
        ...value,
        savings: { status, value: { currency, minor: next.minor } },
      });
    }
  };

  const changeSavingsAmount = (minor: string | null) => {
    const next = { ...savings, minor };
    setSavings(next);
    if (savings.status === "not-entered") return;
    if (minor !== null && isNonnegativeMinor(minor)) {
      emit({
        ...value,
        savings: { status: savings.status, value: { currency, minor } },
      });
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    if (!value.sourceIncomeId) {
      setError("Choose the income source for this paycheck.");
      return;
    }
    const grossMinor = value.confirmedGrossPay?.minor ?? null;
    if (grossInvalid || (grossMinor !== null && !isNonnegativeMinor(grossMinor))) {
      setError("Enter a non-negative gross pay amount, or leave it blank.");
      return;
    }
    if (grossOnly && grossMinor === null) {
      setError("Enter gross pay from this paycheck’s pay stub to continue.");
      return;
    }
    const configuredSavings = savingsValue(savings, currency);
    if (configuredSavings === null) {
      setError("Enter a non-negative savings amount, or mark it not entered.");
      return;
    }
    const next = {
      ...value,
      savings: configuredSavings,
      ...(grossMinor === null
        ? { confirmedGrossPay: null }
        : { confirmedGrossPay: { currency, minor: grossMinor } }),
    };
    try {
      await onSubmit(next);
    } catch (reason) {
      setError(messageFrom(reason, "Review settings could not be saved."));
    }
  };

  const formProps = stylex.props(styles.form);
  const amountError =
    savings.status !== "not-entered" && savings.minor !== null && !isNonnegativeMinor(savings.minor)
      ? "Savings cannot be negative."
      : undefined;
  return (
    <form
      {...props}
      {...formProps}
      noValidate
      onSubmit={submit}
      className={mergeClassName(formProps.className, className)}
    >
      <FieldGroup
        legend="Paycheck review settings"
        description={
          grossOnly
            ? "Add or update the gross amount shown on this confirmed paycheck’s pay stub."
            : "Choose the income source and savings reservation. Gross pay is optional evidence from this paycheck’s pay stub."
        }
        message={error}
        state={readOnly ? "readonly" : pending ? "loading" : error ? "invalid" : "default"}
      >
        <div {...stylex.props(styles.editorFields)}>
          <SelectField
            label="Income source"
            required
            disabled={configurationDisabled}
            value={value.sourceIncomeId}
            onChange={(sourceIncomeId) => emit({ ...value, sourceIncomeId })}
            options={incomeSources}
            placeholder="Choose income source"
          />

          <div {...stylex.props(styles.savings)}>
            <span {...stylex.props(styles.savingsLabel)} id="savings-confidence">
              Savings reservation
            </span>
            <div
              {...stylex.props(styles.choices)}
              aria-labelledby="savings-confidence"
              role="radiogroup"
            >
              {(["known", "estimated", "not-entered"] as const).map((status) => {
                const choiceProps = stylex.props(
                  styles.choice,
                  savings.status === status ? styles.choiceSelected : null,
                  disabled ? styles.choiceDisabled : null,
                );
                return (
                  <label key={status} {...choiceProps}>
                    <input
                      {...stylex.props(styles.radio)}
                      checked={savings.status === status}
                      disabled={configurationDisabled}
                      name="savings-status"
                      onChange={() => chooseSavingsStatus(status)}
                      type="radio"
                      value={status}
                    />
                    {status === "not-entered"
                      ? "Not entered"
                      : status[0]!.toUpperCase() + status.slice(1)}
                  </label>
                );
              })}
            </div>
          </div>
        </div>
        <div {...stylex.props(styles.savings)}>
          <MoneyField
            currency={currency}
            disabled={disabled || !currency}
            label="Gross pay from pay stub (optional)"
            minor={value.confirmedGrossPay?.minor ?? null}
            onValidityChange={(valid) => setGrossInvalid(!valid)}
            onChange={(minor) => {
              if (minor === null || isNonnegativeMinor(minor)) {
                emit({
                  ...value,
                  confirmedGrossPay: minor === null ? null : { currency, minor },
                });
              }
            }}
            required={grossOnly}
          />
          <p {...stylex.props(styles.editorNote)}>
            Enter the gross amount shown on this confirmed paycheck’s pay stub. Leave blank when
            unknown; net pay is not used to fill it in.
          </p>
        </div>
        {savings.status !== "not-entered" ? (
          <div {...stylex.props(styles.savings)}>
            <MoneyField
              currency={currency}
              disabled={disabled || !currency}
              label={savings.status === "estimated" ? "Estimated savings" : "Savings to set aside"}
              minor={savings.minor}
              onChange={changeSavingsAmount}
            />
            {amountError ? (
              <p {...stylex.props(styles.amountError)} role="alert">
                {amountError}
              </p>
            ) : null}
          </div>
        ) : null}
        <p {...stylex.props(styles.editorNote)}>
          {readOnly
            ? "Read-only access prevents changing review settings."
            : grossOnly
              ? "Gross pay stays separate from the confirmed net deposit and is never estimated from it."
              : "A known zero is allowed only when you enter it; it is never filled in for you."}
        </p>
      </FieldGroup>
      <DecisionActions
        message={
          readOnly
            ? "Read-only access prevents changes."
            : pending
              ? "Saving review settings…"
              : undefined
        }
        primary={
          <Button disabled={disabled} type="submit">
            {grossOnly ? "Save gross pay" : submitLabel}
          </Button>
        }
        state={readOnly ? "readonly" : pending ? "loading" : error ? "invalid" : "ready"}
      />
    </form>
  );
}

export function PaycheckReviewSummary({ review }: PaycheckReviewSummaryProps) {
  const status = reviewStatus(review.status);
  const blocked = review.status === "blocked";
  const remainder = review.allocation.flexibleRemainder;
  const shortfall =
    review.status === "shortfall" || (remainder !== null && remainder.minor.startsWith("-"));
  const hasFlexibleRemainder = remainder !== null && isNonnegativeMinor(remainder.minor);
  const formattedRemainder = hasFlexibleRemainder ? formatMoneyValue(remainder) : null;
  return (
    <Surface
      as="article"
      aria-label="Paycheck review"
      className={stylex.props(styles.summarySurface).className}
      padding="md"
    >
      <div {...stylex.props(styles.summary)}>
        <div {...stylex.props(styles.summaryContext)}>
          <div {...stylex.props(styles.contextStatus)}>
            <Status tone={status.tone}>{status.label}</Status>
          </div>
          <div {...stylex.props(styles.contextPeriod)}>
            <span {...stylex.props(styles.contextLabel)}>Pay period</span>
            <span
              title={
                review.period ? `${review.period.startsOn} — ${review.period.endsOn}` : undefined
              }
            >
              {review.period
                ? formatPlanPeriodRange(review.period.startsOn, review.period.endsOn)
                : "Period needs details"}
            </span>
          </div>
          <div {...stylex.props(styles.contextDeposit)}>
            <span {...stylex.props(styles.depositContext)}>
              <span {...stylex.props(styles.confirmedLabel)}>
                <span {...stylex.props(styles.contextLabel)}>Confirmed income</span>
                <span {...stylex.props(styles.confirmedDate)}>
                  Received{" "}
                  <time dateTime={review.deposit.confirmedOn}>
                    {formatPlanCalendarDate(review.deposit.confirmedOn)}
                  </time>
                </span>
              </span>
              <Amount size="body">{formatMoneyValue(review.actualIncome)}</Amount>
            </span>
            <details {...stylex.props(styles.incomeDisclosure)}>
              <summary {...stylex.props(styles.disclosureSummary)}>Income details</summary>
              <div {...stylex.props(styles.incomeEvidence)}>
                <Metric
                  label="Gross pay from pay stub"
                  value={
                    review.confirmedGrossPay ? (
                      moneyOrUnavailable(review.confirmedGrossPay, false, "body")
                    ) : (
                      <Amount size="body" tone="muted">
                        Not entered
                      </Amount>
                    )
                  }
                />
                <Metric
                  label="Expected income"
                  value={moneyOrUnavailable(review.expectedIncome, false, "body")}
                />
                <Metric
                  label="Variance"
                  value={moneyOrUnavailable(review.incomeVariance, true, "body")}
                />
              </div>
            </details>
          </div>
        </div>
        <section {...stylex.props(styles.allocationRail)} aria-label="Flexible remainder">
          <div {...stylex.props(styles.remainder)}>
            <div {...stylex.props(styles.remainderCopy)}>
              <span {...stylex.props(styles.remainderLabel)}>
                {shortfall ? "Shortfall" : "Flexible remainder"}
              </span>
              <p {...stylex.props(styles.remainderDescription)}>
                {shortfall
                  ? "The plan needs attention before flexible spending."
                  : hasFlexibleRemainder && remainder.minor !== "0"
                    ? "Available for everyday spending during this pay period."
                    : hasFlexibleRemainder
                      ? "No amount remains for flexible spending this pay period."
                      : "The flexible amount is unavailable until the missing details are resolved."}
              </p>
            </div>
            <div {...stylex.props(styles.remainderValue)}>
              {hasFlexibleRemainder && formattedRemainder !== null ? (
                <p {...stylex.props(styles.remainderAmount)} aria-label={formattedRemainder}>
                  <span {...stylex.props(styles.remainderCurrency)}>{remainder.currency}</span>{" "}
                  <span {...stylex.props(styles.remainderNumber)}>
                    <AnimatedNumber
                      value={formattedRemainder.slice(remainder.currency.length + 1)}
                    />
                  </span>
                </p>
              ) : shortfall && remainder !== null ? (
                <Amount size="display" tone="negative">
                  {formatMoneyValue(remainder)}
                </Amount>
              ) : (
                <Amount size="body" tone="muted">
                  Unavailable
                </Amount>
              )}
            </div>
          </div>
          <div {...stylex.props(styles.metrics)} aria-label="Paycheck allocation summary">
            <Metric
              accent={<span {...stylex.props(styles.commitmentMark)} />}
              label="Commitments"
              tone="accent"
              value={moneyOrUnavailable(review.allocation.reserved, false, "body")}
              context={
                review.reservations.length === 0
                  ? "No obligations ready to reserve"
                  : `${review.reservations.length} scheduled ${review.reservations.length === 1 ? "obligation" : "obligations"}`
              }
            />
            <Metric
              accent={<span {...stylex.props(styles.savingsMark)} />}
              label="Savings reservation"
              tone="violet"
              value={moneyOrUnavailable(review.allocation.savings, false, "body")}
              context={review.status === "estimated" ? "Estimated" : undefined}
            />
          </div>
        </section>
        {blocked || shortfall || review.status === "estimated" ? (
          <Guidance review={review} />
        ) : null}
      </div>
    </Surface>
  );
}

function Guidance({ review }: Readonly<{ review: PaycheckReviewDto }>) {
  const shortfall =
    review.status === "shortfall" ||
    (review.allocation.flexibleRemainder !== null &&
      review.allocation.flexibleRemainder.minor.startsWith("-"));
  const title =
    review.status === "blocked"
      ? "A few details are still needed"
      : shortfall
        ? "This plan has a shortfall"
        : "Some inputs are estimates";
  const text =
    review.status === "blocked"
      ? "Add the missing details before this review can calculate a plan."
      : shortfall
        ? "Review commitments and savings before confirming a plan for this paycheck."
        : "Review the estimated values before relying on this plan.";
  return (
    <section
      {...stylex.props(styles.guidance, shortfall ? styles.guidanceShortfall : null)}
      aria-label="Review guidance"
    >
      <p {...stylex.props(styles.guidanceTitle)}>{title}</p>
      <p {...stylex.props(styles.guidanceText)}>{text}</p>
      {review.missing.length > 0 ? (
        <ul {...stylex.props(styles.missing)}>
          {review.missing.map((missing) => (
            <li key={missing}>{missingGuidance(missing)}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function draftFrom(value: SetupValue<MoneyDto>): SavingsDraft {
  return value.status === "not-entered"
    ? { status: value.status, minor: null }
    : { status: value.status, minor: value.value.minor };
}

function savingsValue(draft: SavingsDraft, currency: string): SetupValue<MoneyDto> | null {
  if (draft.status === "not-entered") return { status: "not-entered" };
  if (!currency || draft.minor === null || !isNonnegativeMinor(draft.minor)) return null;
  return { status: draft.status, value: { currency, minor: draft.minor } };
}

function sameSetupValue(left: SetupValue<MoneyDto>, right: SetupValue<MoneyDto>): boolean {
  return (
    left.status === right.status &&
    (left.status === "not-entered" ||
      right.status === "not-entered" ||
      (left.value.currency === right.value.currency && left.value.minor === right.value.minor))
  );
}

function isNonnegativeMinor(value: string): boolean {
  return /^(?:0|[1-9]\d*)$/.test(value);
}

function moneyOrUnavailable(
  value: MoneyDto | null,
  variance = false,
  size: "body" | "display" = "display",
) {
  if (value === null)
    return (
      <Amount size={size} tone="muted">
        Unavailable
      </Amount>
    );
  return (
    <Amount
      size={size}
      tone={
        variance && value.minor.startsWith("-")
          ? "negative"
          : variance && value.minor !== "0"
            ? "positive"
            : "default"
      }
    >
      {formatMoneyValue(value)}
    </Amount>
  );
}

function reviewStatus(status: PaycheckReviewDto["status"]): Readonly<{
  label: string;
  tone: "neutral" | "success" | "warning" | "danger" | "info";
}> {
  if (status === "blocked") return { label: "Needs details", tone: "warning" };
  if (status === "estimated") return { label: "Estimated", tone: "warning" };
  if (status === "shortfall") return { label: "Shortfall", tone: "danger" };
  if (status === "completed") return { label: "Plan recorded", tone: "success" };
  return { label: "Ready", tone: "info" };
}

function missingGuidance(missing: PaycheckReviewDto["missing"][number]): string {
  if (missing === "savings-allocation")
    return "Choose a savings reservation or mark it not entered.";
  if (missing === "obligations" || missing === "empty-obligations-acknowledgement")
    return "Add commitments or confirm that there are none to reserve.";
  if (missing === "base-currency")
    return "Choose the household currency before reviewing this paycheck.";
  if (missing.startsWith("income-source:"))
    return "Choose the income source that received this paycheck.";
  if (missing.startsWith("income-pay:") || missing.startsWith("income-deductions:"))
    return "Complete the selected income source’s pay details.";
  if (missing.startsWith("next-expected-payday:"))
    return "Add the next expected payday for the selected income source.";
  if (missing.startsWith("obligation-amount:"))
    return "Complete the amount for each commitment due this period.";
  return "Update overdue commitments before reviewing this paycheck.";
}

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}
