/** Most recent completed calendar month in an explicitly configured household zone. */
export function completedMonthInTimeZone(timezone: string | null, now: Date): string | null {
  if (!timezone || !Number.isFinite(now.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
    }).formatToParts(now);
    const year = Number(parts.find((part) => part.type === "year")?.value);
    const month = Number(parts.find((part) => part.type === "month")?.value);
    if (!Number.isInteger(year) || year < 2 || month < 1 || month > 12) return null;
    return `${month === 1 ? year - 1 : year}-${String(month === 1 ? 12 : month - 1).padStart(2, "0")}`;
  } catch {
    return null;
  }
}
