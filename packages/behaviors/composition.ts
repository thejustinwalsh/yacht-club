import {
  trait,
  type Entity,
  type Trait,
  type TraitRecord,
  type ExtractSchema,
  type InstancesFromParameters,
  type World,
} from "koota";
import { createInteractionScope, InScope, TargetPresentation } from "./selection.ts";

const Affected = trait();

export type Data<T extends Trait> = Readonly<TraitRecord<ExtractSchema<T>>>;
export type Command = Readonly<{
  trait: Trait;
  owner: object;
  run(entity: Entity): void;
}>;
type ReadonlyRecords<R extends readonly unknown[]> = { readonly [K in keyof R]: Readonly<R[K]> };
export type QueryData<Q extends Trait[]> = ReadonlyRecords<InstancesFromParameters<Q>>;

export type Commands<R> = { readonly [K in keyof R]: Command };

/** One action family owns writes to one canonical trait. No event objects in reducers. */
export function actions<
  T extends Trait,
  R extends Record<string, (value: Data<T>) => TraitRecord<ExtractSchema<T>>>,
>(state: T, reducers: R): Commands<R> {
  const owner = {};
  const entries = Object.entries(reducers).map(([name, reduce]) => [
    name,
    {
      trait: state,
      owner,
      run(entity: Entity) {
        const value = entity.get(state);
        if (!value) throw new Error(`Action ${name} requires its declared trait.`);
        entity.set(state, reduce(Object.freeze({ ...value })));
      },
    },
  ]);
  // Object.entries erases keys. Values are built above from the same reducer keys.
  return Object.freeze(Object.fromEntries(entries)) as Commands<R>;
}

export type Behavior = Readonly<{
  query: readonly Trait[];
  writes: Trait;
  run(world: World, owner: Entity, affected: Trait): void;
}>;

/** Koota supplies the query tuple types; the output trait supplies the result type. */
export function behavior<const Q extends Trait[], T extends Trait>(spec: {
  query: Q;
  writes: T;
  derive(values: QueryData<Q>): TraitRecord<ExtractSchema<T>>;
}): Behavior {
  Object.freeze(spec);
  Object.freeze(spec.query);
  if (spec.query.includes(spec.writes))
    throw new Error("A derived behavior cannot read its own output.");
  if (new Set(spec.query).size !== spec.query.length)
    throw new Error("A behavior query cannot repeat a trait identity.");
  return Object.freeze({
    query: Object.freeze([...spec.query]),
    writes: spec.writes,
    run(world: World, owner: Entity, affected: Trait) {
      world
        .query(InScope(owner), affected, ...spec.query)
        .select(...spec.query)
        .readEach((values, entity) => {
          // Array.map loses tuple positions; this mapping preserves every input position.
          const records = values.map((value) => Object.freeze({ ...value })) as QueryData<Q>;
          const next = spec.derive(records);
          const current = entity.get(spec.writes);
          if (!entity.has(spec.writes)) {
            entity.add(spec.writes(next));
          } else if (
            !current ||
            Object.keys(next).some(
              (key) => !Object.is(Reflect.get(current, key), Reflect.get(next, key)),
            )
          )
            entity.set(spec.writes, next);
        });
    },
  });
}

export type Recipe = Readonly<{
  traits: readonly Trait[];
  commands: readonly Command[];
  behaviors: readonly Behavior[];
}>;
// Both live reads and captured views use a cache keyed by exact canonical identity.
function readRecord<T extends Trait>(
  records: ReadonlyMap<Trait, unknown> | undefined,
  state: T,
): Data<T> | undefined {
  return records?.get(state) as Data<T> | undefined;
}

export type Snapshot = Readonly<{ read<T extends Trait>(state: T): Data<T> | undefined }>;

type Listener = { traits: ReadonlySet<Trait>; notify(): void };

