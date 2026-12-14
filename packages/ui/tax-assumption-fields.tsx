"use client";

import { useId, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";

import {
  parseSaveTaxAssumptionsRequest,
  type AssetTaxProfile,
  type TaxAssumptionSetDto,
  type TaxComponentAssumptionDto,
  type TaxComponentTreatment,
  type TaxRuleEvidenceDto,
} from "../domain/src/tax-assumptions";
import { Button } from "./button";
import { CalendarDateField } from "./date-picker";
import { Field } from "./field";
import { DecisionActions, FieldGroup } from "./setup";
import { SelectField } from "./select";
import { styles } from "./tax-assumption-fields.stylex";

export type TaxAssumptionAccountOption = Readonly<{ id: string; name: string }>;

export type TaxAssumptionFieldsProps = Readonly<{
  value: TaxAssumptionSetDto;
  accounts: readonly TaxAssumptionAccountOption[];
  onChange(value: TaxAssumptionSetDto): void;
  onSubmit(value: TaxAssumptionSetDto): Promise<void>;
  onCancel?(): void;
  pending: boolean;
  readOnly: boolean;
  canApprove: boolean;
  error?: string;
}>;

const profiles: readonly { id: AssetTaxProfile; label: string }[] = [
  { id: "taxable-security", label: "Taxable security" },
  { id: "digital-asset", label: "Digital asset" },
  { id: "precious-metal", label: "Precious metal" },
  { id: "other", label: "Other" },
];
const treatments: readonly { id: TaxComponentTreatment; label: string }[] = [
  { id: "supported", label: "Supported rate" },
  { id: "unknown", label: "Unknown / not configured" },
  { id: "not-applicable", label: "Not applicable" },
];

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function displayRate(value: number | null): string {
  return value === null ? "" : (value / 100).toFixed(2).replace(/\.00$/, "");
}

function parseRate(input: string): number | null | undefined {
  if (input.trim() === "") return null;
  if (!/^\d{1,3}(?:\.\d{0,2})?$/.test(input)) return undefined;
  const [whole, fraction = ""] = input.split(".");
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return bps <= 10000 ? bps : undefined;
}

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

export function TaxAssumptionEditor({
  accounts,
  canApprove,
  error: externalError,
  onChange,
  onCancel,
  onSubmit,
  pending,
  readOnly,
  value,
}: TaxAssumptionFieldsProps) {
  const evidenceHeading = useId();
  const componentsHeading = useId();
  const [localError, setLocalError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [rateErrors, setRateErrors] = useState<Record<string, string>>({});
  const [showAccounts, setShowAccounts] = useState(value.accountIds.length === 0);
  const [showEvidence, setShowEvidence] = useState(false);
  const disabled = readOnly || pending || submitting;
  const error = externalError ?? localError;
  const change = (next: TaxAssumptionSetDto) => {
    setLocalError(undefined);
    onChange(next);
  };
  const update = <K extends keyof TaxAssumptionSetDto>(key: K, next: TaxAssumptionSetDto[K]) =>
    change({ ...value, [key]: next });
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    if (Object.keys(rateErrors).length > 0) {
      setLocalError("Enter rates from 0 to 100 with at most two decimals.");
      return;
    }
    let assumptions: TaxAssumptionSetDto;
    try {
      assumptions = parseSaveTaxAssumptionsRequest({
        householdId: "editor",
        requestId: "editor",
        expectedRevision: 0,
        assumptions: value,
      }).assumptions;
    } catch (reason) {
      setLocalError(messageFrom(reason, "Check the tax assumptions."));
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(assumptions);
    } catch (reason) {
      setLocalError(messageFrom(reason, "Tax assumptions could not be saved."));
    } finally {
      setSubmitting(false);
    }
  };
  const toggleAccount = (id: string, checked: boolean) =>
    update(
      "accountIds",
      checked ? [...value.accountIds, id] : value.accountIds.filter((entry) => entry !== id),
    );
  const addEvidence = () => {
    const evidence: TaxRuleEvidenceDto = {
      id: newId("evidence"),
      title: "",
      url: "https://",
      retrievedOn: "",
      effectiveFrom: value.effectiveFrom,
      effectiveThrough: value.effectiveThrough,
    };
    update("sourceEvidence", [...value.sourceEvidence, evidence]);
  };
  const addComponent = () => {
    const component: TaxComponentAssumptionDto = {
      id: newId("component"),
      jurisdiction: "",
      treatment: "unknown",
      sourceEvidenceId: null,
      shortTermRateBps: null,
      longTermRateBps: null,
    };
    update("components", [...value.components, component]);
  };
  const updateComponent = (next: TaxComponentAssumptionDto) => {
    if (next.treatment !== "supported") {
      setRateDrafts((drafts) => {
        const nextDrafts = { ...drafts };
        delete nextDrafts[`${next.id}:shortTermRateBps`];
        delete nextDrafts[`${next.id}:longTermRateBps`];
        return nextDrafts;
      });
      setRateErrors((errors) => {
        const nextErrors = { ...errors };
        delete nextErrors[`${next.id}:shortTermRateBps`];
        delete nextErrors[`${next.id}:longTermRateBps`];
        return nextErrors;
      });
      next = { ...next, shortTermRateBps: null, longTermRateBps: null };
    }
    update(
      "components",
      value.components.map((entry) => (entry.id === next.id ? next : entry)),
    );
  };
  const removeComponent = (id: string) => {
    setRateDrafts((drafts) => {
      const next = { ...drafts };
      delete next[`${id}:shortTermRateBps`];
      delete next[`${id}:longTermRateBps`];
      return next;
    });
    setRateErrors((errors) => {
      const next = { ...errors };
      delete next[`${id}:shortTermRateBps`];
      delete next[`${id}:longTermRateBps`];
      return next;
    });
    update(
      "components",
      value.components.filter((entry) => entry.id !== id),
    );
  };
  const setRate = (
    component: TaxComponentAssumptionDto,
    key: "shortTermRateBps" | "longTermRateBps",
    input: string,
  ) => {
    const draftKey = `${component.id}:${key}`;
    setRateDrafts((drafts) => ({ ...drafts, [draftKey]: input }));
    const parsed = parseRate(input);
    setRateErrors((errors) => {
      const next = { ...errors };
      if (parsed === undefined) next[draftKey] = "Use 0–100, up to two decimals.";
      else delete next[draftKey];
      return next;
    });
    if (parsed !== undefined)
      update(
        "components",
        value.components.map((entry) =>
          entry.id === component.id ? { ...entry, [key]: parsed } : entry,
        ),
      );
  };

  const selectedAccounts = value.accountIds.map(
    (id) => accounts.find((account) => account.id === id)?.name ?? "Unavailable account",
  );

  return (
    <form {...stylex.props(styles.form)} noValidate onSubmit={submit}>
      <FieldGroup
        legend="Policy scope"
        message={error}
        state={
          error ? "invalid" : readOnly ? "readonly" : pending || submitting ? "loading" : "default"
        }
        bordered={false}
      >
        <div {...stylex.props(styles.fields)}>
          <CalendarDateField
            disabled={disabled}
            label="Effective from"
            onChange={(next) => update("effectiveFrom", next)}
            required
            value={value.effectiveFrom}
          />
          <CalendarDateField
            disabled={disabled}
            label="Effective through"
            onChange={(next) => update("effectiveThrough", next || null)}
            value={value.effectiveThrough ?? ""}
          />
          <SelectField
            disabled={disabled}
            label="Asset tax profile"
            onChange={(next) => {
              const profile = profiles.find((option) => option.id === next);
              if (profile) update("assetTaxProfile", profile.id);
            }}
            options={profiles}
            required
            value={value.assetTaxProfile}
          />
          <SelectField
            disabled={disabled || !canApprove}
            label="Status"
            hint="Approval records household review, not verification of tax law."
            onChange={(next) => {
              if (next === "draft" || next === "approved") update("status", next);
            }}
            options={[
              { id: "draft", label: "Draft" },
              { id: "approved", label: "Approved" },
            ]}
            required
            value={value.status}
          />
        </div>
      </FieldGroup>

      <details
        open={showAccounts}
        onToggle={(event) => setShowAccounts(event.currentTarget.open)}
        {...stylex.props(styles.disclosure)}
      >
        <summary {...stylex.props(styles.disclosureSummary)}>
          <span
            aria-hidden="true"
            {...stylex.props(styles.disclosureIcon, showAccounts && styles.disclosureIconOpen)}
          >
            ›
          </span>
          <span>Accounts · {selectedAccounts.length} selected</span>
          <span {...stylex.props(styles.selectedNames)}>
            {selectedAccounts.length ? selectedAccounts.join(", ") : "Choose one or more accounts"}
          </span>
        </summary>
        <FieldGroup
          legend="Accounts"
          description="Apply these assumptions to one or more accounts."
          state={readOnly ? "readonly" : "default"}
          bordered={false}
        >
          <div {...stylex.props(styles.accountList)}>
            {accounts.map((account) => (
              <label {...stylex.props(styles.check)} key={account.id}>
                <input
                  checked={value.accountIds.includes(account.id)}
                  disabled={disabled}
                  onChange={(event) => toggleAccount(account.id, event.target.checked)}
                  type="checkbox"
                  {...stylex.props(styles.checkInput)}
                />
                {account.name}
              </label>
            ))}
          </div>
        </FieldGroup>
      </details>

      <section {...stylex.props(styles.section)} aria-labelledby={componentsHeading}>
        <h2 id={componentsHeading} {...stylex.props(styles.sectionTitle)}>
          Tax components
        </h2>
        {value.components.map((component) => (
          <ComponentEditor
            component={component}
            disabled={disabled}
            evidence={value.sourceEvidence}
            key={component.id}
            onChange={updateComponent}
            onRate={setRate}
            onRemove={() => removeComponent(component.id)}
            rateDrafts={rateDrafts}
            rateErrors={rateErrors}
          />
        ))}
        <Button
          disabled={disabled}
          onClick={addComponent}
          size="compact"
          variant="secondary"
          {...stylex.props(styles.add)}
        >
          Add tax component
        </Button>
      </section>

      <section {...stylex.props(styles.section)} aria-labelledby={evidenceHeading}>
        <details
          open={showEvidence}
          onToggle={(event) => setShowEvidence(event.currentTarget.open)}
          {...stylex.props(styles.disclosure)}
        >
          <summary id={evidenceHeading} {...stylex.props(styles.disclosureSummary)}>
            <span
              aria-hidden="true"
              {...stylex.props(styles.disclosureIcon, showEvidence && styles.disclosureIconOpen)}
            >
              ›
            </span>
            <span>Evidence sources · {value.sourceEvidence.length}</span>
            <span {...stylex.props(styles.selectedNames)}>
              Supporting sources for recorded rates
            </span>
          </summary>
          {value.sourceEvidence.map((evidence) => (
            <EvidenceEditor
              disabled={disabled}
              evidence={evidence}
              key={evidence.id}
              onChange={(next) =>
                update(
                  "sourceEvidence",
                  value.sourceEvidence.map((entry) => (entry.id === evidence.id ? next : entry)),
                )
              }
              onRemove={() =>
                update(
                  "sourceEvidence",
                  value.sourceEvidence.filter((entry) => entry.id !== evidence.id),
                )
              }
            />
          ))}
          <Button
            disabled={disabled}
            onClick={addEvidence}
            size="compact"
            variant="secondary"
            {...stylex.props(styles.add)}
          >
            Add evidence source
          </Button>
        </details>
      </section>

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
            Save tax assumptions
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
          error ? "invalid" : readOnly ? "readonly" : pending || submitting ? "loading" : "ready"
        }
      />
    </form>
  );
}

