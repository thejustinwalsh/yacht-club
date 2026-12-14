import { useSyncExternalStore } from "react";

function subscribe(notify: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
function snapshot(): "light" | "dark" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function serverSnapshot(): "light" | "dark" {
  return "light";
}

export function useReportTheme() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
