"use client";

import { useEffect, useRef, useState } from "react";
import { Button, FieldGroup, Text } from "../../packages/ui";
import { requestPwaUpdate } from "../../packages/ui/pwa-update";
import { PWA_UPDATE_EVENT } from "./pwa-registration";

type UpdateState = Readonly<{
  registration: ServiceWorkerRegistration;
  phase: "available" | "activating" | "error";
  message?: string;
}>;

export function PwaUpdateControls() {
  const [state, setState] = useState<UpdateState | null>(null);
  const activation = useRef<{
    dispose: () => void;
    timeout: ReturnType<typeof setTimeout> | undefined;
    cancelled: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    let registration: ServiceWorkerRegistration | null = null;
    let installing: ServiceWorker | null = null;
    const worker = navigator.serviceWorker;
    let cleanupRegistration: (() => void) | undefined;
    let cleanupInstalling: (() => void) | undefined;
    const detectWaiting = () => {
      const current = registration;
      if (!active || !current) return;
      setState((previous) => {
        if (previous?.phase === "activating") return previous;
        if (!current.waiting) return null;
        return previous?.registration === current && previous.phase === "available"
          ? previous
          : { registration: current, phase: "available" };
      });
    };
    const onStateChange = () => {
      detectWaiting();
    };
    const attachInstalling = (worker: ServiceWorker | null) => {
      cleanupInstalling?.();
      installing = worker;
      installing?.addEventListener("statechange", onStateChange);
      cleanupInstalling = () => installing?.removeEventListener("statechange", onStateChange);
    };
    const attachRegistration = (next: ServiceWorkerRegistration) => {
      cleanupRegistration?.();
      registration = next;
      detectWaiting();
      const onUpdateFound = () => attachInstalling(next.installing);
      next.addEventListener("updatefound", onUpdateFound);
      attachInstalling(next.installing);
      cleanupRegistration = () => next.removeEventListener("updatefound", onUpdateFound);
    };
    const refresh = () => {
      if (!worker) return;
      void worker
        .getRegistration()
        .then((next) => {
          if (active && next) attachRegistration(next);
        })
        .catch(() => undefined);
    };
    if (!worker)
      return () => {
        active = false;
      };
    void worker
      .getRegistration()
      .then((next) => {
        if (!active || !next) return;
        attachRegistration(next);
      })
      .catch(() => undefined);
    window.addEventListener(PWA_UPDATE_EVENT, refresh);
    return () => {
      active = false;
      cleanupRegistration?.();
      cleanupInstalling?.();
      window.removeEventListener(PWA_UPDATE_EVENT, refresh);
      if (activation.current) {
        activation.current.cancelled = true;
        activation.current.dispose();
        if (activation.current.timeout) clearTimeout(activation.current.timeout);
        activation.current = null;
      }
    };
  }, []);

  if (!state) return null;
  const activate = async () => {
    if (state.phase === "activating") return;
    setState({ ...state, phase: "activating" });
    const operation = {
      dispose: () => {},
      timeout: undefined as ReturnType<typeof setTimeout> | undefined,
      cancelled: false,
    };
    activation.current = operation;
    try {
      const request = requestPwaUpdate(state.registration);
      operation.dispose = request.dispose;
      if (!request.sent) {
        setState({
          ...state,
          phase: "error",
          message: "The update is no longer waiting. Try again.",
        });
        return;
      }
      await Promise.race([
        request.controllerChanged,
        new Promise<never>((_, reject) => {
          operation.timeout = setTimeout(
            () => reject(new Error("The update took too long to activate.")),
            8_000,
          );
        }),
      ]);
      if (!operation.cancelled) location.reload();
    } catch (reason) {
      if (!operation.cancelled)
        setState({
          ...state,
          phase: "error",
          message: reason instanceof Error ? reason.message : "The update could not be activated.",
        });
    } finally {
      operation.dispose();
      if (operation.timeout) clearTimeout(operation.timeout);
      if (activation.current === operation) activation.current = null;
    }
  };
  return (
    <FieldGroup
      legend="Yacht Club update"
      description="A new version is ready. Reloading may interrupt unsaved setup edits."
    >
      <Text role="status">{state.message ?? "A new version is ready to install."}</Text>
      <Button type="button" onClick={activate} disabled={state.phase === "activating"}>
        {state.phase === "activating" ? "Updating…" : "Reload to update"}
      </Button>
    </FieldGroup>
  );
}