function EvidenceEditor({
  disabled,
  evidence,
  onChange,
  onRemove,
}: {
  disabled: boolean;
  evidence: TaxRuleEvidenceDto;
  onChange(value: TaxRuleEvidenceDto): void;
  onRemove(): void;
}) {
  const field = <K extends keyof TaxRuleEvidenceDto>(key: K, next: TaxRuleEvidenceDto[K]) =>
    onChange({ ...evidence, [key]: next });
  return (
    <div {...stylex.props(styles.repeatable)}>
      <div {...stylex.props(styles.repeatHeader)}>
        <p {...stylex.props(styles.repeatLabel)}>Source</p>
        <Button
          disabled={disabled}
          onClick={onRemove}
          size="compact"
          variant="quiet"
          {...stylex.props(styles.remove)}
        >
          Remove
        </Button>
      </div>
      <div {...stylex.props(styles.fields)}>
        <Field label="Title" required>
          <input
            disabled={disabled}
            maxLength={256}
            onChange={(event) => field("title", event.target.value)}
            value={evidence.title}
          />
        </Field>
        <Field label="URL" hint="Link to the source used for these rates.">
          <input
            disabled={disabled}
            inputMode="url"
            maxLength={2048}
            onChange={(event) => field("url", event.target.value)}
            value={evidence.url}
          />
        </Field>
        <CalendarDateField
          disabled={disabled}
          label="Retrieved on"
          onChange={(next) => field("retrievedOn", next)}
          required
          value={evidence.retrievedOn}
        />
        <CalendarDateField
          disabled={disabled}
          label="Effective from"
          onChange={(next) => field("effectiveFrom", next)}
          required
          value={evidence.effectiveFrom}
        />
        <CalendarDateField
          disabled={disabled}
          label="Effective through"
          onChange={(next) => field("effectiveThrough", next || null)}
          value={evidence.effectiveThrough ?? ""}
        />
      </div>
    </div>
  );
}

