"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";

import type {
  InvestmentDecisionChoice,
  InvestmentDecisionDto,
} from "../domain/src/investment-decisions";
import { Button } from "./button";
import { Field } from "./field";
import { formatQuantity, formatUnitPrice } from "./investment-decision";
import { formatMoneyValue } from "./money-input";
import { FieldGroup } from "./setup";
import { Timestamp } from "./timestamp";
import { styles } from "./investment-decision-record.stylex";

export type InvestmentDecisionRecorderValue = Readonly<{
  choice: "" | InvestmentDecisionChoice;
  note: string;
}>;

export type InvestmentDecisionRecorderProps = Readonly<{
  choice: InvestmentDecisionRecorderValue["choice"];
  note: string;
  onChange(value: InvestmentDecisionRecorderValue): void;
  onSubmit(): Promise<void>;
  /** True only when fresh saved evidence has a met rule and proposal. */
  canConsiderSale: boolean;
  pending: boolean;
  readOnly: boolean;
  error?: string;
}>;

const choices: readonly Readonly<{
  value: InvestmentDecisionChoice;
  label: string;
  description: string;
}>[] = [
  {
    value: "keep",
    label: "Keep holding",
    description: "Stay invested for now.",
  },
  {
    value: "revisit",
    label: "Revisit later",
    description: "Record that you want to review this again.",
  },
  {
    value: "consider-sale",
    label: "Consider a sale",
    description: "Review selling the proposed portion.",
  },
];

