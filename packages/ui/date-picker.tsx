"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { parseDate, type CalendarDate } from "@internationalized/date";
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  DateInput,
  DatePicker,
  DateSegment,
  Dialog,
  Group,
  Heading,
  Label,
  Popover,
} from "react-aria-components";
import * as stylex from "@stylexjs/stylex";

import { styles } from "./date-picker.stylex";
import { FieldLayout, type FieldLayoutMode } from "./field-layout";

const subscribeHydration = () => () => {};
const clientHydrationSnapshot = () => true;
const serverHydrationSnapshot = () => false;

export interface CalendarDateFieldProps {
  label: string;
  /** A date-only Gregorian string or an empty string for no selected date. */
  value: string;
  /** Receives a date-only Gregorian string, or an empty string after clearing. */
  onChange(value: string): void;
  disabled?: boolean;
  required?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  minValue?: string;
  maxValue?: string;
  layout?: FieldLayoutMode;
}

/**
 * A controlled date-only field. It deliberately never constructs a JavaScript
 * Date, so a selected household calendar day cannot shift across time zones.
 */
export function CalendarDateField({
  label,
  value,
  onChange,
  disabled = false,
  required = false,
  hint,
  error,
  minValue,
  maxValue,
  layout = "stacked",
}: CalendarDateFieldProps) {
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
  // React Aria builds DateSegment text and caret styles from browser locale/state.
  // Keep the first client render identical to SSR, then attach the controlled
  // date after hydration so a real value never hydrates over empty segments.
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    clientHydrationSnapshot,
    serverHydrationSnapshot,
  );
  const selectedDate = calendarDate(value);
  const minimumDate = calendarDate(minValue);
  const maximumDate = calendarDate(maxValue);
  const hasError = Boolean(error);
  const hostProps = stylex.props(styles.host);
  const groupProps = stylex.props(
    styles.group,
    hasError ? styles.invalidGroup : null,
    styles.narrowGroup,
  );
  const labelNode = (
    <Label {...stylex.props(styles.label)}>
      {label}
      {required ? (
        <span {...stylex.props(styles.required)} aria-hidden="true">
          *
        </span>
      ) : null}
    </Label>
  );
  const control = (
    <Group {...groupProps}>
      <DateInput {...stylex.props(styles.input, styles.narrowInput)}>
        {(segment) => {
          const segmentProps = stylex.props(
            styles.segment,
            segment.isPlaceholder ? styles.placeholderSegment : null,
            segment.type === "literal" ? styles.literalSegment : null,
          );
          return <DateSegment {...segmentProps} segment={segment} />;
        }}
      </DateInput>
      {value ? (
        <Button
          {...stylex.props(styles.action, styles.clear)}
          slot={null}
          aria-label="Clear date"
          isDisabled={disabled}
          onPress={() => onChange("")}
        >
          Clear
        </Button>
      ) : null}
      <Button
        {...stylex.props(styles.action)}
        aria-label="Choose date from calendar"
        isDisabled={disabled}
      >
        <span aria-hidden="true">▦</span>
      </Button>
    </Group>
  );
  const feedback = error ? (
    <div {...stylex.props(styles.error)} role="alert">
      {error}
    </div>
  ) : !error && hint ? (
    <div {...stylex.props(styles.hint)}>{hint}</div>
  ) : null;

  return (
    <div {...hostProps} ref={setPortalContainer}>
      <DatePicker<CalendarDate>
        value={hydrated ? selectedDate : null}
        minValue={minimumDate ?? undefined}
        maxValue={maximumDate ?? undefined}
        onChange={(next) => onChange(next?.toString() ?? "")}
        isDisabled={disabled}
        isRequired={required}
        isInvalid={hasError}
        validationBehavior="aria"
      >
        {layout === "row" ? (
          <FieldLayout label={labelNode} control={control} feedback={feedback} />
        ) : (
          <>
            {labelNode}
            {control}
            {feedback}
          </>
        )}
        <Popover
          {...stylex.props(styles.popover)}
          UNSTABLE_portalContainer={portalContainer ?? undefined}
          offset={8}
        >
          <Dialog {...stylex.props(styles.dialog)}>
            <Calendar {...stylex.props(styles.calendar)}>
              <header {...stylex.props(styles.calendarHeader)}>
                <Button
                  {...stylex.props(styles.calendarButton)}
                  slot="previous"
                  aria-label="Previous month"
                >
                  ‹
                </Button>
                <Heading {...stylex.props(styles.calendarHeading)} />
                <Button
                  {...stylex.props(styles.calendarButton)}
                  slot="next"
                  aria-label="Next month"
                >
                  ›
                </Button>
              </header>
              <CalendarGrid {...stylex.props(styles.grid)}>
                <CalendarGridHeader>
                  {(day) => (
                    <CalendarHeaderCell {...stylex.props(styles.weekday)}>{day}</CalendarHeaderCell>
                  )}
                </CalendarGridHeader>
                <CalendarGridBody>
                  {(date) => (
                    <CalendarCell
                      date={date}
                      className={({ isDisabled, isOutsideMonth, isSelected, isToday }) => {
                        const cellProps = stylex.props(
                          styles.cell,
                          isSelected ? styles.selectedCell : null,
                          isToday ? styles.todayCell : null,
                          isOutsideMonth ? styles.outsideCell : null,
                          isDisabled ? styles.disabledCell : null,
                        );
                        return cellProps.className ?? "";
                      }}
                    />
                  )}
                </CalendarGridBody>
              </CalendarGrid>
            </Calendar>
          </Dialog>
        </Popover>
      </DatePicker>
    </div>
  );
}

function calendarDate(value: string | undefined): CalendarDate | null {
  if (!value) return null;
  try {
    const parsed = parseDate(value);
    return parsed.toString() === value ? parsed : null;
  } catch {
    return null;
  }
}
