import type { Trait } from "koota";
import { Inspectable, Selectable, type SelectionTargetBinding } from "./selection.ts";
import type { Composition } from "./composition.ts";

export type CollectionView<K extends string> = Readonly<{
  selectedId: K | null;
  pinnedId: K | null;
  inspect(id: K | null): void;
  focus(id: K | null): void;
  select(id: K): void;
  clear(): void;
}>;
export type Collection<P, K extends string> = Readonly<{
  traits: readonly Trait[];
  keys(props: P): readonly K[];
}>;

/** Declares logical items for geometry-driven views; never creates hidden DOM nodes. */
export function collection<P, K extends string>(spec: Collection<P, K>): Collection<P, K> {
  return Object.freeze({ ...spec, traits: Object.freeze([...spec.traits]) });
}

/** Effect-owned lease. The composition, not the view, owns logical entity state. */
export function bindCollection<K extends string>(
  owner: Composition,
  traits: readonly Trait[],
  initial: readonly K[],
) {
  const keys = new Map<string, K>();
  const bindings = new Map<K, SelectionTargetBinding>();
  let disposed = false;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const notify of listeners) notify();
  };
  let snapshot: CollectionView<K>;
  const assertKey = (id: K) => {
    if (!keys.has(id)) throw new Error("Collection input requires one of its declared keys.");
  };
  const inspect = (id: K | null) => {
    if (disposed) return;
    if (!traits.includes(Inspectable)) throw new Error("Inspection requires Inspectable.");
    if (id !== null) assertKey(id);
    owner.transact(() => {
      owner.scope.focus(null);
      owner.scope.hover(id);
    });
  };
  const focus = (id: K | null) => {
    if (disposed) return;
    if (!traits.includes(Inspectable)) throw new Error("Focus requires Inspectable.");
    if (id !== null) assertKey(id);
    owner.transact(() => {
      if (id !== null) {
        owner.scope.pin(null);
        owner.scope.hover(null);
      }
      owner.scope.focus(id);
    });
  };
  const select = (id: K) => {
    if (disposed) return;
    if (!traits.includes(Selectable)) throw new Error("Selection requires Selectable.");
    assertKey(id);
    owner.scope.pin(id);
  };
  const clear = () => {
    if (!disposed) owner.scope.clear();
  };
  const read = (): CollectionView<K> => {
    const state = owner.scope.getSnapshot();
    const selectedId = state.selectedId === null ? null : (keys.get(state.selectedId) ?? null);
    const pinnedId = state.pinnedId === null ? null : (keys.get(state.pinnedId) ?? null);
    if (!snapshot || snapshot.selectedId !== selectedId || snapshot.pinnedId !== pinnedId)
      snapshot = Object.freeze({ selectedId, pinnedId, inspect, focus, select, clear });
    return snapshot;
  };
  const reconcile = (next: readonly K[]) => {
    if (disposed) return;
    if (next.some((id) => !id) || new Set(next).size !== next.length)
      throw new Error("Collection keys must be non-empty and unique.");
    const previous = read();
    const nextKeys = new Set(next);
    owner.transact(() => {
      for (const [id, binding] of bindings) {
        if (nextKeys.has(id)) continue;
        keys.delete(id);
        binding.dispose();
        bindings.delete(id);
        owner.retire(id);
      }
      for (const id of next) {
        keys.set(id, id);
        if (!bindings.has(id)) bindings.set(id, owner.bind(owner.entity(id, traits), traits));
      }
    });
    if (read() !== previous) emit();
  };
  reconcile(initial);
  return {
    read,
    reconcile,
    subscribe(notify: () => void) {
      let previous = read();
      const changed = () => {
        const next = read();
        if (next === previous) return;
        previous = next;
        notify();
      };
      listeners.add(changed);
      const stop = owner.scope.subscribe(changed);
      return () => {
        listeners.delete(changed);
        stop();
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const binding of bindings.values()) binding.dispose();
      bindings.clear();
      keys.clear();
    },
  };
}
