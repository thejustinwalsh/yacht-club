/** Calendar-only recurrence helpers. They never parse a date in the browser timezone. */
export type CalendarDate = string;

/**
 * `exact-day` deliberately accepts 1–28 only, so it has one meaning in every
 * month. Use `last-day` for a month-end schedule; explicit 29–31 clamping is a
 * future policy rather than an implicit schedule rewrite.
 */
export type CalendarDay =
  | Readonly<{ policy: "exact-day"; day: number }>
  | Readonly<{ policy: "last-day" }>;

export type PaymentSchedule =
  | Readonly<{ kind: "weekly"; anchorOn: CalendarDate }>
  | Readonly<{ kind: "fortnightly"; anchorOn: CalendarDate }>
  | Readonly<{
      kind: "semimonthly";
      firstDay: CalendarDay;
      secondDay: CalendarDay;
    }>
  | Readonly<{ kind: "monthly"; day: CalendarDay }>
  | Readonly<{ kind: "irregular"; expectedOn: readonly CalendarDate[] }>;

export class InvalidCalendarDateError extends Error {
  constructor(value: string) {
    super(`Expected a real YYYY-MM-DD calendar date, received ${value}.`);
    this.name = "InvalidCalendarDateError";
  }
}

export class InvalidScheduleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidScheduleError";
  }
}

