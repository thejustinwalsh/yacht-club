"use client";

import { useState } from "react";
import * as stylex from "@stylexjs/stylex";

import type { MortgageAssetScenarioInput } from "../domain/src/mortgage-asset-scenario-input";
import { Button, Cluster, Field, FieldGroup, MoneyField, Stack } from "./index";
import { CalendarDateField } from "./date-picker";
import { styles } from "./mortgage-asset-scenario-editor.stylex";

export type MortgageAssetScenarioAvailableLot = Readonly<{
  id: string;
  label: string;
  quoteId: string | null;
  metadataRevision: number | null;
  taxAssumptionId: string | null;
  taxAssumptionRevision: number | null;
}>;

export type MortgageAssetScenarioEditorProps = Readonly<{
  value: MortgageAssetScenarioInput;
  onChange(value: MortgageAssetScenarioInput): void;
  onSubmit(): void;
  onCancel(): void;
  pending?: boolean;
  error?: string;
  readOnly?: boolean;
  availableLots: readonly MortgageAssetScenarioAvailableLot[];
}>;

let contributionSequence = 0;

export function MortgageAssetScenarioEditor({
  availableLots,
  error,
  onCancel,
  onChange,
  onSubmit,
  pending = false,
  readOnly = false,
  value,
}: MortgageAssetScenarioEditorProps) {
  const [search, setSearch] = useState("");
  const visibleLots = availableLots.filter((lot) =>
    lot.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const disabled = pending || readOnly;
  const selectedById = new Map(value.selectedLots.map((lot) => [lot.lotId, lot]));

  function update(next: Partial<MortgageAssetScenarioInput>) {
    onChange({ ...value, ...next });
  }

  function toggleLot(available: MortgageAssetScenarioAvailableLot, selected: boolean) {
    if (selected) {
      const existing = selectedById.get(available.id);
      const next = existing ?? {
        lotId: available.id,
        quoteId: available.quoteId,
        fees: { currency: value.extraMonthlyPrincipal.currency, minor: "" },
        taxAssumptionId: available.taxAssumptionId,
        taxAssumptionRevision: available.taxAssumptionRevision,
        metadataRevision: available.metadataRevision,
      };
      update({
        selectedLots: [...value.selectedLots.filter((lot) => lot.lotId !== available.id), next],
      });
      return;
    }
    update({ selectedLots: value.selectedLots.filter((lot) => lot.lotId !== available.id) });
  }

  function updateLotFees(lotId: string, minor: string | null) {
    update({
      selectedLots: value.selectedLots.map((lot) =>
        lot.lotId === lotId
          ? {
              ...lot,
              fees: { currency: value.extraMonthlyPrincipal.currency, minor: minor ?? "" },
            }
          : lot,
      ),
    });
  }

  function addContribution() {
    contributionSequence += 1;
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `contribution-${Date.now()}-${contributionSequence}`;
    update({
      contributions: [
        ...value.contributions,
        {
          id,
          date: value.startsOn,
          amount: { currency: value.extraMonthlyPrincipal.currency, minor: "" },
        },
      ],
    });
  }

  return (
    <form
      {...stylex.props(styles.root)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) onSubmit();
      }}
      noValidate
    >
      <FieldGroup
        legend="Scenario details"
        state={readOnly ? "readonly" : error ? "invalid" : "default"}
      >
        <div {...stylex.props(styles.twoColumn)}>
          <Field label="Name" required>
            <input
              value={value.name}
              disabled={disabled}
              onChange={(event) => update({ name: event.target.value })}
            />
          </Field>
          <MoneyField
            label="Extra monthly principal"
            currency={value.extraMonthlyPrincipal.currency}
            minor={value.extraMonthlyPrincipal.minor || null}
            disabled={disabled}
            onChange={(minor) =>
              update({
                extraMonthlyPrincipal: {
                  currency: value.extraMonthlyPrincipal.currency,
                  minor: minor ?? "",
                },
              })
            }
          />
          <CalendarDateField
            label="Starts"
            value={value.startsOn}
            maxValue={value.endsOn}
            disabled={disabled}
            required
            onChange={(startsOn) => update({ startsOn })}
          />
          <CalendarDateField
            label="Ends"
            value={value.endsOn}
            minValue={value.startsOn}
            disabled={disabled}
            required
            onChange={(endsOn) => update({ endsOn })}
          />
        </div>
      </FieldGroup>

      <FieldGroup
        legend="Investments"
        description="Choose lots to include in this scenario."
        state={readOnly ? "readonly" : "default"}
      >
        {availableLots.length > 6 && (
          <Field label="Find an investment">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Field>
        )}
        {availableLots.length === 0 ? (
          <div {...stylex.props(styles.metadata)}>
            Add investment lots to compare their after-tax value.
          </div>
        ) : (
          <ul aria-label="Investment lots" {...stylex.props(styles.lotList)}>
            {visibleLots.map((available) => {
              const selected = selectedById.get(available.id);
              return (
                <li key={available.id} {...stylex.props(styles.lotRow)}>
                  <label {...stylex.props(styles.lotChoice)}>
                    <input
                      {...stylex.props(styles.checkbox)}
                      type="checkbox"
                      checked={selected !== undefined}
                      disabled={disabled}
                      onChange={(event) => toggleLot(available, event.target.checked)}
                    />
                    <span {...stylex.props(styles.lotCopy)}>
                      <span {...stylex.props(styles.lotLabel)}>{available.label}</span>
                      <span {...stylex.props(styles.metadata)}>
                        {(selected ? selected.quoteId : available.quoteId)
                          ? "Saved price"
                          : "Price needed"}
                      </span>
                      {selected && selected.metadataRevision === null ? (
                        <span {...stylex.props(styles.missing)}>Tax details needed.</span>
                      ) : null}
                    </span>
                  </label>
                  {selected ? (
                    <MoneyField
                      label="Selling fees"
                      currency={value.extraMonthlyPrincipal.currency}
                      minor={selected.fees.minor || null}
                      disabled={disabled}
                      onChange={(minor) => updateLotFees(available.id, minor)}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </FieldGroup>

      <FieldGroup
        legend="Contributions"
        description="Use a negative amount for a planned withdrawal."
        state={readOnly ? "readonly" : "default"}
      >
        <Stack gap="sm">
          {value.contributions.length === 0 ? (
            <div {...stylex.props(styles.metadata)}>No contributions added.</div>
          ) : (
            <ul {...stylex.props(styles.contributionList)}>
              {value.contributions.map((contribution) => (
                <li key={contribution.id} {...stylex.props(styles.contributionRow)}>
                  <CalendarDateField
                    label="Date"
                    value={contribution.date}
                    minValue={value.startsOn}
                    maxValue={value.endsOn}
                    disabled={disabled}
                    required
                    onChange={(date) =>
                      update({
                        contributions: value.contributions.map((item) =>
                          item.id === contribution.id ? { ...item, date } : item,
                        ),
                      })
                    }
                  />
                  <MoneyField
                    label="Amount"
                    currency={value.extraMonthlyPrincipal.currency}
                    minor={contribution.amount.minor || null}
                    disabled={disabled}
                    onChange={(minor) =>
                      update({
                        contributions: value.contributions.map((item) =>
                          item.id === contribution.id
                            ? {
                                ...item,
                                amount: {
                                  currency: value.extraMonthlyPrincipal.currency,
                                  minor: minor ?? "",
                                },
                              }
                            : item,
                        ),
                      })
                    }
                  />
                  <Button
                    type="button"
                    variant="quiet"
                    size="compact"
                    disabled={disabled}
                    {...stylex.props(styles.remove)}
                    onClick={() =>
                      update({
                        contributions: value.contributions.filter(
                          (item) => item.id !== contribution.id,
                        ),
                      })
                    }
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <Button
            type="button"
            variant="secondary"
            size="compact"
            disabled={disabled}
            onClick={addContribution}
          >
            Add contribution
          </Button>
        </Stack>
      </FieldGroup>

      <div {...stylex.props(styles.actions)}>
        <div {...stylex.props(styles.errorSlot)} role={error ? "alert" : undefined}>
          {error ?? (pending ? "Saving…" : "")}
        </div>
        <Cluster gap="sm" align="center">
          <Button type="button" variant="quiet" disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={disabled}>
            {pending ? "Saving…" : readOnly ? "Close" : "Save scenario"}
          </Button>
        </Cluster>
      </div>
    </form>
  );
}