/** Scope-local composition. Native selection remains owned by the existing kernel. */
export function createComposition(recipe: Recipe, label = "composition", world?: World) {
  const scope = createInteractionScope(label, world);
  const traits = [...new Set([...recipe.traits, ...recipe.behaviors.map((item) => item.writes)])];
  const writers = new Map<Trait, object>([[TargetPresentation, scope]]);
  const producers = new Map<Trait, Behavior>();
  const ordered: Behavior[] = [];
  const visiting = new Set<Behavior>();
  const visited = new Set<Behavior>();
  const changes = new Map<Entity, Set<Trait>>();
  const versions = new Map<Entity, Map<Trait, number>>();
  const listeners = new Map<Entity, Set<Listener>>();
  const snapshots = new Map<Entity, Map<Trait, unknown>>();
  const commands: (() => void)[] = [];
  const bindings = new Map<Entity, number>();
  const retiring = new Map<Entity, string>();
  let depth = 0;
  let settling = false;
  let disposed = false;
  const ownWriter = (state: Trait, owner: object) => {
    const existing = writers.get(state);
    if (existing && existing !== owner)
      throw new Error("Two behaviors claim the same trait writer.");
    writers.set(state, owner);
  };
  const order = (item: Behavior) => {
    if (visited.has(item)) return;
    if (visiting.has(item)) throw new Error("Derived behavior dependency cycle.");
    visiting.add(item);
    for (const state of item.query) {
      const producer = producers.get(state);
      if (producer) order(producer);
    }
    visiting.delete(item);
    visited.add(item);
    ordered.push(item);
  };
  try {
    for (const command of recipe.commands) {
      if (!traits.includes(command.trait))
        throw new Error("An action needs its trait in the component schema.");
      ownWriter(command.trait, command.owner);
    }
    for (const item of new Set(recipe.behaviors)) {
      if (item.query.some((state) => !traits.includes(state)))
        throw new Error("Behavior query requires a trait absent from this composition.");
      ownWriter(item.writes, item);
      producers.set(item.writes, item);
    }
    for (const item of producers.values()) order(item);
  } catch (error) {
    scope.dispose();
    throw error;
  }
  const mark = (entity: Entity, state: Trait) => {
    if (disposed || !entity.has(InScope(scope.entity))) return;
    const pending = changes.get(entity) ?? new Set<Trait>();
    pending.add(state);
    changes.set(entity, pending);
  };
  const subscriptions = traits.flatMap((state) => [
    scope.world.onAdd(state, (entity) => mark(entity, state)),
    scope.world.onChange(state, (entity) => mark(entity, state)),
    scope.world.onRemove(state, (entity) => mark(entity, state)),
  ]);
  const settle = () => {
    if (disposed || !scope.world.isInitialized || depth || settling) return;
    settling = true;
    try {
      // Acyclic declared dependencies: producers run before consumers.
      const affected = [...changes.keys()].filter((entity) => entity.isAlive());
      for (const entity of affected) entity.add(Affected);
      try {
        for (const item of ordered) item.run(scope.world, scope.entity, Affected);
      } finally {
        for (const entity of affected) if (entity.isAlive()) entity.remove(Affected);
      }
      const pending = [...changes];
      changes.clear();
      const notifications = new Set<() => void>();
      for (const [entity, changed] of pending) {
        const records = snapshots.get(entity) ?? new Map<Trait, unknown>();
        const counters = versions.get(entity) ?? new Map<Trait, number>();
        for (const state of changed) {
          const record = entity.isAlive() ? entity.get(state) : undefined;
          records.set(state, record === undefined ? undefined : Object.freeze({ ...record }));
          counters.set(state, (counters.get(state) ?? 0) + 1);
        }
        snapshots.set(entity, records);
        versions.set(entity, counters);
        for (const listener of listeners.get(entity) ?? [])
          if ([...changed].some((state) => listener.traits.has(state)))
            notifications.add(listener.notify);
      }
      const errors: unknown[] = [];
      for (const notify of notifications) {
        try {
          notify();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length)
        throw new AggregateError(errors, "Composition subscribers failed after commit.");
    } finally {
      settling = false;
      while (commands.length && !disposed) commands.shift()?.();
    }
  };
  const transact = <R>(run: () => R) => {
    if (disposed) throw new Error("Composition has been disposed.");
    if (settling) throw new Error("Use a declared action during subscriber notification.");
    depth++;
    try {
      return run();
    } finally {
      depth--;
      settle();
    }
  };
  const stopSelection = scope.addSystem(() => settle());
  const assertOwned = (entity: Entity) => {
    if (
      disposed ||
      !scope.world.isInitialized ||
      !entity.isAlive() ||
      !entity.has(InScope(scope.entity))
    )
      throw new Error("Entity belongs to a different or disposed composition.");
  };
  const release = (id: string) => {
    const entity = scope.target(id);
    assertOwned(entity);
    transact(() => scope.releaseTarget(id));
    snapshots.delete(entity);
    versions.delete(entity);
    listeners.delete(entity);
    bindings.delete(entity);
    retiring.delete(entity);
  };
  return {
    scope,
    recipe,
    entity(id: string, states: readonly Trait[] = traits) {
      if (states.some((state) => !traits.includes(state)))
        throw new Error("Entity schema includes an undeclared trait.");
      return transact(() => {
        const entity = scope.target(id);
        retiring.delete(entity);
        for (const state of states) {
          if (!entity.has(state)) entity.add(state);
        }
        return entity;
      });
    },
    bind(entity: Entity, states: readonly Trait[]) {
      assertOwned(entity);
      const binding = transact(() => scope.attachTarget(entity, states));
      bindings.set(entity, (bindings.get(entity) ?? 0) + 1);
      let attached = true;
      return {
        ...binding,
        dispose() {
          if (!attached) return;
          attached = false;
          const count = (bindings.get(entity) ?? 1) - 1;
          if (count) bindings.set(entity, count);
          else bindings.delete(entity);
          if (disposed || !scope.world.isInitialized) binding.dispose();
          else transact(() => binding.dispose());
          const id = retiring.get(entity);
          if (!count && id !== undefined && !disposed) {
            retiring.delete(entity);
            release(id);
          }
        },
      };
    },
    transact,
    send(entity: Entity, command: Command) {
      assertOwned(entity);
      if (!recipe.commands.includes(command))
        throw new Error("Action is not declared by this composition.");
      const apply = () => transact(() => command.run(entity));
      if (settling) commands.push(apply);
      else apply();
    },
    read<T extends Trait>(entity: Entity, state: T): Data<T> | undefined {
      assertOwned(entity);
      if (!traits.includes(state)) throw new Error("Undeclared trait read.");
      return readRecord(snapshots.get(entity), state);
    },
    observe(entity: Entity, states: readonly Trait[]) {
      assertOwned(entity);
      let revision = -1;
      let current: Snapshot | undefined;
      const runtime = this;
      return {
        subscribe(notify: () => void) {
          return runtime.subscribe(entity, states, notify);
        },
        getSnapshot() {
          if (disposed || !scope.world.isInitialized || !entity.isAlive()) return undefined;
          const next = runtime.version(entity, states);
          if (next !== revision) {
            current = runtime.snapshot(entity, states);
            revision = next;
          }
          return current;
        },
      };
    },
    snapshot(entity: Entity, states: readonly Trait[]) {
      assertOwned(entity);
      const records = new Map<Trait, unknown>();
      for (const state of states) {
        if (!traits.includes(state)) throw new Error("Undeclared trait read.");
        records.set(state, snapshots.get(entity)?.get(state));
      }
      return Object.freeze({
        read<T extends Trait>(state: T): Data<T> | undefined {
          if (!records.has(state)) throw new Error("Undeclared snapshot trait read.");
          return readRecord(records, state);
        },
      });
    },
    version(entity: Entity, states: readonly Trait[]) {
      return states.reduce((total, state) => total + (versions.get(entity)?.get(state) ?? 0), 0);
    },
    subscribe(entity: Entity, states: readonly Trait[], notify: () => void) {
      assertOwned(entity);
      const active = listeners.get(entity) ?? new Set<Listener>();
      const listener = { traits: new Set(states), notify };
      active.add(listener);
      listeners.set(entity, active);
      return () => {
        active.delete(listener);
        if (!active.size) listeners.delete(entity);
      };
    },
    retire(id: string) {
      const entity = scope.target(id);
      if (bindings.get(entity)) retiring.set(entity, id);
      else release(id);
    },
    release,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopSelection();
      for (const stop of subscriptions) stop();
      listeners.clear();
      snapshots.clear();
      versions.clear();
      changes.clear();
      commands.length = 0;
      bindings.clear();
      retiring.clear();
      scope.dispose();
    },
  };
}
export type Composition = ReturnType<typeof createComposition>;
