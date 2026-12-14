"use client";

import { useState } from "react";
import type { MoneyDto } from "../domain/src/money";
import type { SavePaycheckAttributionRequestInput } from "../domain/src/paycheck-review-validation";
import { Button } from "./button";
import { Cluster, Stack } from "./layout";
import { MoneyField } from "./money-field";
import { formatMoneyValue } from "./money-input";
import { SelectField } from "./select";
import { FieldGroup } from "./setup";

type Split = SavePaycheckAttributionRequestInput["splits"][number];
type Occurrence = Readonly<{ obligationId: string; dueOn: string; label: string }>;
type Draft = { key: string; occurrence: string; minor: string | null };
const occurrenceKey = (value: Pick<Occurrence, "obligationId" | "dueOn">) =>
  `${value.obligationId}:${value.dueOn}`;

/** Mount with a source/revision key: editing is a local draft until explicit save. */
export function PaymentAssignment({
  amount,
  occurrences,
  initialSplits,
  busy,
  error,
  onSave,
  onCancel,
}: Readonly<{
  amount: MoneyDto;
  occurrences: readonly Occurrence[];
  initialSplits: readonly Split[];
  busy: boolean;
  error?: string | null;
  onSave(splits: readonly Split[]): void;
  onCancel(): void;
}>) {
  const [rows, setRows] = useState<readonly Draft[]>(() =>
    initialSplits.map((split) => ({
      key: crypto.randomUUID(),
      occurrence: occurrenceKey(split),
      minor: split.amount.minor.replace("-", ""),
    })),
  );
  const available = BigInt(amount.minor.replace("-", ""));
  const assigned = rows.reduce((sum, row) => sum + BigInt(row.minor ?? "0"), 0n);
  const valid =
    assigned <= available &&
    rows.every(
      (row) =>
        occurrences.some((item) => occurrenceKey(item) === row.occurrence) &&
        row.minor !== null &&
        BigInt(row.minor) > 0n,
    ) &&
    new Set(rows.map((row) => row.occurrence)).size === rows.length;
  const remaining = available - assigned;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !valid) return;
        onSave(
          rows.map((row) => {
            const occurrence = occurrences.find((item) => occurrenceKey(item) === row.occurrence)!;
            return {
              obligationId: occurrence.obligationId,
              dueOn: occurrence.dueOn,
              amount: {
                currency: amount.currency,
                minor: `${amount.minor.startsWith("-") ? "-" : ""}${row.minor}`,
              },
            };
          }),
        );
      }}
    >
      <FieldGroup legend="Assign payment">
        <Stack gap="lg">
          {rows.map((row, index) => (
            <Stack key={row.key} gap="sm">
              <SelectField
                label={`Commitment ${index + 1}`}
                value={row.occurrence}
                disabled={busy}
                required
                options={occurrences.map((item) => ({
                  id: occurrenceKey(item),
                  label: `${item.label} · ${item.dueOn}`,
                  disabled: rows.some(
                    (other) => other.key !== row.key && other.occurrence === occurrenceKey(item),
                  ),
                }))}
                onChange={(occurrence) =>
                  setRows((values) =>
                    values.map((value) =>
                      value.key === row.key ? { ...value, occurrence } : value,
                    ),
                  )
                }
              />
              <MoneyField
                label={`Assigned amount ${index + 1}`}
                currency={amount.currency}
                minor={row.minor}
                disabled={busy}
                onChange={(minor) =>
                  setRows((values) =>
                    values.map((value) => (value.key === row.key ? { ...value, minor } : value)),
                  )
                }
              />
              <Cluster>
                <Button
                  variant="quiet"
                  disabled={busy}
                  onClick={() =>
                    setRows((values) => values.filter((value) => value.key !== row.key))
                  }
                >
                  Remove assignment {index + 1}
                </Button>
              </Cluster>
            </Stack>
          ))}
          <Cluster>
            <Button
              variant="secondary"
              disabled={busy || rows.length >= occurrences.length || rows.length >= 100}
              onClick={() =>
                setRows((values) => [
                  ...values,
                  {
                    key: crypto.randomUUID(),
                    occurrence: "",
                    minor: remaining > 0n ? remaining.toString() : null,
                  },
                ])
              }
            >
              Add commitment
            </Button>
          </Cluster>
          <p role={remaining < 0n ? "alert" : undefined}>
            {remaining < 0n
              ? "Assignments exceed this payment."
              : `${formatMoneyValue({ currency: amount.currency, minor: remaining.toString() })} ${amount.minor.startsWith("-") ? "from flexible spending" : "returned to flexible spending"}`}
          </p>
          {error ? <p role="alert">{error}</p> : null}
          <Cluster>
            <Button type="submit" disabled={busy || !valid}>
              {busy ? "Saving…" : "Save assignments"}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          </Cluster>
        </Stack>
      </FieldGroup>
    </form>
  );
}
