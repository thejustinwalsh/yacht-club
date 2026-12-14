"use client";

import { useEffect } from "react";

export type PwaUpdateState = "registered" | "update-found" | "ready" | "error";

export const PWA_UPDATE_EVENT = "yacht-club:pwa-update";

export function PwaRegistration() {
  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;

    let cancelled = false;
    let cleanupRegistration: (() => void) | undefined;
    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        if (cancelled) return;

        const emit = (detail: PwaUpdateState) => {
          if (!cancelled) window.dispatchEvent(new CustomEvent<PwaUpdateState>(PWA_UPDATE_EVENT, { detail }));
        };
        const onUpdateFound = () => emit("update-found");

        emit("registered");
        registration.addEventListener("updatefound", onUpdateFound);
        if (registration.active) {
          emit("ready");
        }

        // The root component normally lives for the lifetime of the page, but
        // remove the listener if the app shell is replaced or unmounted. Do
        // not unregister the worker: that would create an avoidable window
        // without the static offline shell on the next mount.
        cleanupRegistration = () => registration.removeEventListener("updatefound", onUpdateFound);
      })
      .catch(() => {
        if (!cancelled) window.dispatchEvent(new CustomEvent<PwaUpdateState>(PWA_UPDATE_EVENT, { detail: "error" }));
      });
    return () => {
      cancelled = true;
      cleanupRegistration?.();
    };
  }, []);

  return null;
}
