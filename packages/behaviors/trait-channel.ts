import { type Entity, type ExtractSchema, type Trait, type TraitRecord, type World } from "koota";

export type SubscriptionOptions = Readonly<{ signal?: AbortSignal }>;
export type TraitSnapshot<T extends Trait> = Readonly<TraitRecord<ExtractSchema<T>>> | undefined;
export type TraitStore<T extends Trait> = Readonly<{
  getSnapshot(): TraitSnapshot<T>;
  subscribe(listener: () => void, options?: SubscriptionOptions): () => void;
}>;

/** Batch notifications, not world mutations. Every subscriber sees a settled transition. */
export function createNotificationBatch() {
  let depth = 0;
  let flushing = false;
  const pending = new Set<() => void>();
  const flush = () => {
    if (depth || flushing) return;
    flushing = true;
    const errors: unknown[] = [];
    try {
      while (pending.size) {
        const wave = [...pending];
        pending.clear();
        for (const notify of wave) {
          try {
            notify();
          } catch (error) {
            errors.push(error);
          }
        }
      }
    } finally {
      flushing = false;
    }
    if (errors.length)
      throw new AggregateError(errors, "Behavior subscription failed after commit.");
  };
  return {
    notify(callback: () => void) {
      pending.add(callback);
      flush();
    },
    batch<T>(operation: () => T): T {
      depth++;
      try {
        return operation();
      } finally {
        depth--;
        flush();
      }
    },
  };
}

/**
 * One Koota subscription per trait, routed by entity identity. Cached immutable
 * shallow snapshots satisfy React's external-store contract. Nested objects must
 * be replaced or explicitly marked changed by their writer; this is not deep cloning.
 */
export function createTraitChannel<T extends Trait>(
  world: World,
  trait: T,
  notifications = createNotificationBatch(),
) {
  let disposed = false;
  const stores = new Map<
    Entity,
    {
      snapshot: TraitSnapshot<T>;
      retired: boolean;
      listeners: Set<() => void>;
      subscriptions: Set<() => void>;
      store: TraitStore<T>;
      notify(): void;
    }
  >();
  const read = (entity: Entity): TraitSnapshot<T> =>
    world.isInitialized && world.has(entity) && entity.has(trait)
      ? Object.freeze(Object.assign({}, entity.get(trait)))
      : undefined;
  const update = (entity: Entity, removed = false) => {
    const entry = stores.get(entity);
    if (!entry || disposed) return;
    entry.snapshot = removed ? undefined : read(entity);
    notifications.notify(entry.notify);
  };
  const unsubscribers = [
    world.onAdd(trait, (entity) => update(entity)),
    world.onChange(trait, (entity) => update(entity)),
    // Koota's onRemove runs before the trait is actually removed.
    world.onRemove(trait, (entity) => update(entity, true)),
  ];
  return {
    observe(entity: Entity): TraitStore<T> {
      const existing = stores.get(entity);
      if (existing) return existing.store;
      const listeners = new Set<() => void>();
      const subscriptions = new Set<() => void>();
      const entry = {
        snapshot: read(entity),
        retired: disposed,
        listeners,
        subscriptions,
        notify() {
          const errors: unknown[] = [];
          for (const listener of [...listeners]) {
            if (!listeners.has(listener)) continue;
            try {
              listener();
            } catch (error) {
              errors.push(error);
            }
          }
          if (errors.length) throw new AggregateError(errors, "Trait subscription failed.");
        },
        store: {
          getSnapshot: () => entry.snapshot,
          subscribe(listener: () => void, options: SubscriptionOptions = {}) {
            if (disposed || entry.retired || options.signal?.aborted) return () => {};
            listeners.add(listener);
            const unsubscribe = () => {
              listeners.delete(listener);
              subscriptions.delete(unsubscribe);
              options.signal?.removeEventListener("abort", unsubscribe);
            };
            subscriptions.add(unsubscribe);
            options.signal?.addEventListener("abort", unsubscribe, { once: true });
            return unsubscribe;
          },
        },
      };
      if (!disposed) stores.set(entity, entry);
      return entry.store;
    },
    forget(entity: Entity) {
      const entry = stores.get(entity);
      if (entry) {
        entry.retired = true;
        for (const unsubscribe of [...entry.subscriptions]) unsubscribe();
      }
      stores.delete(entity);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const unsubscribe of unsubscribers) unsubscribe();
      for (const entry of stores.values()) {
        entry.retired = true;
        for (const unsubscribe of [...entry.subscriptions]) unsubscribe();
      }
      stores.clear();
    },
  };
}

export type TraitChannel<T extends Trait> = ReturnType<typeof createTraitChannel<T>>;
