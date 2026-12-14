import { trait, type World } from "koota";
import { useEffect, useState, useSyncExternalStore } from "react";

// Fast Refresh can preserve React state while re-evaluating this module. A
// revision in the effect dependencies guarantees old trait identities and
// subscriptions are disposed before the new module attaches to the host.
const layoutModuleRevision = Symbol("layout-transition-module");

/** Layout geometry stays in CSS; this trait records only transient orchestration. */
export const LayoutScope = trait({ id: "" });
export const LayoutTransition = trait({
  phase: "settled" as LayoutTransitionPhase,
  revision: 0,
  reason: "initial" as LayoutTransitionReason,
});

export type LayoutTransitionPhase = "settled" | "entering" | "exiting";
export type LayoutTransitionReason = "initial" | "data" | "navigation" | "interaction" | "resize";

export type LayoutTransitionSnapshot = Readonly<{
  scopeId: string;
  phase: LayoutTransitionPhase;
  reason: LayoutTransitionReason;
  revision: number;
}>;

export type LayoutTransitionEvent =
  | { type: "begin"; reason?: Exclude<LayoutTransitionReason, "initial"> }
  | { type: "settle" }
  | { type: "cancel" };

export type LayoutTransitionEligibility = Readonly<{
  hidden?: boolean;
  reducedMotion?: boolean;
  reason?: Exclude<LayoutTransitionReason, "initial">;
}>;

export function reduceLayoutTransition(
  state: LayoutTransitionSnapshot,
  event: LayoutTransitionEvent,
): LayoutTransitionSnapshot {
  const phase =
    event.type === "begin" ? "entering" : event.type === "settle" ? "settled" : "settled";
  const reason = event.type === "begin" ? (event.reason ?? "interaction") : state.reason;
  if (phase === state.phase && reason === state.reason) return state;
  return { ...state, phase, reason, revision: state.revision + 1 };
}

export type LayoutTransitionScope = Readonly<{
  world: World;
  getSnapshot(): LayoutTransitionSnapshot;
  subscribe(listener: () => void): () => void;
  dispatch(event: LayoutTransitionEvent): boolean;
  dispose(): void;
}>;

/** Starts only eligible work; reduced motion settles synchronously. */
export function beginLayoutTransition(
  scope: LayoutTransitionScope,
  eligibility: LayoutTransitionEligibility = {},
): boolean {
  if (eligibility.hidden) return false;
  const changed = scope.dispatch({ type: "begin", reason: eligibility.reason ?? "interaction" });
  if (eligibility.reducedMotion) scope.dispatch({ type: "settle" });
  return changed;
}

const emptySubscribe = () => () => {};

/**
 * Activity-safe React adapter. The scope is created only while the route is
 * mounted, and React observes semantic transition snapshots rather than any
 * interpolated geometry.
 */
export function useLayoutTransitionScope(scopeId: string, hostWorld: World | null) {
  const [scope, setScope] = useState<LayoutTransitionScope | null>(null);
  const [initial] = useState<LayoutTransitionSnapshot>(() => ({
    scopeId,
    phase: "settled",
    reason: "initial",
    revision: 0,
  }));
  useEffect(() => {
    if (!hostWorld?.isInitialized) {
      setScope(null);
      return;
    }
    const next = createLayoutTransitionScope(scopeId, hostWorld);
    setScope(next);
    return () => {
      next.dispose();
    };
  }, [hostWorld, scopeId, layoutModuleRevision]);

  const snapshot = useSyncExternalStore(
    scope?.subscribe ?? emptySubscribe,
    scope?.getSnapshot ?? (() => initial),
    () => initial,
  );
  return { scope, snapshot };
}

/** Attach a layout scope to an existing route-scoped behavior world. */
export function createLayoutTransitionScope(scopeId: string, world: World): LayoutTransitionScope {
  if (!scopeId) throw new Error("A layout transition scope needs a stable non-empty ID.");
  const entity = world.spawn(LayoutScope({ id: scopeId }), LayoutTransition);
  const listeners = new Set<() => void>();
  let disposed = false;
  let snapshot: LayoutTransitionSnapshot = {
    scopeId,
    phase: "settled",
    reason: "initial",
    revision: 0,
  };

  return {
    world,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch(event) {
      if (disposed || !world.isInitialized || !entity.isAlive()) return false;
      const next = reduceLayoutTransition(snapshot, event);
      if (next === snapshot) return false;
      entity.set(LayoutTransition, {
        phase: next.phase,
        reason: next.reason,
        revision: next.revision,
      });
      snapshot = next;
      for (const listener of listeners) listener();
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      // Destroy only this layout entity; its provider owns the shared world.
      try {
        entity.destroy();
      } catch {
        // A parent provider may have already destroyed the host during route
        // teardown; stale subscriptions are already detached above.
      }
    },
  };
}