function ComponentEditor({
  component,
  disabled,
  evidence,
  onChange,
  onRate,
  onRemove,
  rateDrafts,
  rateErrors,
}: {
  component: TaxComponentAssumptionDto;
  disabled: boolean;
  evidence: readonly TaxRuleEvidenceDto[];
  onChange(value: TaxComponentAssumptionDto): void;
  onRate(
    component: TaxComponentAssumptionDto,
    key: "shortTermRateBps" | "longTermRateBps",
    input: string,
  ): void;
  onRemove(): void;
  rateDrafts: Record<string, string>;
  rateErrors: Record<string, string>;
}) {
  const set = <K extends keyof TaxComponentAssumptionDto>(
    key: K,
    next: TaxComponentAssumptionDto[K],
  ) => onChange({ ...component, [key]: next });
  const rate = (key: "shortTermRateBps" | "longTermRateBps", label: string) => {
    const id = `${component.id}:${key}`;
    return (
      <Field error={rateErrors[id]} label={label} hint="Percent, 0–100; max two decimals.">
        <input
          disabled={disabled || component.treatment !== "supported"}
          inputMode="decimal"
          onChange={(event) => onRate(component, key, event.target.value)}
          value={rateDrafts[id] ?? displayRate(component[key])}
        />
      </Field>
    );
  };
  return (
    <div {...stylex.props(styles.repeatable)}>
      <div {...stylex.props(styles.repeatHeader)}>
        <p {...stylex.props(styles.repeatLabel)}>Component</p>
        <Button
          disabled={disabled}
          onClick={onRemove}
          size="compact"
          variant="quiet"
          {...stylex.props(styles.remove)}
        >
          Remove
        </Button>
      </div>
      <div {...stylex.props(styles.fields)}>
        <Field label="Jurisdiction" required>
          <input
            disabled={disabled}
            maxLength={128}
            onChange={(event) => set("jurisdiction", event.target.value)}
            value={component.jurisdiction}
          />
        </Field>
        <SelectField
          disabled={disabled}
          label="Treatment"
          onChange={(next) => {
            const treatment = treatments.find((option) => option.id === next);
            if (treatment) set("treatment", treatment.id);
          }}
          options={treatments}
          required
          value={component.treatment}
        />
        {rate("shortTermRateBps", "Short-term rate")} {rate("longTermRateBps", "Long-term rate")}
        <div {...stylex.props(styles.spanTwo)}>
          <SelectField
            disabled={disabled || evidence.length === 0}
            label="Evidence source"
            onChange={(next) => set("sourceEvidenceId", next || null)}
            options={evidence.map((entry) => ({
              id: entry.id,
              label: entry.title || entry.id,
            }))}
            placeholder={evidence.length ? "Choose evidence" : "Add evidence first"}
            value={component.sourceEvidenceId ?? ""}
          />
        </div>
      </div>
    </div>
  );
}
