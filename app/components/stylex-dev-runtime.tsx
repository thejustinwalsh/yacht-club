"use client";
import { useEffect } from "react";

/** Vinext owns HTML rendering, so explicitly connect StyleX's Vite CSS refresh. */
export function StylexDevRuntime() {
  useEffect(() => {
    if (import.meta.env.DEV) void import("virtual:stylex:runtime");
  }, []);
  return null;
}
