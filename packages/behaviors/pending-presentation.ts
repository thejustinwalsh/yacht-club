export type PendingPhase = "idle" | "waiting" | "visible" | "exiting";

/** One presentation lifetime can span several overlapping Suspense fallbacks. */
export function createPendingPresentation(delay = 5000, exitDuration = 180) {
  const active = new Set<symbol>();
  const listeners = new Set<() => void>();
  let phase: PendingPhase = "idle";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const publish = (next: PendingPhase) => {
    phase = next;
    for (const listener of listeners) listener();
  };
  const cancel = () => clearTimeout(timer);
  return {
    getSnapshot: () => phase,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    begin() {
      const token = Symbol();
      active.add(token);
      if (active.size === 1) {
        cancel();
        publish("waiting");
        timer = setTimeout(() => publish("visible"), delay);
      }
      return () => {
        if (!active.delete(token) || active.size > 0) return;
        cancel();
        if (phase === "visible") {
          publish("exiting");
          timer = setTimeout(() => publish("idle"), exitDuration);
        } else publish("idle");
      };
    },
  };
}
