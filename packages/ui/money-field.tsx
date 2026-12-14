"use client";
import { useEffect, useRef, useState } from "react";
import { Field } from "./field";
import type { FieldLayoutMode } from "./field-layout";
import {
  decimalToMinor,
  moneyTextFromValue,
  shouldReplaceMoneyText,
  type MoneyInputValue,
} from "./money-input";
export function MoneyField({
  label,
  currency,
  minor,
  onChange,
  onValidityChange,
  disabled = false,
  required = true,
  showCurrencyHint = true,
  layout = "stacked",
}: {
  label: string;
  currency: string;
  minor: string | null;
  onChange(minor: string | null): void;
  onValidityChange?(valid: boolean): void;
  disabled?: boolean;
  required?: boolean;
  showCurrencyHint?: boolean;
  layout?: FieldLayoutMode;
}) {
  const externalValue: MoneyInputValue = { currency, minor };
  const [text, setText] = useState(() => moneyTextFromValue(externalValue));
  const [error, setError] = useState<string | undefined>();
  const inputRef = useRef<HTMLInputElement>(null);
  const lastEmitted = useRef<MoneyInputValue>(externalValue);

  useEffect(() => {
    if (!shouldReplaceMoneyText(externalValue, lastEmitted.current)) {
      return;
    }
    setText(moneyTextFromValue(externalValue));
    setError(undefined);
    inputRef.current?.setCustomValidity("");
    lastEmitted.current = externalValue;
  }, [currency, minor]);

  return (
    <Field
      label={label}
      layout={layout}
      hint={
        !currency
          ? "Choose a base currency first."
          : showCurrencyHint
            ? `Amount in ${currency}`
            : undefined
      }
      error={error}
      required={required}
    >
      <input
        ref={inputRef}
        inputMode="decimal"
        value={text}
        disabled={disabled || !currency}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          try {
            const parsed = next === "" ? null : decimalToMinor(next, currency);
            event.target.setCustomValidity("");
            setError(undefined);
            onValidityChange?.(true);
            lastEmitted.current = { currency, minor: parsed };
            onChange(parsed);
          } catch (reason) {
            const message = reason instanceof Error ? reason.message : "Check this amount.";
            event.target.setCustomValidity(message);
            setError(message);
            onValidityChange?.(false);
            lastEmitted.current = { currency, minor: null };
            onChange(null);
          }
        }}
      />
    </Field>
  );
}
