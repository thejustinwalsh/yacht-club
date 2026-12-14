import { isCalendarDate } from "./schedules.ts";

/** Explicit-zone RFC3339 instant at the application's millisecond precision. */
export function isMillisecondInstant(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 35) return false;
  const match =
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(
      value,
    );
  if (!match || !isCalendarDate(match[1])) return false;
  return (
    Number(match[2]) < 24 &&
    Number(match[3]) < 60 &&
    Number(match[4]) < 60 &&
    (match[5] === undefined || (Number(match[6]) < 24 && Number(match[7]) < 60)) &&
    Number.isFinite(Date.parse(value))
  );
}
