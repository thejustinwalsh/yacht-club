"use client";

import { useState, type FormEvent, type FormHTMLAttributes } from "react";
import * as stylex from "@stylexjs/stylex";

import type {
  FixedQuantityDto,
  InvestmentLotDto,
  InvestmentQuoteDto,
  SellRuleDto,
  UnitPriceDto,
} from "../domain/src/investment-rules";
import {
  assertInvestmentLot,
  assertInvestmentQuote,
  assertSellRule,
} from "../domain/src/investment-rules";
import { Button } from "./button";
import { CalendarDateField } from "./date-picker";
import { Field } from "./field";
import { InstantField } from "./instant-field";
import { MoneyField } from "./money-field";
import { currencyDigits } from "./money-input";
import { SelectField } from "./select";
import { DecisionActions, FieldGroup } from "./setup";
import { mergeClassName } from "./shared";
import { styles } from "./investment-fields.stylex";

export type ManualLotEditorValue = Readonly<{
  assetId: string;
  acquiredOn: string;
  /** Strict ISO-style three-letter currency entered with the lot's cost basis. */
  currency: string;
  quantity: string;
  costBasisMinor: string | null;
}>;

export type ManualObservedQuoteEditorValue = Readonly<{
  assetId: string;
  unitPrice: string;
  observedAt: string;
  source: string;
  delayed: boolean;
}>;

export type InvestmentRuleEditorValue = Readonly<{
  kind: SellRuleDto["kind"] | "";
  threshold: string;
  multiple: string;
  reviewFractionPercent: string;
}>;

export type InvestmentEditorErrors = Readonly<{
  assetId?: string;
  acquiredOn?: string;
  currency?: string;
  quantity?: string;
  costBasis?: string;
  unitPrice?: string;
  observedAt?: string;
  source?: string;
  kind?: string;
  threshold?: string;
  multiple?: string;
  reviewFractionPercent?: string;
  form?: string;
}>;

type EditorFormProps = Omit<
  FormHTMLAttributes<HTMLFormElement>,
  "children" | "onChange" | "onSubmit"
> & {
  errors?: InvestmentEditorErrors;
  pending?: boolean;
  readOnly?: boolean;
  submitLabel?: string;
};

export type ManualLotEditorProps = EditorFormProps & {
  lotId: string;
  value: ManualLotEditorValue;
  onChange(value: ManualLotEditorValue): void;
  onSubmit(value: InvestmentLotDto): Promise<void>;
};

export type ManualObservedQuoteEditorProps = EditorFormProps & {
  /** Currency of the selected lot; quote entry cannot choose a different one. */
  currency: string;
  value: ManualObservedQuoteEditorValue;
  onChange(value: ManualObservedQuoteEditorValue): void;
  onSubmit(value: InvestmentQuoteDto): Promise<void>;
};

export type InvestmentRuleEditorProps = EditorFormProps & {
  /** Currency of the selected lot; price thresholds cannot choose a different one. */
  currency: string;
  ruleId: string;
  lotId: string;
  value: InvestmentRuleEditorValue;
  onChange(value: InvestmentRuleEditorValue): void;
  onSubmit(value: SellRuleDto): Promise<void>;
};

