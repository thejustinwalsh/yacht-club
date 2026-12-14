"use client";
import { useEffect } from "react";
import {
  createBrowserSessionCheck,
  needsSessionCheck,
  signInDestination,
} from "../../packages/http/browser-auth-session";

/** One session check for all routes, including wake-up and rejected API requests. */
export function AuthSessionBoundary() {
  useEffect(() => {
    const originalFetch = window.fetch;
    const eligible = () =>
      navigator.onLine &&
      document.visibilityState === "visible" &&
      !window.location.pathname.startsWith("/sign-in") &&
      !window.location.pathname.startsWith("/join") &&
      !window.location.pathname.startsWith("/offline") &&
      !window.location.pathname.startsWith("/design-preview") &&
      !window.location.pathname.startsWith("/workshop");
    const boundary = createBrowserSessionCheck({
      fetchSession: () =>
        originalFetch.call(window, "/api/session", {
          cache: "no-store",
          credentials: "same-origin",
          signal: AbortSignal.timeout(10_000),
        }),
      eligible,
      redirect: () => window.location.replace(signInDestination(window.location)),
    });
    const observedFetch: typeof fetch = async (input, init) => {
      const response = await originalFetch.call(window, input, init);
      if (needsSessionCheck(input, response, window.location.origin)) void boundary.check();
      return response;
    };
    window.fetch = observedFetch;
    const check = () => {
      void boundary.check();
    };
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    const interval = window.setInterval(check, 60_000);
    check();
    return () => {
      boundary.dispose();
      if (window.fetch === observedFetch) window.fetch = originalFetch;
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return null;
}