/** A controlled record of an explicit investment decision. */
export function InvestmentDecisionRecorder({
  canConsiderSale,
  choice,
  error,
  note,
  onChange,
  onSubmit,
  pending,
  readOnly,
}: InvestmentDecisionRecorderProps) {
  const [localError, setLocalError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const disabled = pending || submitting || readOnly;
  const message = error ?? localError;

  const change = (value: InvestmentDecisionRecorderValue) => {
    setLocalError(undefined);
    onChange(value);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    if (!choice) {
      setLocalError("Choose a decision before saving.");
      return;
    }
    if (choice === "consider-sale" && !canConsiderSale) {
      setLocalError(
        "A fresh quote that meets the saved rule is required before you can consider a sale.",
      );
      return;
    }
    if (note.length > 1_000) {
      setLocalError("Keep the note to 1,000 characters or fewer.");
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit();
    } catch (reason) {
      setLocalError(messageFrom(reason, "The decision could not be saved."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form {...stylex.props(styles.form)} noValidate onSubmit={submit}>
      <FieldGroup
        description="Save your choice with the evidence shown for this holding."
        legend="Your decision"
        message={message}
        state={message ? "invalid" : disabled ? (readOnly ? "readonly" : "loading") : "default"}
      >
        <div {...stylex.props(styles.choices)} role="radiogroup" aria-label="Investment decision">
          {choices.map((item) => {
            const unavailable = item.value === "consider-sale" && !canConsiderSale;
            const checked = choice === item.value;
            return (
              <label
                {...stylex.props(
                  styles.choice,
                  checked ? styles.choiceSelected : null,
                  disabled || unavailable ? styles.choiceDisabled : null,
                )}
                key={item.value}
              >
                <input
                  {...stylex.props(styles.radio)}
                  checked={checked}
                  disabled={disabled || unavailable}
                  name="investment-decision"
                  onChange={() => change({ choice: item.value, note })}
                  type="radio"
                  value={item.value}
                />
                <span {...stylex.props(styles.choiceCopy)}>
                  <span {...stylex.props(styles.choiceTitle)}>{item.label}</span>
                  <span {...stylex.props(styles.choiceDescription)}>{item.description}</span>
                </span>
              </label>
            );
          })}
        </div>
        {!canConsiderSale ? (
          <p {...stylex.props(styles.blocked)}>
            A fresh quote that meets the saved rule is required before you can consider a sale.
          </p>
        ) : null}
        <div {...stylex.props(styles.noteRow)}>
          <Field label="Note" hint="Optional. Saved with this decision.">
            <textarea
              disabled={disabled}
              maxLength={1_000}
              onChange={(event) => change({ choice, note: event.target.value })}
              rows={3}
              value={note}
            />
          </Field>
          <p {...stylex.props(styles.count)} aria-live="polite">
            {note.length} / 1000
          </p>
        </div>
        <Button disabled={disabled} type="submit">
          {pending || submitting ? "Saving decision…" : "Save decision"}
        </Button>
      </FieldGroup>
    </form>
  );
}

export type InvestmentDecisionHistoryProps = Readonly<{
  decisions: readonly InvestmentDecisionDto[];
}>;

/** Immutable evidence snapshots. These facts are not recalculated from a current quote. */
export function InvestmentDecisionHistory({ decisions }: InvestmentDecisionHistoryProps) {
  return (
    <section {...stylex.props(styles.history)} aria-label="Decision history">
      <h2 {...stylex.props(styles.historyHeading)}>Decision history</h2>
      {decisions.length === 0 ? (
        <p {...stylex.props(styles.historyEmpty)}>No decisions have been saved for this holding.</p>
      ) : (
        decisions.map((decision) => <DecisionEvidence decision={decision} key={decision.id} />)
      )}
    </section>
  );
}

function DecisionEvidence({ decision }: Readonly<{ decision: InvestmentDecisionDto }>) {
  const quote = decision.evaluation.operands.quote;
  const proposal = decision.evaluation.proposal;
  return (
    <details {...stylex.props(styles.details)}>
      <summary {...stylex.props(styles.summary)}>
        <span {...stylex.props(styles.summaryTitle)}>{choiceLabel(decision.choice)}</span>
        <span {...stylex.props(styles.summaryMeta)}>
          <Timestamp value={decision.recordedAt} />
        </span>
        <span {...stylex.props(styles.summaryMeta)}>
          View evidence <span aria-hidden="true">⌄</span>
        </span>
      </summary>
      <div {...stylex.props(styles.evidence)}>
        <dl {...stylex.props(styles.values)}>
          <Value
            label="Saved rule"
            value={`${describeRule(decision.rule)} · v${decision.ruleRevision}`}
          />
          <Value label="Captured evaluation" value={evaluationLabel(decision.evaluation.status)} />
          <Value
            label="Quote age limit at review"
            value={`${decision.maxQuoteAgeSeconds} seconds`}
          />
          <Value
            label="Observed quote"
            value={
              quote ? (
                <>
                  {formatUnitPrice(quote.unitPrice)} · {quote.source} ·{" "}
                  <Timestamp value={quote.observedAt} />
                </>
              ) : (
                "No quote was captured."
              )
            }
          />
          {proposal ? (
            <>
              <Value label="Captured proposal quantity" value={formatQuantity(proposal.quantity)} />
              <Value
                label="Captured gross proceeds"
                value={formatMoneyValue(proposal.grossProceeds)}
              />
            </>
          ) : (
            <Value label="Captured proposal" value="No review proposal was captured." />
          )}
        </dl>
        {decision.note ? <p {...stylex.props(styles.note)}>{decision.note}</p> : null}
      </div>
    </details>
  );
}

function Value({ label, value }: Readonly<{ label: string; value: ReactNode }>) {
  return (
    <div {...stylex.props(styles.value)}>
      <dt {...stylex.props(styles.valueLabel)}>{label}</dt>
      <dd {...stylex.props(styles.valueText)}>{value}</dd>
    </div>
  );
}

function choiceLabel(choice: InvestmentDecisionChoice): string {
  return choices.find((item) => item.value === choice)?.label ?? "Saved decision";
}

function describeRule(decision: InvestmentDecisionDto["rule"]): string {
  if (decision.kind === "price-above")
    return `Price at or above ${formatUnitPrice(decision.threshold)}`;
  if (decision.kind === "price-below")
    return `Price at or below ${formatUnitPrice(decision.threshold)}`;
  if (decision.kind === "cost-basis-multiple")
    return `${formatScaledInteger(decision.multipleBps, 4)}× cost basis`;
  return "Saved condition";
}

function evaluationLabel(status: InvestmentDecisionDto["evaluation"]["status"]): string {
  if (status === "met") return "Condition met";
  if (status === "not-met") return "Condition not met";
  if (status === "stale") return "Quote was stale";
  return "Condition unavailable";
}

function formatScaledInteger(value: number, scale: number): string {
  const whole = Math.trunc(value / 10 ** scale);
  const fraction = String(value % 10 ** scale)
    .padStart(scale, "0")
    .replace(/0+$/, "");
  return `${whole}${fraction ? `.${fraction}` : ""}`;
}

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}