/** Returns true only for a real proleptic Gregorian date with no time component. */
export function isCalendarDate(value: string): value is CalendarDate {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (parts === null) return false;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

export function assertCalendarDate(value: string): asserts value is CalendarDate {
  if (!isCalendarDate(value)) throw new InvalidCalendarDateError(value);
}

export function compareCalendarDates(left: CalendarDate, right: CalendarDate): number {
  assertCalendarDate(left);
  assertCalendarDate(right);
  return left < right ? -1 : left > right ? 1 : 0;
}

export function addCalendarDays(date: CalendarDate, days: number): CalendarDate {
  assertCalendarDate(date);
  if (!Number.isSafeInteger(days))
    throw new InvalidScheduleError("Calendar-day offsets must be safe integers.");
  const target = ordinal(date) + days;
  if (target < 1 || target > ordinal("9999-12-31")) {
    throw new InvalidScheduleError("Calendar-day offset is outside the supported calendar range.");
  }
  return dateFromOrdinal(target);
}

/** The next expected scheduled date strictly after `afterOn`; it never implies a deposit. */
export function nextScheduledDateAfter(
  schedule: PaymentSchedule,
  afterOn: CalendarDate,
): CalendarDate | null {
  assertCalendarDate(afterOn);
  assertSchedule(schedule);

  if (schedule.kind === "irregular") {
    return schedule.expectedOn.find((date) => compareCalendarDates(date, afterOn) > 0) ?? null;
  }

  if (schedule.kind === "weekly" || schedule.kind === "fortnightly") {
    const interval = schedule.kind === "weekly" ? 7 : 14;
    const anchor = schedule.anchorOn;
    if (compareCalendarDates(anchor, afterOn) > 0) return anchor;
    const elapsed = ordinal(afterOn) - ordinal(anchor);
    const offset = (Math.floor(elapsed / interval) + 1) * interval;
    return ordinal(anchor) + offset > ordinal("9999-12-31")
      ? null
      : addCalendarDays(anchor, offset);
  }

  const { year, month } = dateParts(afterOn);
  const currentCandidates = calendarDatesInMonth(schedule, year, month);
  const current = currentCandidates.find((date) => compareCalendarDates(date, afterOn) > 0);
  if (current !== undefined) return current;
  if (year === 9999 && month === 12) return null;
  const next = nextMonth(year, month);
  return calendarDatesInMonth(schedule, next.year, next.month)[0]!;
}

/**
 * Lists occurrences inclusive of both calendar endpoints. The hard cap keeps a
 * malformed, very long UI range from allocating unbounded work.
 */
export function scheduledDatesBetween(
  schedule: PaymentSchedule,
  startsOn: CalendarDate,
  endsOn: CalendarDate,
  maxOccurrences = 512,
): readonly CalendarDate[] {
  assertCalendarDate(startsOn);
  assertCalendarDate(endsOn);
  assertSchedule(schedule);
  if (compareCalendarDates(startsOn, endsOn) > 0) {
    throw new InvalidScheduleError("Schedule range cannot end before it starts.");
  }
  if (!Number.isSafeInteger(maxOccurrences) || maxOccurrences < 1) {
    throw new InvalidScheduleError("maxOccurrences must be a positive safe integer.");
  }

  const occurrences: CalendarDate[] = [];
  const push = (date: CalendarDate) => {
    if (occurrences.length === maxOccurrences) {
      throw new InvalidScheduleError("Schedule occurrence limit exceeded.");
    }
    occurrences.push(date);
  };

  if (schedule.kind === "irregular") {
    for (const date of schedule.expectedOn) {
      if (compareCalendarDates(date, startsOn) >= 0 && compareCalendarDates(date, endsOn) <= 0)
        push(date);
    }
    return occurrences;
  }

  if (schedule.kind === "weekly" || schedule.kind === "fortnightly") {
    const interval = schedule.kind === "weekly" ? 7 : 14;
    const anchor = schedule.anchorOn;
    const steps =
      compareCalendarDates(startsOn, anchor) <= 0
        ? 0
        : Math.ceil((ordinal(startsOn) - ordinal(anchor)) / interval);
    let occurrence = addCalendarDays(anchor, steps * interval);
    while (compareCalendarDates(occurrence, endsOn) <= 0) {
      if (compareCalendarDates(occurrence, startsOn) >= 0) push(occurrence);
      if (occurrence === endsOn) break;
      occurrence = addCalendarDays(occurrence, interval);
    }
    return occurrences;
  }

  let { year, month } = dateParts(startsOn);
  while (compareCalendarDates(`${padYear(year)}-${padMonth(month)}-01`, endsOn) <= 0) {
    for (const date of calendarDatesInMonth(schedule, year, month)) {
      if (compareCalendarDates(date, startsOn) >= 0 && compareCalendarDates(date, endsOn) <= 0)
        push(date);
    }
    const endParts = dateParts(endsOn);
    if (year === endParts.year && month === endParts.month) break;
    ({ year, month } = nextMonth(year, month));
  }
  return occurrences;
}

function assertSchedule(schedule: PaymentSchedule): void {
  if (schedule.kind === "weekly" || schedule.kind === "fortnightly") {
    assertCalendarDate(schedule.anchorOn);
    return;
  }
  if (schedule.kind === "monthly") {
    assertCalendarDay(schedule.day);
    return;
  }
  if (schedule.kind === "semimonthly") {
    assertCalendarDay(schedule.firstDay);
    assertCalendarDay(schedule.secondDay);
    if (sameCalendarDay(schedule.firstDay, schedule.secondDay)) {
      throw new InvalidScheduleError("Semimonthly schedules require two different day policies.");
    }
    return;
  }
  const unique = new Set<string>();
  for (const date of schedule.expectedOn) {
    assertCalendarDate(date);
    if (unique.has(date))
      throw new InvalidScheduleError(`Duplicate irregular schedule date: ${date}.`);
    unique.add(date);
  }
}

function assertCalendarDay(day: CalendarDay): void {
  if (day.policy === "last-day") return;
  if (!Number.isInteger(day.day) || day.day < 1 || day.day > 28) {
    throw new InvalidScheduleError("An exact calendar day must be an integer from 1 through 28.");
  }
}

function sameCalendarDay(left: CalendarDay, right: CalendarDay): boolean {
  return (
    left.policy === right.policy &&
    (left.policy === "last-day" || left.day === (right as { day: number }).day)
  );
}

function calendarDatesInMonth(
  schedule: Extract<PaymentSchedule, { kind: "monthly" | "semimonthly" }>,
  year: number,
  month: number,
): readonly CalendarDate[] {
  const days =
    schedule.kind === "monthly" ? [schedule.day] : [schedule.firstDay, schedule.secondDay];
  return days.map((day) => dateForCalendarDay(year, month, day)).sort(compareCalendarDates);
}

function dateForCalendarDay(year: number, month: number, day: CalendarDay): CalendarDate {
  const value = day.policy === "last-day" ? daysInMonth(year, month) : day.day;
  return `${padYear(year)}-${padMonth(month)}-${padMonth(value)}`;
}

function ordinal(date: CalendarDate): number {
  const { year, month, day } = dateParts(date);
  const priorYear = year - 1;
  let total =
    priorYear * 365 +
    Math.floor(priorYear / 4) -
    Math.floor(priorYear / 100) +
    Math.floor(priorYear / 400);
  for (let candidate = 1; candidate < month; candidate += 1) total += daysInMonth(year, candidate);
  return total + day;
}

function dateFromOrdinal(value: number): CalendarDate {
  let low = 1;
  let high = 9999;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (ordinal(`${padYear(middle)}-01-01`) <= value) low = middle;
    else high = middle - 1;
  }
  let remaining = value - ordinal(`${padYear(low)}-01-01`) + 1;
  let month = 1;
  while (remaining > daysInMonth(low, month)) {
    remaining -= daysInMonth(low, month);
    month += 1;
  }
  return `${padYear(low)}-${padMonth(month)}-${padMonth(remaining)}`;
}

function dateParts(date: CalendarDate): { year: number; month: number; day: number } {
  assertCalendarDate(date);
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

function nextMonth(year: number, month: number): { year: number; month: number } {
  if (year === 9999 && month === 12)
    throw new InvalidScheduleError("Schedule extends beyond the supported calendar range.");
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function padYear(value: number): string {
  return value.toString().padStart(4, "0");
}

function padMonth(value: number): string {
  return value.toString().padStart(2, "0");
}
