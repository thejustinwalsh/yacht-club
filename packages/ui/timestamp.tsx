type TimestampProps = Readonly<{ value: string; timeZone?: string }>;

/**
 * Builds the visible timestamp from parts so SSR and Safari agree on punctuation.
 * The explicit zone keeps a record instant from being mistaken for a household date.
 */
export function formatTimestamp(value: string, timeZone = "UTC"): string | null {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).formatToParts(parsed);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("month")} ${part("day")}, ${part("year")}, ${part("hour")}:${part("minute")} ${part("dayPeriod")} ${part("timeZoneName")}`.trim();
}

export function Timestamp({ value, timeZone = "UTC" }: TimestampProps) {
  const formatted = formatTimestamp(value, timeZone);
  if (formatted === null) return <span>Unknown date</span>;
  return (
    <time dateTime={value} title={value}>
      {formatted}
    </time>
  );
}
