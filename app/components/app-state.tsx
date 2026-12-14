"use client";
import { createContext, use, useEffect, useSyncExternalStore, type ReactNode } from "react";
type Theme = "dark" | "light";
const AppContext = createContext<{ theme: Theme } | null>(null);
const systemPrefersDark = () => matchMedia("(prefers-color-scheme: dark)").matches;
const serverPrefersDark = () => false;
function subscribeSystemTheme(onChange: () => void) {
  const preference = matchMedia("(prefers-color-scheme: dark)");
  preference.addEventListener("change", onChange);
  return () => preference.removeEventListener("change", onChange);
}
export function AppProvider({ children }: { children: ReactNode }) {
  const dark = useSyncExternalStore(subscribeSystemTheme, systemPrefersDark, serverPrefersDark);
  const theme: Theme = dark ? "dark" : "light";
  useEffect(() => {
    // Retire the old override; system appearance is the only source of truth.
    try {
      localStorage.removeItem("yacht-theme");
    } catch {}
  }, []);
  return <AppContext value={{ theme }}>{children}</AppContext>;
}
export function useAppTheme() {
  const value = use(AppContext);
  if (!value) throw Error("AppProvider missing");
  return value;
}
