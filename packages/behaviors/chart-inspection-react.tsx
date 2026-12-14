"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { World } from "koota";
import { createChartInspectionScope, type ChartInspectionScopeHandle } from "./chart-inspection.ts";

function createScopeStore() {
  let current: ChartInspectionScopeHandle | null = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next: ChartInspectionScopeHandle | null) {
      if (current === next) return;
      current = next;
      for (const listener of listeners) listener();
    },
  };
}

const emptySubscribe = () => () => {};
const moduleRevision = Symbol("chart-inspection-react-module");

/** Own a chart inspection scope for the lifetime of this mounted React adapter. */
export function useChartInspectionScope(scopeId: string, world: World | null) {
  const [store] = useState(createScopeStore);
  useEffect(() => {
    if (!world?.isInitialized) return;
    const scope = createChartInspectionScope(scopeId, world);
    store.set(scope);
    return () => {
      if (store.getSnapshot() === scope) store.set(null);
      scope.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- HMR module identity replaces obsolete trait bindings.
  }, [scopeId, world, store, moduleRevision]);

  const scope = useSyncExternalStore(store.subscribe, store.getSnapshot, () => null);
  const initialSnapshot = useMemo<ReturnType<ChartInspectionScopeHandle["getSnapshot"]>>(
    () => ({
      scopeId,
      active: false,
      index: 0,
      normalizedX: 0,
      normalizedY: 0,
      tangentX: 1,
      tangentY: 0,
      seriesId: "",
      hits: [],
      source: "none",
      revision: 0,
    }),
    [scopeId],
  );
  const snapshot = useSyncExternalStore(
    scope?.subscribe ?? emptySubscribe,
    scope?.getSnapshot ?? (() => initialSnapshot),
    () => initialSnapshot,
  );
  return { scope, snapshot };
}