/** Controlled editor for a parent-assigned immutable acquisition-lot ID. */
export function ManualLotEditor({
  className,
  errors: externalErrors,
  lotId,
  onChange,
  onSubmit,
  pending = false,
  readOnly = false,
  submitLabel = "Save lot",
  value,
  ...props
}: ManualLotEditorProps) {
  const [localErrors, setLocalErrors] = useState<InvestmentEditorErrors>({});
  const errors = { ...localErrors, ...externalErrors };
  const disabled = pending || readOnly;
  const validCurrency = isCurrencyCode(value.currency);
  const change = (next: ManualLotEditorValue) => {
    setLocalErrors({});
    onChange(next);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    const parsed = parseLot(lotId, value);
    if ("errors" in parsed) {
      setLocalErrors(parsed.errors);
      return;
    }
    setLocalErrors({});
    try {
      await onSubmit(parsed.value);
    } catch (reason) {
      setLocalErrors({ form: messageFrom(reason, "Lot could not be saved.") });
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
        legend="Manual lot"
        description="Record the lot facts you know. Cost basis is the total for this lot."
        state={formState(readOnly, pending, errors)}
      >
        <div {...stylex.props(styles.fields)}>
          <Field label="Asset identifier" error={errors.assetId} required>
            <input
              autoComplete="off"
              disabled={disabled}
              onChange={(event) => change({ ...value, assetId: event.target.value })}
              spellCheck={false}
              value={value.assetId}
            />
          </Field>
          <CalendarDateField
            disabled={disabled}
            error={errors.acquiredOn}
            label="Acquired on"
            onChange={(acquiredOn) => change({ ...value, acquiredOn })}
            required
            value={value.acquiredOn}
          />
          <Field
            label="Cost basis currency"
            error={errors.currency}
            hint="Use a three-letter uppercase currency code, such as USD."
            required
          >
            <input
              autoCapitalize="characters"
              autoComplete="off"
              disabled={disabled}
              maxLength={3}
              onChange={(event) => change({ ...value, currency: event.target.value.toUpperCase() })}
              spellCheck={false}
              value={value.currency}
            />
          </Field>
          <Field
            label="Quantity"
            error={errors.quantity}
            hint="Enter the exact number of units; fractions are allowed."
            required
          >
            <input
              autoComplete="off"
              disabled={disabled}
              inputMode="decimal"
              onChange={(event) => change({ ...value, quantity: event.target.value })}
              spellCheck={false}
              value={value.quantity}
            />
          </Field>
          <div>
            {validCurrency ? (
              <MoneyField
                currency={value.currency}
                disabled={disabled}
                label="Total cost basis"
                minor={value.costBasisMinor}
                onChange={(costBasisMinor) => change({ ...value, costBasisMinor })}
              />
            ) : (
              <Field
                label="Total cost basis"
                hint="Enter a valid cost basis currency first."
                required
              >
                <input disabled value="" />
              </Field>
            )}
            {errors.costBasis ? (
              <p {...stylex.props(styles.fieldError)} role="alert">
                {errors.costBasis}
              </p>
            ) : null}
          </div>
        </div>
      </FieldGroup>
      <EditorDecision
        errors={errors}
        pending={pending}
        readOnly={readOnly}
        submitLabel={submitLabel}
      />
    </form>
  );
}

/** Controlled entry of one observed quote; a delayed source stays visibly delayed. */
export function ManualObservedQuoteEditor({
  className,
  currency,
  errors: externalErrors,
  onChange,
  onSubmit,
  pending = false,
  readOnly = false,
  submitLabel = "Save observed quote",
  value,
  ...props
}: ManualObservedQuoteEditorProps) {
  const [localErrors, setLocalErrors] = useState<InvestmentEditorErrors>({});
  const errors = { ...localErrors, ...externalErrors };
  const disabled = pending || readOnly;
  const change = (next: ManualObservedQuoteEditorValue) => {
    setLocalErrors({});
    onChange(next);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    const parsed = parseQuote(currency, value);
    if ("errors" in parsed) {
      setLocalErrors(parsed.errors);
      return;
    }
    setLocalErrors({});
    try {
      await onSubmit(parsed.value);
    } catch (reason) {
      setLocalErrors({
        form: messageFrom(reason, "Observed quote could not be saved."),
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
        legend="Observed quote"
        description="Record the source and UTC time of this observation. It is not a live trade quote."
        state={formState(readOnly, pending, errors)}
      >
        <div {...stylex.props(styles.fields)}>
          <Field label="Asset identifier" error={errors.assetId} required>
            <input
              autoComplete="off"
              disabled={disabled}
              onChange={(event) => change({ ...value, assetId: event.target.value })}
              spellCheck={false}
              value={value.assetId}
            />
          </Field>
          <Field
            label="Unit price"
            error={errors.unitPrice}
            hint={`Exact price per unit in ${currency || "the selected currency"}.`}
            required
          >
            <input
              autoComplete="off"
              disabled={disabled || !currency}
              inputMode="decimal"
              onChange={(event) => change({ ...value, unitPrice: event.target.value })}
              spellCheck={false}
              value={value.unitPrice}
            />
          </Field>
          <div {...stylex.props(styles.wide)}>
            <InstantField
              disabled={disabled}
              error={errors.observedAt}
              onChange={(observedAt) => change({ ...value, observedAt })}
              value={value.observedAt}
            />
          </div>
          <Field label="Source" error={errors.source} required>
            <input
              autoComplete="off"
              disabled={disabled}
              onChange={(event) => change({ ...value, source: event.target.value })}
              value={value.source}
            />
          </Field>
          <label {...stylex.props(styles.delayed, disabled ? styles.delayedDisabled : null)}>
            <input
              {...stylex.props(styles.checkbox)}
              checked={value.delayed}
              disabled={disabled}
              onChange={(event) => change({ ...value, delayed: event.target.checked })}
              type="checkbox"
            />
            Delayed observation
          </label>
        </div>
      </FieldGroup>
      <EditorDecision
        errors={errors}
        pending={pending}
        readOnly={readOnly}
        submitLabel={submitLabel}
      />
    </form>
  );
}

/** Controlled editor for one parent-assigned per-lot review rule. */
export function InvestmentRuleEditor({
  className,
  currency,
  errors: externalErrors,
  lotId,
  onChange,
  onSubmit,
  pending = false,
  readOnly = false,
  ruleId,
  submitLabel = "Save rule",
  value,
  ...props
}: InvestmentRuleEditorProps) {
  const [localErrors, setLocalErrors] = useState<InvestmentEditorErrors>({});
  const errors = { ...localErrors, ...externalErrors };
  const disabled = pending || readOnly;
  const priceRule = value.kind === "price-above" || value.kind === "price-below";
  const change = (next: InvestmentRuleEditorValue) => {
    setLocalErrors({});
    onChange(next);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    const parsed = parseRule(ruleId, lotId, currency, value);
    if ("errors" in parsed) {
      setLocalErrors(parsed.errors);
      return;
    }
    setLocalErrors({});
    try {
      await onSubmit(parsed.value);
    } catch (reason) {
      setLocalErrors({ form: messageFrom(reason, "Rule could not be saved.") });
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
        legend="Lot review rule"
        description="A saved rule can open a review."
        state={formState(readOnly, pending, errors)}
      >
        <div {...stylex.props(styles.fields)}>
          <SelectField
            disabled={disabled}
            error={errors.kind}
            label="Condition"
            onChange={(kind) =>
              change({
                ...value,
                kind: kind as InvestmentRuleEditorValue["kind"],
              })
            }
            options={[
              { id: "price-above", label: "Price at or above" },
              { id: "price-below", label: "Price at or below" },
              { id: "cost-basis-multiple", label: "Cost basis multiple" },
            ]}
            placeholder="Choose condition"
            required
            value={value.kind}
          />
          {priceRule ? (
            <Field
              label="Price threshold"
              error={errors.threshold}
              hint={`Exact price per unit in ${currency || "the selected currency"}.`}
              required
            >
              <input
                autoComplete="off"
                disabled={disabled || !currency}
                inputMode="decimal"
                onChange={(event) => change({ ...value, threshold: event.target.value })}
                spellCheck={false}
                value={value.threshold}
              />
            </Field>
          ) : value.kind === "cost-basis-multiple" ? (
            <Field
              label="Cost basis multiple"
              error={errors.multiple}
              hint="For example, 2 means twice the total cost basis."
              required
            >
              <input
                autoComplete="off"
                disabled={disabled}
                inputMode="decimal"
                onChange={(event) => change({ ...value, multiple: event.target.value })}
                spellCheck={false}
                value={value.multiple}
              />
            </Field>
          ) : null}
          <Field
            label="Review fraction (%)"
            error={errors.reviewFractionPercent}
            hint="Choose the portion to include in a review proposal."
            required
          >
            <input
              autoComplete="off"
              disabled={disabled}
              inputMode="decimal"
              onChange={(event) => change({ ...value, reviewFractionPercent: event.target.value })}
              spellCheck={false}
              value={value.reviewFractionPercent}
            />
          </Field>
        </div>
      </FieldGroup>
      <EditorDecision
        errors={errors}
        pending={pending}
        readOnly={readOnly}
        submitLabel={submitLabel}
      />
    </form>
  );
}

function EditorDecision({
  errors,
  pending,
  readOnly,
  submitLabel,
}: Readonly<{
  errors: InvestmentEditorErrors;
  pending: boolean;
  readOnly: boolean;
  submitLabel: string;
}>) {
  return (
    <DecisionActions
      message={
        errors.form ??
        (readOnly ? "Read-only access prevents changes." : pending ? "Saving…" : undefined)
      }
      primary={
        <Button disabled={pending || readOnly} type="submit">
          {submitLabel}
        </Button>
      }
      state={decisionState(readOnly, pending, errors)}
    />
  );
}

function parseLot(
  lotId: string,
  value: ManualLotEditorValue,
): { value: InvestmentLotDto } | { errors: InvestmentEditorErrors } {
  const errors: Record<string, string> = {};
  if (!value.assetId.trim()) errors.assetId = "Enter the asset identifier.";
  if (!value.acquiredOn) errors.acquiredOn = "Choose the acquisition date.";
  const quantity = parseQuantity(value.quantity, errors);
  if (value.costBasisMinor === null) errors.costBasis = "Enter the total cost basis.";
  if (!isCurrencyCode(value.currency)) {
    errors.currency = "Enter a three-letter uppercase currency code.";
  }
  if (value.costBasisMinor !== null && !isBoundedNonnegativeAtoms(value.costBasisMinor)) {
    errors.costBasis = "Cost basis must use no more than 30 exact digits.";
  }
  if (Object.keys(errors).length > 0) return { errors };

  const lot: InvestmentLotDto = {
    id: lotId,
    assetId: value.assetId.trim(),
    acquiredOn: value.acquiredOn,
    quantity: quantity!,
    costBasis: { currency: value.currency, minor: value.costBasisMinor! },
  };
  try {
    assertInvestmentLot(lot);
    return { value: lot };
  } catch (reason) {
    return { errors: { form: messageFrom(reason, "Check the lot details.") } };
  }
}

function parseQuote(
  currency: string,
  value: ManualObservedQuoteEditorValue,
): { value: InvestmentQuoteDto } | { errors: InvestmentEditorErrors } {
  const errors: Record<string, string> = {};
  if (!value.assetId.trim()) errors.assetId = "Enter the asset identifier.";
  const unitPrice = parseUnitPrice(value.unitPrice, currency, errors);
  if (!value.observedAt) errors.observedAt = "Enter the observation time in UTC.";
  if (!value.source.trim()) errors.source = "Enter the source for this observation.";
  if (Object.keys(errors).length > 0) return { errors };

  const quote: InvestmentQuoteDto = {
    assetId: value.assetId.trim(),
    unitPrice: unitPrice!,
    observedAt: value.observedAt,
    source: value.source.trim(),
    delayed: value.delayed,
  };
  try {
    assertInvestmentQuote(quote);
    return { value: quote };
  } catch (reason) {
    return {
      errors: { form: messageFrom(reason, "Check the quote details.") },
    };
  }
}

function parseRule(
  ruleId: string,
  lotId: string,
  currency: string,
  value: InvestmentRuleEditorValue,
): { value: SellRuleDto } | { errors: InvestmentEditorErrors } {
  const errors: Record<string, string> = {};
  if (!value.kind) errors.kind = "Choose a condition.";
  const sellFractionBps = parsePercent(value.reviewFractionPercent, errors);
  let rule: SellRuleDto | null = null;
  if (value.kind === "price-above" || value.kind === "price-below") {
    const threshold = parseUnitPrice(value.threshold, currency, errors, "threshold");
    if (threshold)
      rule = {
        id: ruleId,
        lotId,
        kind: value.kind,
        threshold,
        sellFractionBps: sellFractionBps ?? 0,
      };
  } else if (value.kind === "cost-basis-multiple") {
    const multipleBps = parseMultiple(value.multiple, errors);
    if (multipleBps !== null)
      rule = {
        id: ruleId,
        lotId,
        kind: value.kind,
        multipleBps,
        sellFractionBps: sellFractionBps ?? 0,
      };
  }
  if (Object.keys(errors).length > 0 || rule === null) return { errors };
  try {
    assertSellRule(rule);
    return { value: rule };
  } catch (reason) {
    return { errors: { form: messageFrom(reason, "Check the rule details.") } };
  }
}

export function parseQuantity(text: string, errors: Record<string, string>): FixedQuantityDto | null {
  const parsed = parseNonnegativeDecimal(text, 18);
  if (parsed === null) {
    errors.quantity =
      "Enter a non-negative quantity with up to 18 decimal places and 30 exact digits.";
    return null;
  }
  return parsed;
}

function parseUnitPrice(
  text: string,
  currency: string,
  errors: Record<string, string>,
  field: "unitPrice" | "threshold" = "unitPrice",
): UnitPriceDto | null {
  if (!currency) {
    errors[field] = "Choose the asset currency first.";
    return null;
  }
  const decimal = splitDecimal(text, 18);
  if (decimal === null) {
    errors[field] = "Enter a non-negative exact unit price with up to 18 decimal places.";
    return null;
  }
  try {
    const digits = currencyDigits(currency);
    const scale = Math.max(0, decimal.fraction.length - digits);
    const atoms =
      BigInt(decimal.whole) * 10n ** BigInt(digits + scale) +
      BigInt(decimal.fraction || "0") * 10n ** BigInt(digits + scale - decimal.fraction.length);
    if (!isBoundedNonnegativeAtoms(atoms.toString())) {
      errors[field] = "Unit price must use no more than 30 exact digits.";
      return null;
    }
    return { currency, minorAtoms: atoms.toString(), scale };
  } catch (reason) {
    errors[field] = messageFrom(reason, "Enter a valid currency and unit price.");
    return null;
  }
}

function parseMultiple(text: string, errors: Record<string, string>): number | null {
  const scaled = parseScaledDecimal(text, 4, "multiple");
  if (scaled === null) {
    errors.multiple = "Enter a cost basis multiple with up to 4 decimal places.";
    return null;
  }
  if (scaled < 1n || scaled > 1_000_000n) {
    errors.multiple = "Cost basis multiple must be greater than zero and no more than 100×.";
    return null;
  }
  return Number(scaled);
}

function parsePercent(text: string, errors: Record<string, string>): number | null {
  const scaled = parseScaledDecimal(text, 2, "percent");
  if (scaled === null) {
    errors.reviewFractionPercent = "Enter a percentage with up to 2 decimal places.";
    return null;
  }
  if (scaled < 1n || scaled > 10_000n) {
    errors.reviewFractionPercent = "Review fraction must be greater than 0% and no more than 100%.";
    return null;
  }
  return Number(scaled);
}

function parseNonnegativeDecimal(text: string, maximumScale: number): FixedQuantityDto | null {
  const decimal = splitDecimal(text, maximumScale);
  if (decimal === null) return null;
  const fraction = decimal.fraction.replace(/0+$/, "");
  const scale = fraction.length;
  const atoms = (BigInt(decimal.whole) * 10n ** BigInt(scale) + BigInt(fraction || "0")).toString();
  if (!isBoundedNonnegativeAtoms(atoms)) return null;
  return {
    atoms,
    scale,
  };
}

function isBoundedNonnegativeAtoms(value: string): boolean {
  return /^(?:0|[1-9]\d*)$/.test(value) && value.length <= 30;
}

function isCurrencyCode(value: string): boolean {
  return /^[A-Z]{3}$/.test(value);
}

function parseScaledDecimal(text: string, scale: number, _label: string): bigint | null {
  const decimal = splitDecimal(text, scale);
  if (decimal === null) return null;
  return (
    BigInt(decimal.whole) * 10n ** BigInt(scale) +
    BigInt(decimal.fraction.padEnd(scale, "0") || "0")
  );
}

function splitDecimal(
  text: string,
  maximumScale: number,
): { whole: string; fraction: string } | null {
  const match = /^(?:0|[1-9]\d*)(?:\.(\d+))?$/.exec(text);
  if (!match || (match[1]?.length ?? 0) > maximumScale) return null;
  return { whole: text.split(".")[0]!, fraction: match[1] ?? "" };
}

function formState(
  readOnly: boolean,
  pending: boolean,
  errors: InvestmentEditorErrors,
): "default" | "invalid" | "loading" | "readonly" {
  return readOnly ? "readonly" : pending ? "loading" : hasErrors(errors) ? "invalid" : "default";
}

function decisionState(
  readOnly: boolean,
  pending: boolean,
  errors: InvestmentEditorErrors,
): "ready" | "invalid" | "loading" | "readonly" {
  const state = formState(readOnly, pending, errors);
  return state === "default" ? "ready" : state;
}

function hasErrors(errors: InvestmentEditorErrors): boolean {
  return Object.values(errors).some(Boolean);
}

function messageFrom(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}
