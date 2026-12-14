"use client";

import { useId, useSyncExternalStore } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  Button,
  FieldError,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Text,
} from "react-aria-components";

import { styles } from "./select.stylex";
import { lightTheme } from "./tokens.stylex";
import { FieldLayout, type FieldLayoutMode } from "./field-layout";

export type SelectFieldOption = Readonly<{
  id: string;
  label: string;
  disabled?: boolean;
}>;

export type SelectFieldProps = Readonly<{
  label: string;
  value: string;
  onChange(value: string): void;
  options: readonly SelectFieldOption[];
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  hint?: string;
  error?: string;
  layout?: FieldLayoutMode;
}>;

/** Uses React Aria's real Select/ListBox pattern, including keyboard navigation and typeahead. */
export function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder = "Select an option",
  disabled = false,
  required = false,
  hint,
  error,
  layout = "stacked",
}: SelectFieldProps) {
  const isLight = useSystemLightTheme();
  const hydrated = useHydrated();
  const nativeDescriptionId = useId();
  const nativeSelectId = useId();
  const disabledKeys = options.filter((option) => option.disabled).map((option) => option.id);
  const selectLabel = (
    <Label {...stylex.props(styles.label)}>
      {label}
      {required ? (
        <span {...stylex.props(styles.required)} aria-hidden="true">
          *
        </span>
      ) : null}
    </Label>
  );
  const selectControl = (
    <Button {...stylex.props(styles.trigger, error ? styles.triggerError : null)}>
      <SelectValue {...stylex.props(styles.value)} />
      <span {...stylex.props(styles.icon)} aria-hidden="true">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </span>
    </Button>
  );
  const selectFeedback = error ? (
    <FieldError {...stylex.props(styles.error)}>{error}</FieldError>
  ) : !error && hint ? (
    <Text slot="description" {...stylex.props(styles.help)}>
      {hint}
    </Text>
  ) : null;
  const nativeLabel = (
    <label htmlFor={nativeSelectId} {...stylex.props(styles.nativeLabel)}>
      {label}
      {required ? (
        <span {...stylex.props(styles.required)} aria-hidden="true">
          *
        </span>
      ) : null}
    </label>
  );
  const nativeControl = (
    <select
      id={nativeSelectId}
      value={value}
      disabled={disabled}
      required={required}
      aria-describedby={hint || error ? nativeDescriptionId : undefined}
      aria-invalid={error ? true : undefined}
      onChange={(event) => onChange(event.target.value)}
      {...stylex.props(styles.nativeSelect, error ? styles.triggerError : null)}
    >
      <option value="" disabled>
        {placeholder}
      </option>
      {options.map((option) => (
        <option disabled={option.disabled} key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
  const nativeFeedback =
    error || hint ? (
      <span
        id={nativeDescriptionId}
        {...stylex.props(
          styles.nativeDescription,
          error ? styles.nativeDescriptionError : null,
          layout === "row" ? styles.nativeDescriptionRow : null,
        )}
      >
        {error ?? hint}
      </span>
    ) : null;

  return (
    <div data-hydrated={hydrated ? "true" : "false"} {...stylex.props(styles.responsive)}>
      <div {...stylex.props(styles.select)}>
        <Select
          disabledKeys={disabledKeys}
          isDisabled={disabled || !hydrated}
          isInvalid={Boolean(error)}
          isRequired={required}
          placeholder={placeholder}
          selectedKey={value || null}
          onSelectionChange={(key) => {
            if (typeof key === "string") onChange(key);
          }}
        >
          {layout === "row" ? (
            <FieldLayout label={selectLabel} control={selectControl} feedback={selectFeedback} />
          ) : (
            <div {...stylex.props(styles.root)}>
              {selectLabel}
              {selectControl}
              {selectFeedback}
            </div>
          )}
          <Popover {...stylex.props(styles.popover, isLight && lightTheme)}>
            <ListBox {...stylex.props(styles.listbox)}>
              {options.map((option) => (
                <ListBoxItem
                  id={option.id}
                  key={option.id}
                  textValue={option.label}
                  className={({ isDisabled, isFocused, isSelected }) =>
                    stylex.props(
                      styles.option,
                      isFocused && styles.optionFocused,
                      isSelected && styles.optionSelected,
                      isDisabled && styles.optionDisabled,
                    ).className ?? ""
                  }
                >
                  {option.label}
                </ListBoxItem>
              ))}
            </ListBox>
          </Popover>
        </Select>
      </div>
      <div {...stylex.props(styles.native)}>
        {layout === "row" ? (
          <FieldLayout label={nativeLabel} control={nativeControl} feedback={nativeFeedback} />
        ) : (
          <>
            {nativeLabel}
            {nativeControl}
            {nativeFeedback}
          </>
        )}
      </div>
    </div>
  );
}

function useSystemLightTheme(): boolean {
  return useSyncExternalStore(subscribeColorScheme, getLightColorScheme, getServerColorScheme);
}

function subscribeColorScheme(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const query = window.matchMedia("(prefers-color-scheme: light)");
  query.addEventListener("change", onStoreChange);
  return () => query.removeEventListener("change", onStoreChange);
}

function getLightColorScheme(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: light)").matches
  );
}

function getServerColorScheme(): boolean {
  return false;
}

function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeHydration,
    getClientHydrationSnapshot,
    getServerHydrationSnapshot,
  );
}

function subscribeHydration(): () => void {
  return () => {};
}

function getClientHydrationSnapshot(): boolean {
  return true;
}

function getServerHydrationSnapshot(): boolean {
  return false;
}
