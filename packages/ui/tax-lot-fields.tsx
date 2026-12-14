"use client";

import { useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";

import type { HoldingPeriodEvidence } from "../domain/src/holding-period";
import type { InvestmentLotDto } from "../domain/src/investment-rules";
import {
  parseSaveTaxLotMetadataRequest,
  type AssetTaxProfile,
  type TaxLotMetadataDto,
} from "../domain/src/tax-lot-metadata";
import { Button } from "./button";
import { DecisionActions, FieldGroup } from "./setup";
import { Field } from "./field";
import { MoneyField } from "./money-field";
import { formatMoneyValue } from "./money-input";
import { SelectField } from "./select";
import { CalendarDateField } from "./date-picker";
import { styles } from "./tax-lot-fields.stylex";

export type TaxLotAccountOption = Readonly<{
  id: string;
  name: string;
  currency: string;
}>;

export type TaxLotMetadataEditorValue = Readonly<{
  accountId: string;
  assetTaxProfile: AssetTaxProfile;
  adjustedCostBasisMinor: string | null;
  source: string;
  holdingPeriodEvidence: HoldingPeriodEvidence | null;
}>;

export type TaxLotHoldingPeriodOption = Readonly<{
  id: string;
  label: string;
  policyId: string;
  policyRevision: number;
  sourceEvidenceId: string;
}>;

export type TaxLotMetadataEditorProps = Readonly<{
  lot: InvestmentLotDto;
  accounts: readonly TaxLotAccountOption[];
  holdingPeriodOptions?: readonly TaxLotHoldingPeriodOption[];
  value: TaxLotMetadataEditorValue;
  onChange(value: TaxLotMetadataEditorValue): void;
  onSubmit(metadata: TaxLotMetadataDto): Promise<void>;
  onCancel?(): void;
  pending: boolean;
  readOnly: boolean;
  error?: string;
}>;

const taxProfiles: readonly Readonly<{ id: AssetTaxProfile; label: string }>[] = [
  { id: "unknown", label: "Unknown" },
  { id: "taxable-security", label: "Taxable security" },
  { id: "digital-asset", label: "Digital asset" },
  { id: "precious-metal", label: "Precious metal" },
  { id: "other", label: "Other" },
];

/** Controlled editor for declared tax-lot evidence. It does not calculate tax. */
export function TaxLotMetadataEditor({
  accounts,
  holdingPeriodOptions = [],
  error: externalError,
  lot,
  onChange,
  onCancel,
  onSubmit,
  pending,
  readOnly,
  value,
}: TaxLotMetadataEditorProps) {
  const [localError, setLocalError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const disabled = pending || submitting || readOnly;
  const currency = lot.costBasis.currency;
  const matchingAccounts = accounts.filter((account) => account.currency === currency);
  const error = externalError ?? localError;
  const change = (next: TaxLotMetadataEditorValue) => {
    setLocalError(undefined);
    onChange(next);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    if (!matchingAccounts.some((account) => account.id === value.accountId)) {
      setLocalError(`Choose an account that uses ${currency}.`);
      return;
    }
    if (value.adjustedCostBasisMinor === null) {
      setLocalError("Enter the adjusted cost basis.");
      return;
    }
    let metadata: TaxLotMetadataDto;
    try {
      metadata = parseSaveTaxLotMetadataRequest({
        householdId: "editor",
        requestId: "editor",
        expectedRevision: 0,
        metadata: {
          lotId: lot.id,
          accountId: value.accountId,
          assetTaxProfile: value.assetTaxProfile,
          adjustedCostBasis: {
            currency,
            minor: value.adjustedCostBasisMinor,
          },
          source: value.source,
          holdingPeriodEvidence: value.holdingPeriodEvidence,
        },
      }).metadata;
    } catch (reason) {
      setLocalError(messageFrom(reason, "Check the tax details."));
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(metadata);
    } catch (reason) {
      setLocalError(messageFrom(reason, "Tax details could not be saved."));
    } finally {
      setSubmitting(false);
    }
  };
  const evidence = value.holdingPeriodEvidence;
  const evidenceSelection = evidence
    ? `${evidence.policyId}:${evidence.policyRevision}:${evidence.sourceEvidenceId}`
    : "none";
  const evidenceOptions = [
    { id: "none", label: "No holding-period evidence" },
    ...holdingPeriodOptions.map((option) => ({
      id: option.id,
      label: option.label,
    })),
  ];
  const selectedEvidenceOption = evidence
    ? holdingPeriodOptions.find(
        (option) =>
          option.policyId === evidence.policyId &&
          option.policyRevision === evidence.policyRevision &&
          option.sourceEvidenceId === evidence.sourceEvidenceId,
      )
    : undefined;

  return (
    <form {...stylex.props(styles.form)} noValidate onSubmit={submit}>
      <FieldGroup
        bordered={false}
        legend="Tax details"
        message={error}
        state={
          error ? "invalid" : readOnly ? "readonly" : pending || submitting ? "loading" : "default"
        }
      >
        <div {...stylex.props(styles.fields)}>
          <div {...stylex.props(styles.accountField)}>
            <SelectField
              disabled={disabled || matchingAccounts.length === 0}
              label="Account"
              onChange={(accountId) => change({ ...value, accountId })}
              options={matchingAccounts.map((account) => ({
                id: account.id,
                label: account.name,
              }))}
              placeholder={
                matchingAccounts.length === 0 ? `No ${currency} accounts` : "Choose account"
              }
              required
              value={value.accountId}
            />
          </div>
          <div {...stylex.props(styles.profileField)}>
            <SelectField
              disabled={disabled}
              label="Asset tax profile"
              onChange={(assetTaxProfile) => {
                if (isAssetTaxProfile(assetTaxProfile)) {
                  change({ ...value, assetTaxProfile });
                }
              }}
              options={taxProfiles}
              required
              value={value.assetTaxProfile}
            />
          </div>
          <div {...stylex.props(styles.originalField, styles.originalBasis)}>
            <span {...stylex.props(styles.originalLabel)}>Original basis ({currency})</span>
            <p {...stylex.props(styles.originalValue)}>{formatMoneyValue(lot.costBasis)}</p>
          </div>
          <div {...stylex.props(styles.adjustedField)}>
            <MoneyField
              currency={currency}
              disabled={disabled}
              label="Adjusted basis"
              minor={value.adjustedCostBasisMinor}
              onChange={(adjustedCostBasisMinor) => change({ ...value, adjustedCostBasisMinor })}
            />
          </div>
          <div {...stylex.props(styles.sourceField)}>
            <Field label="Source" required>
              <input
                autoComplete="off"
                disabled={disabled}
                maxLength={256}
                onChange={(event) => change({ ...value, source: event.target.value })}
                value={value.source}
              />
            </Field>
          </div>
          <div {...stylex.props(styles.evidenceField)}>
            <details {...stylex.props(styles.evidenceDetails)}>
              <summary {...stylex.props(styles.evidenceSummary)}>
                <svg
                  {...stylex.props(styles.evidenceChevron)}
                  aria-hidden="true"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="m9 5 7 7-7 7"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.75"
                  />
                </svg>
                <span>Holding-period evidence (optional)</span>
              </summary>
              <div {...stylex.props(styles.evidenceContent)}>
                <SelectField
                  disabled={disabled || holdingPeriodOptions.length === 0}
                  hint={
                    holdingPeriodOptions.length === 0
                      ? "An approved tax policy is required."
                      : undefined
                  }
                  label="Evidence source"
                  onChange={(id) => {
                    if (id === "none") {
                      change({ ...value, holdingPeriodEvidence: null });
                      return;
                    }
                    const option = holdingPeriodOptions.find((candidate) => candidate.id === id);
                    if (!option) return;
                    change({
                      ...value,
                      holdingPeriodEvidence: {
                        eligibleLongTermOn: evidence?.eligibleLongTermOn ?? "",
                        policyId: option.policyId,
                        policyRevision: option.policyRevision,
                        sourceEvidenceId: option.sourceEvidenceId,
                      },
                    });
                  }}
                  options={evidenceOptions}
                  value={selectedEvidenceOption?.id ?? (evidence ? "none" : evidenceSelection)}
                />
                {evidence ? (
                  <CalendarDateField
                    disabled={disabled || !selectedEvidenceOption}
                    hint="Use the approved policy's documented eligibility date."
                    label="Eligible long-term on"
                    onChange={(eligibleLongTermOn) =>
                      change({
                        ...value,
                        holdingPeriodEvidence: {
                          ...evidence,
                          eligibleLongTermOn,
                        },
                      })
                    }
                    required
                    value={evidence.eligibleLongTermOn}
                  />
                ) : null}
              </div>
            </details>
          </div>
        </div>
      </FieldGroup>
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
            Save tax details
          </Button>
        }
        secondary={
          onCancel ? (
            <Button disabled={pending || submitting} onClick={onCancel} variant="secondary">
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

function isAssetTaxProfile(value: string): value is AssetTaxProfile {
  return taxProfiles.some((profile) => profile.id === value);
}
