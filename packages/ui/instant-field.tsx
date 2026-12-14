"use client";
import { useEffect, useRef, useState } from "react";
import { CalendarDateField } from "./date-picker";
import { Field } from "./field";
import { FieldGroup } from "./setup";
function split(value: string) {
  return { date: value.slice(0, 10), time: value ? value.slice(11, 19) : "" };
}
/** Explicit UTC entry: date-only calendar selection never guesses the device zone. */
export function InstantField({
  value,
  onChange,
  disabled = false,
  error,
}: {
  value: string;
  onChange(value: string): void;
  disabled?: boolean;
  error?: string;
}) {
  const [parts, setParts] = useState(() => split(value));
  const lastEmitted = useRef(value);
  useEffect(() => {
    if (value !== lastEmitted.current) {
      setParts(split(value));
      lastEmitted.current = value;
    }
  }, [value]);
  const edit = (next: typeof parts) => {
    setParts(next);
    const instant =
      next.date && next.time
        ? `${next.date}T${next.time.length === 5 ? `${next.time}:00` : next.time}Z`
        : "";
    lastEmitted.current = instant;
    onChange(instant);
  };
  return (
    <FieldGroup
      legend="When it happened"
      description="Enter the recorded date and time in UTC."
      state={error ? "invalid" : "default"}
    >
      <CalendarDateField
        label="Entry date"
        value={parts.date}
        onChange={(date) => edit({ ...parts, date })}
        disabled={disabled}
        required
      />
      <Field label="Time (UTC)" error={error} required>
        <input
          type="time"
          step="1"
          value={parts.time}
          disabled={disabled}
          onChange={(event) => edit({ ...parts, time: event.target.value })}
        />
      </Field>
    </FieldGroup>
  );
}
