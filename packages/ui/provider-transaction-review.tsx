"use client";

import * as stylex from "@stylexjs/stylex";
import type { LedgerClassification } from "../domain/src/ledger-reconciliation";
import { Button, DecisionActions, ReviewRow, Stack, Status, Surface } from "./index";
import { SelectField } from "./select";
import { Timestamp } from "./timestamp";
import { tokens } from "./tokens.stylex";

export type TransactionReviewItem = Readonly<{
  id: string;
  description: string;
  postedAt: string;
  amount: string;
  currency: string;
  pending: boolean;
  classification?: LedgerClassification;
  unavailableReason?: string;
  replacementOptions?: readonly Readonly<{ id: string; label: string }>[];
  replacementSourceId?: string;
  replacementLabel?: string;
  matchReviewRequired?: boolean;
  confirmedSeparateEntry?: boolean;
}>;

const classifications = [
  { id: "purchase", label: "Purchase" },
  { id: "refund", label: "Refund" },
  { id: "income", label: "Other income" },
  { id: "paycheck", label: "Paycheck" },
  { id: "transfer", label: "Transfer" },
  { id: "card-repayment", label: "Card payment" },
] satisfies { id: LedgerClassification; label: string }[];

const styles = stylex.create({
  list: { listStyle: "none", padding: 0, margin: 0, display: "grid", gap: tokens.space3 },
  amount: { whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" },
  control: { width: "100%", minWidth: 0, maxWidth: "18rem" },
  error: { color: tokens.colorDanger, margin: 0 },
});

/** Controlled review composition: no inference, network calls or financial writes. */
export function ProviderTransactionReview({
  items,
  busy = false,
  error,
  onClassify,
  onReplace,
  onConfirm,
  onRefresh,
  onMatch,
  onClearMatch,
  onSeparate,
}: Readonly<{
  items: readonly TransactionReviewItem[];
  busy?: boolean;
  error?: string;
  onClassify(id: string, classification: LedgerClassification): void;
  onReplace(id: string, sourceId: string): void;
  onConfirm(): void;
  onRefresh(): void;
  onMatch?(id: string): void;
  onClearMatch?(id: string): void;
  onSeparate?(id: string, confirmed: boolean): void;
}>) {
  const selected = items.filter(
    (item) =>
      item.classification &&
      !item.unavailableReason &&
      (!item.replacementOptions?.length || item.replacementSourceId) &&
      (!item.matchReviewRequired || item.replacementLabel || item.confirmedSeparateEntry),
  ).length;
  return (
    <Surface aria-label="Provider transaction review">
      <Stack gap="md">
        <ul {...stylex.props(styles.list)} aria-label="Transactions to review">
          {items.map((item) => (
            <ReviewRow
              key={item.id}
              title={item.description || "Transaction"}
              description={<Timestamp value={item.postedAt} />}
              amount={
                <span {...stylex.props(styles.amount)}>
                  {item.amount} {item.currency}
                </span>
              }
              status={
                <Status tone={item.pending ? "warning" : "neutral"}>
                  {item.pending ? "Pending" : "Posted"}
                </Status>
              }
              state={
                item.unavailableReason === "Already imported"
                  ? "complete"
                  : item.unavailableReason
                    ? "attention"
                    : "default"
              }
              action={
                item.unavailableReason ? (
                  <span>{item.unavailableReason}</span>
                ) : (
                  <Stack gap="sm">
                    <div {...stylex.props(styles.control)}>
                      <SelectField
                        label={`Classification for ${item.description || "transaction"}`}
                        value={item.classification ?? ""}
                        placeholder="Choose classification"
                        options={classifications}
                        disabled={busy}
                        onChange={(value) => {
                          const choice = classifications.find((option) => option.id === value);
                          if (choice) onClassify(item.id, choice.id);
                        }}
                      />
                    </div>
                    {!item.pending && !item.replacementOptions?.length && onMatch ? (
                      <Button variant="secondary" disabled={busy} onClick={() => onMatch(item.id)}>
                        {item.replacementLabel ? "Change matched entry" : "Match an imported entry"}
                      </Button>
                    ) : null}
                    {item.matchReviewRequired && !item.replacementLabel && onSeparate ? (
                      <Button
                        variant={item.confirmedSeparateEntry ? "primary" : "secondary"}
                        disabled={busy}
                        aria-pressed={item.confirmedSeparateEntry ?? false}
                        onClick={() => onSeparate(item.id, !item.confirmedSeparateEntry)}
                      >
                        Separate transaction
                      </Button>
                    ) : null}
                    {item.replacementLabel ? (
                      <>
                        <span>Replaces {item.replacementLabel}</span>
                        {onClearMatch ? (
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() => onClearMatch(item.id)}
                          >
                            Keep as separate entry
                          </Button>
                        ) : null}
                      </>
                    ) : null}
                    {item.replacementOptions?.length ? (
                      <div {...stylex.props(styles.control)}>
                        <SelectField
                          label="Imported entry to replace"
                          value={item.replacementSourceId ?? ""}
                          placeholder="Choose imported entry"
                          options={item.replacementOptions}
                          disabled={busy}
                          hint="Choose explicitly; no replacement is inferred."
                          onChange={(value) => onReplace(item.id, value)}
                        />
                      </div>
                    ) : null}
                  </Stack>
                )
              }
            />
          ))}
        </ul>
        {items.length === 0 ? <p>No transactions to review.</p> : null}
        {error ? (
          <p role="alert" {...stylex.props(styles.error)}>
            {error}
          </p>
        ) : null}
        <DecisionActions
          primary={
            <Button disabled={busy || selected === 0} onClick={onConfirm}>
              {busy
                ? "Importing…"
                : selected === 0
                  ? "Confirm transactions"
                  : `Confirm ${selected} ${selected === 1 ? "transaction" : "transactions"}`}
            </Button>
          }
          secondary={
            <Button variant="secondary" disabled={busy} onClick={onRefresh}>
              Refresh
            </Button>
          }
        />
      </Stack>
    </Surface>
  );
}
