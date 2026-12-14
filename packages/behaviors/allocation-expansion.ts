import { trait, type World } from "koota";

const emptyString = (): string => "";
const noParent = (): string | null => null;

/** Transient branch selection belongs to the same short-lived world as chart selection. */
export const AllocationExpansionOwner = trait({ id: "" });
export const AllocationExpansionState = trait({
  parentId: noParent,
  sourceKey: emptyString,
  revision: 0,
});

export type AllocationExpansionSnapshot = Readonly<{
  scopeId: string;
  parentId: string | null;
  sourceKey: string;
  revision: number;
}>;

export type AllocationExpansionScope = Readonly<{
  world: World;
  getSnapshot(): AllocationExpansionSnapshot;
  subscribe(listener: () => void): () => void;
  setSource(sourceKey: string, validParentIds: readonly string[]): boolean;
  expand(parentId: string): boolean;
  collapse(): boolean;
  dispose(): void;
}>;

/** Attach one branch state entity to a selection scope's existing Koota world. */
export function createAllocationExpansionScope(
  scopeId: string,
  world: World,
): AllocationExpansionScope {
  if (!scopeId) throw new Error("An allocation expansion needs a stable non-empty ID.");
  if (!world.isInitialized) throw new Error("An allocation expansion needs a live Koota world.");

  const entity = world.spawn(AllocationExpansionOwner({ id: scopeId }), AllocationExpansionState);
  const listeners = new Set<() => void>();
  let disposed = false;
  let validParentIds = new Set<string>();
  let snapshot: AllocationExpansionSnapshot = {
    scopeId,
    parentId: null,
    sourceKey: "",
    revision: 0,
  };

  const publish = (parentId: string | null, sourceKey = snapshot.sourceKey): boolean => {
    if (disposed || !world.isInitialized || !entity.isAlive()) return false;
    if (snapshot.parentId === parentId && snapshot.sourceKey === sourceKey) return false;
    snapshot = { ...snapshot, parentId, sourceKey, revision: snapshot.revision + 1 };
    entity.set(AllocationExpansionState, {
      parentId,
      sourceKey,
      revision: snapshot.revision,
    });
    for (const listener of listeners) listener();
    return true;
  };

  return {
    world,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setSource(sourceKey, parentIds) {
      if (disposed || !world.isInitialized) return false;
      validParentIds = new Set(parentIds);
      const parentId =
        snapshot.sourceKey === sourceKey &&
        snapshot.parentId !== null &&
        validParentIds.has(snapshot.parentId)
          ? snapshot.parentId
          : null;
      return publish(parentId, sourceKey);
    },
    expand(parentId) {
      if (!validParentIds.has(parentId)) return false;
      return publish(parentId);
    },
    collapse() {
      return publish(null);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      try {
        if (world.isInitialized && entity.isAlive()) entity.destroy();
      } catch {
        // The selection provider can destroy its world before this adapter cleans up.
      }
    },
  };
}
