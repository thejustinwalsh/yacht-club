"use client";

import { useSyncExternalStore } from "react";
import { formatTimestamp } from "./timestamp";

// Minute precision is enough for freshness copy; hidden pages schedule no ticks.
function subscribe(notify: () => void) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const resume = () => {
    clearInterval(timer);
    if (document.visibilityState === "visible") {
      notify();
      timer = setInterval(notify, 60_000);
    }
  };
  resume();
  document.addEventListener("visibilitychange", resume);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", resume);
  };
}

const currentMinute = () => Math.floor(Date.now() / 60_000);
const serverMinute = () => null;
const relative = new Intl.RelativeTimeFormat("en", { style: "short", numeric: "always" });

/** Uses the record's persisted instant, never the time the browser fetched it. */
export function RelativeTimestamp({ value }: { value: string }) {
  const minute = useSyncExternalStore(subscribe, currentMinute, serverMinute);
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return <span>Update time unavailable</span>;
  const exact = formatTimestamp(value) ?? "Update time unavailable";
  let label = exact;
  if (minute !== null) {
    const difference = Math.trunc((minute * 60_000 - instant) / 60_000);
    const age = Math.abs(difference);
    label =
      age < 1
        ? "just now"
        : relative.format(
            -Math.trunc(difference / (age >= 1440 ? 1440 : age >= 60 ? 60 : 1)),
            age >= 1440 ? "day" : age >= 60 ? "hour" : "minute",
          );
  }
  return (
    <time dateTime={value} title={exact} aria-label={`Updated ${exact}`}>
      Updated {label}
    </time>
  );
}
