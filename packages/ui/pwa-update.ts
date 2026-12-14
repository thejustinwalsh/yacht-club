/** The sole page-to-worker message that can activate a waiting worker. */
export const PWA_ACTIVATE_MESSAGE = "yacht-club:pwa-activate" as const;

export type PwaActivationMessage = Readonly<{
  type: typeof PWA_ACTIVATE_MESSAGE;
  version: 1;
}>;

export type PwaUpdateRequest = Readonly<{
  sent: boolean;
  /** Resolves after the browser reports that this page has a new controller. */
  controllerChanged: Promise<void>;
  dispose(): void;
}>;

/**
 * Ask only the currently waiting worker to activate. This never reloads the
 * page; the caller decides when it is safe to refresh after controllerchange.
 */
export function requestPwaUpdate(registration: ServiceWorkerRegistration): PwaUpdateRequest {
  const waiting = registration.waiting;
  if (!waiting || typeof navigator === "undefined" || !navigator.serviceWorker) {
    return { sent: false, controllerChanged: Promise.resolve(), dispose() {} };
  }

  let resolveControllerChange: () => void = () => {};
  const controllerChanged = new Promise<void>((resolve) => {
    resolveControllerChange = resolve;
  });
  const onControllerChange = () => {
    resolveControllerChange();
    navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  };
  navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
  try {
    waiting.postMessage({ type: PWA_ACTIVATE_MESSAGE, version: 1 } satisfies PwaActivationMessage);
  } catch (error) {
    navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    throw error;
  }
  return {
    sent: true,
    controllerChanged,
    dispose() {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    },
  };
}
