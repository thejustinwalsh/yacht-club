import type { MonthEndReviewRecord } from "../storage/month-end-reviews.ts";

export type SavedMonthEndReviewBook = Readonly<{
  householdId: string;
  status: "available" | "missing" | "unavailable";
  record: MonthEndReviewRecord | null;
  reason: "household-timezone-unavailable" | null;
}>;

/**
 * Create the bounded read model for the latest completed household review.
 * Call `read` only after the caller has authorized the household; this helper
 * deliberately does not repeat identity or membership checks.
 */
export function createSavedMonthEndReviewReader(
  options: Readonly<{
    householdTimezone(householdId: string): string | null;
    latestBefore(householdId: string, currentMonth: string): MonthEndReviewRecord | null;
    now?: () => Date;
  }>,
) {
  return Object.freeze({
    read(householdId: string): SavedMonthEndReviewBook {
      const timezone = options.householdTimezone(householdId);
      if (!timezone) {
        return {
          householdId,
          status: "unavailable",
          record: null,
          reason: "household-timezone-unavailable",
        };
      }

      let currentMonth: string;
      try {
        const parts = new Intl.DateTimeFormat("en-CA", {
          timeZone: timezone,
          year: "numeric",
          month: "2-digit",
        }).formatToParts((options.now ?? (() => new Date()))());
        const year = parts.find((part) => part.type === "year")?.value;
        const month = parts.find((part) => part.type === "month")?.value;
        if (!year || !month) throw new RangeError("Could not derive household month.");
        currentMonth = `${year}-${month}`;
      } catch {
        return {
          householdId,
          status: "unavailable",
          record: null,
          reason: "household-timezone-unavailable",
        };
      }

      const record = options.latestBefore(householdId, currentMonth);
      if (
        !record ||
        record.householdId !== householdId ||
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(record.month) ||
        record.month >= currentMonth
      ) {
        return { householdId, status: "missing", record: null, reason: null };
      }
      return { householdId, status: "available", record, reason: null };
    },
  });
}
