"use client";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
  type HTMLAttributes,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { type Entity, type Trait } from "koota";
import {
  Inspectable,
  Selectable,
  TargetPresentation,
  type SelectionTargetBinding,
} from "./selection.ts";
import {
  createComposition,
  type Behavior,
  type Command,
  type Composition,
  type Data,
  type Recipe,
} from "./composition.ts";
import {
  assertInputSlots,
  resolveInputs,
  type Input,
  type InputSchema,
} from "./composition-inputs.ts";
import { bindCollection, type Collection, type CollectionView } from "./composition-collection.ts";
export { collection, type CollectionView } from "./composition-collection.ts";
export { input, type Input, type InputSchema } from "./composition-inputs.ts";

type Collections = Record<string, Collection<never, string>>;
type CollectionViews<C extends Collections> = {
  readonly [K in keyof C]: C[K] extends Collection<never, infer Key> ? CollectionView<Key> : never;
};

const Owner = createContext<Composition | null | undefined>(undefined);
const OwnerInputs = createContext<Readonly<Record<string, unknown>>>({});

type InputValue<T> = T extends Input<infer V, boolean> ? V : never;
type InputValues<I extends InputSchema> = {
  readonly [K in keyof I as I[K] extends Input<unknown, true> ? never : K]: InputValue<I[K]>;
} & {
  readonly [K in keyof I as I[K] extends Input<unknown, true> ? K : never]?: InputValue<I[K]>;
};
type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
  value: infer I,
) => void
  ? I
  : never;
// A render may declare an identity before its effect creates the ECS resource.
// This keeps IDs/ARIA relationships available during SSR without render writes.
type Identity = { id: string; entity?: Entity; group: string; owner: Composition | null };
const IdentityContext = createContext<Identity | null | undefined>(undefined);
const routed = new WeakMap<Event, Set<Composition>>();
const emptySubscribe = () => () => {};
const emptySnapshot = () => undefined;

function valueStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    set(next: T) {
      if (next === value) return;
      value = next;
      for (const notify of listeners) notify();
    },
  };
}
// Pure adapter store; cached snapshots never expose mutable ECS backing records.
function collectionStore<L extends Collections>(
  entries: readonly (readonly [string, Collection<never, string>])[],
) {
  type Lease = ReturnType<typeof bindCollection>;
  let leases: readonly Lease[] = [];
  let source: readonly CollectionView<string>[] = [];
  let value: CollectionViews<L> | null = null;
  let stops: (() => void)[] = [];
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const notify of listeners) notify();
  };
  return {
    get() {
      if (leases.length !== entries.length) return null;
      const next = leases.map((lease) => lease.read());
      if (value === null || next.some((item, index) => item !== source[index])) {
        source = next;
        // Values and mapped names come from this exact declaration, not user input.
        value = Object.freeze(
          Object.fromEntries(entries.map(([name], index) => [name, next[index]])),
        ) as CollectionViews<L>;
      }
      return value;
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    set(next: readonly Lease[]) {
      for (const stop of stops) stop();
      leases = next;
      source = [];
      value = null;
      stops = leases.map((lease) => lease.subscribe(emit));
      emit();
    },
    reconcile(keys: readonly (readonly string[])[]) {
      leases.forEach((lease, index) => lease.reconcile(keys[index]!));
    },
  };
}
function route(event: SyntheticEvent, owner: Composition) {
  if (event.defaultPrevented) return false;
  const seen = routed.get(event.nativeEvent) ?? new Set<Composition>();
  if (seen.has(owner)) return false;
  seen.add(owner);
  routed.set(event.nativeEvent, seen);
  return true;
}
const RendererProps: unique symbol = Symbol("composition.renderer-props");
type Definition = {
  readonly recipe: Recipe;
  readonly traits: readonly Trait[];
  readonly inputs: InputSchema;
  readonly [RendererProps]: unknown;
  readonly Bound: (props: never) => ReactNode;
};
type Components = Record<string, Definition>;
type Bound<C extends Components> = { readonly [K in keyof C]: C[K]["Bound"] };
type SchemaUnion<D> = D extends { readonly inputs: infer I extends InputSchema } ? I : {};
type ComponentInputs<C extends Components> = InputValues<SchemaUnion<C[keyof C]>>;
type SharedInputs<C extends Components> = UnionToIntersection<ComponentInputs<C>>;
type RendererPropsOf<D> = D extends { readonly [RendererProps]: infer P } ? P : never;
type SchemaIssues<D> = D extends { readonly inputs: infer I extends InputSchema }
  ? RendererPropsOf<D> extends infer P
    ? {
        [K in keyof I]: K extends "id" | "children"
          ? K
          : K extends keyof P
            ? I[K] extends Input<infer V, true>
              ? V | undefined extends P[K]
                ? never
                : K
              : InputValue<I[K]> extends P[K]
                ? never
                : K
            : K;
      }[keyof I]
    : never
  : never;
type SchemaUnionValues<C extends Components, K extends PropertyKey> =
  SchemaUnion<C[keyof C]> extends infer I
    ? I extends InputSchema
      ? K extends keyof I
        ? InputValue<I[K]>
        : never
      : never
    : never;
type ConflictingInputKeys<C extends Components> = {
  [K in keyof SharedInputs<C>]-?: [SchemaUnionValues<C, K>] extends [Required<SharedInputs<C>>[K]]
    ? never
    : K;
}[keyof SharedInputs<C>];
type InvalidCompositionSchema<C extends Components> =
  | (C[keyof C] extends infer D ? (D extends unknown ? SchemaIssues<D> : never) : never)
  | ConflictingInputKeys<C>;
declare const compositionSchemaError: unique symbol;
type ValidCompositionSchema<C extends Components> = [InvalidCompositionSchema<C>] extends [never]
  ? unknown
  : { readonly [compositionSchemaError]: InvalidCompositionSchema<C> };
type OwnerProps<C extends Components> = keyof SharedInputs<C> extends never
  ? { children?: ReactNode }
  : SharedInputs<C> & { children?: ReactNode };
type InputKeys<I extends InputSchema> = keyof I;
type SharedChildProps<P, I extends InputSchema> = Omit<P, InputKeys<I>> &
  Partial<Pick<P, Extract<keyof P, InputKeys<I>>>> & { id?: string };
type OptionalStandaloneInputs<I extends InputSchema> = keyof I extends never
  ? { id: string }
  : { id: string } & InputValues<I>;
export type View<T extends Trait> = Readonly<{
  /** Stable logical ID within this owner. Components may bind other IDs explicitly. */
  id: string;
  read<S extends T>(state: S): Data<S> | undefined;
  bind: HTMLAttributes<HTMLElement>;
}>;

function merge(
  own: readonly Trait[],
  components: Components,
  behaviors: readonly Behavior[],
  command?: Command,
  collections: Collections = {},
): Recipe {
  const dependencies = Object.values(components).map((item) => item.recipe);
  return Object.freeze({
    traits: Object.freeze([
      ...new Set([
        ...own,
        ...Object.values(collections).flatMap((item) => item.traits),
        ...dependencies.flatMap((item) => item.traits),
        ...behaviors.map((item) => item.writes),
      ]),
    ]),
    commands: Object.freeze([
      ...new Set([...dependencies.flatMap((item) => item.commands), ...(command ? [command] : [])]),
    ]),
    behaviors: Object.freeze([
      ...new Set([...dependencies.flatMap((item) => item.behaviors), ...behaviors]),
    ]),
  });
}

/** Components declare traits. Rendering consumes read-only records and owned input bindings. */
export function component<
  const T extends readonly Trait[],
  const I extends InputSchema = {},
  const C extends Components = {},
  P = {},
  const L extends Collections = {},
>(spec: {
  traits: T;
  components?: C;
  collections?: L & { [K in keyof L]: Collection<P, string> };
  inputs?: I;
  behaviors?: readonly Behavior[];
  activate?: Command;
  panel?: string;
  controls?: string;
  attributes?: (view: Pick<View<T[number]>, "read">) => HTMLAttributes<HTMLElement>;
  render(props: P, view: View<T[number]> & Bound<C> & CollectionViews<L>): ReactNode;
}) {
  Object.freeze(spec);
  Object.freeze(spec.traits);
  const components: Components = Object.freeze(spec.components ?? {});
  const collections: Record<string, Collection<P, string>> = spec.collections ?? {};
  const inputs = Object.freeze(spec.inputs ?? {}) as I;
  const recipe = merge(spec.traits, components, spec.behaviors ?? [], spec.activate, collections);
  // Runtime values and the mapped type use the exact same declaration keys.
  const bound = Object.freeze(
    Object.fromEntries(Object.entries(components).map(([name, item]) => [name, item.Bound])),
  ) as Bound<C>;
  const collectionEntries = Object.entries(collections);
  function CollectionContent({
    props,
    children,
  }: {
    props: P;
    children(views: CollectionViews<L>): ReactNode;
  }) {
    const owner = use(Owner);
    const keys = collectionEntries.map(([, item]) => item.keys(props));
    const [store] = useState(() => collectionStore<L>(collectionEntries));
    useEffect(() => {
      if (!owner) return;
      const leases = collectionEntries.map(([, item]) =>
        bindCollection<string>(owner, item.traits, []),
      );
      store.set(leases);
      return () => {
        store.set([]);
        for (const lease of leases) lease.dispose();
      };
    }, [owner, store]);
    useEffect(() => {
      store.reconcile(keys);
    }, [owner, store, keys]);
    const views = useSyncExternalStore(store.subscribe, store.get, () => null);
    return views === null ? null : children(views);
  }
  function ViewComponent({
    data: props,
    identityId: id,
    standaloneInputs,
  }: {
    data: P;
    identityId?: string;
    standaloneInputs?: InputValues<I>;
  }) {
    const owner = use(Owner);
    const ownerInputs = use(OwnerInputs);
    const parent = use(IdentityContext);
    const ownGroup = useId();
    if (owner === undefined) throw new Error("A behavior component needs its composition owner.");
    if (id === "") throw new Error("A behavior component needs a non-empty stable id.");
    if (parent?.owner && owner && parent.owner !== owner)
      throw new Error("A bound component cannot inherit a foreign composition identity.");
    const inherited = id === undefined ? parent : null;
    const group = inherited?.group ?? ownGroup;
    const logicalId = id ?? inherited?.id ?? ownGroup;
    const [store] = useState(() =>
      valueStore<{
        identity: Identity;
        binding: SelectionTargetBinding;
        reader: ReturnType<Composition["observe"]>;
      } | null>(null),
    );
    useEffect(() => {
      if (!owner) return;
      // Recipes register the available schemas/systems, not the shape of every
      // entity. Mounted components contribute only their own canonical traits.
      const entity = owner.entity(logicalId, spec.traits);
      const identity = { id: logicalId, entity, group, owner };
      const binding = owner.bind(entity, spec.traits);
      const next = { identity, binding, reader: owner.observe(entity, spec.traits) };
      store.set(next);
      return () => {
        if (store.get() === next) store.set(null);
        binding.dispose();
      };
    }, [owner, logicalId, group, store]);
    const mounted = useSyncExternalStore(store.subscribe, store.get, () => null);
    const current =
      mounted?.identity.id === logicalId && mounted.identity.owner === owner ? mounted : null;
    const identity = current?.identity ?? inherited ?? { id: logicalId, group, owner };
    const subscribe = useCallback(
      (notify: () => void) => (current ? current.reader.subscribe(notify) : emptySubscribe()),
      [current],
    );
    const getSnapshot = useCallback(() => current?.reader.getSnapshot(), [current]);
    // The subscribed immutable snapshot itself is the render dependency. Never
    // discard its revision and then read through a stable mutable owner.
    const snapshot = useSyncExternalStore(subscribe, getSnapshot, emptySnapshot);
    const read = <S extends T[number]>(state: S): Data<S> | undefined => {
      if (!spec.traits.includes(state))
        throw new Error("Component tried to read an undeclared trait.");
      return snapshot?.read(state);
    };
    const emit = (
      event: SyntheticEvent,
      handler: string,
      input: (binding: SelectionTargetBinding) => void,
    ) => {
      // Call the supplied handler first, then respect native cancellation. No stopPropagation.
      const caller = props && Reflect.get(Object(props), handler);
      if (typeof caller === "function") caller(event);
      if (!owner || !current || !route(event, owner)) return;
      owner.transact(() => input(current.binding));
    };
    const inspectable = spec.traits.includes(Inspectable);
    const selectable = spec.traits.includes(Selectable);
    const presentation = selectable ? snapshot?.read(TargetPresentation) : undefined;
    const panelId = (slot: string) => (identity ? `${identity.group}-${slot}` : `${group}-${slot}`);
    const bind: HTMLAttributes<HTMLElement> = {
      ...spec.attributes?.({ read }),
      ...(spec.panel ? { id: panelId(spec.panel) } : {}),
      ...(spec.controls ? { "aria-controls": panelId(spec.controls) } : {}),
      ...(selectable ? { "aria-pressed": presentation?.pinned ?? false } : {}),
      onClick:
        spec.activate || selectable
          ? (event) =>
              emit(event, "onClick", (binding) => {
                if (spec.activate && owner) owner.send(binding.target, spec.activate);
                else binding.selectable?.events.activate();
              })
          : undefined,
      onPointerOver: inspectable
        ? (event) =>
            emit(event, "onPointerOver", (binding) => binding.inspectable?.events.pointerEnter())
        : undefined,
      onPointerOut: inspectable
        ? (event) => {
            if (
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            )
              return;
            emit(event, "onPointerOut", (binding) => binding.inspectable?.events.pointerLeave());
          }
        : undefined,
      onFocus: inspectable
        ? (event) => emit(event, "onFocus", (binding) => binding.inspectable?.events.focus())
        : undefined,
      onBlur: inspectable
        ? (event) => emit(event, "onBlur", (binding) => binding.inspectable?.events.blur())
        : undefined,
      onKeyDown: selectable
        ? (event) => {
            if (event.key === "Escape")
              emit(event, "onKeyDown", (binding) => binding.selectable?.events.keyDown(event.key));
          }
        : undefined,
    };
    const view = Object.assign({}, bound, { id: identity.id, read, bind });
    const renderProps = resolveInputs(inputs, ownerInputs, {
      ...(standaloneInputs ?? {}),
      ...(props as Record<string, unknown>),
    }) as P;
    const render = spec.render;
    return (
      <IdentityContext value={identity}>
        {Object.keys(collections).length ? (
          <CollectionContent props={renderProps}>
            {(collections) => render(renderProps, Object.assign({}, view, collections))}
          </CollectionContent>
        ) : (
          render(renderProps, Object.assign({}, view, {} as CollectionViews<L>))
        )}
      </IdentityContext>
    );
  }
  function Public(props: P & OptionalStandaloneInputs<I>) {
    const { id, ...rest } = props;
    const standaloneInputs: Record<string, unknown> = {};
    for (const key of Object.keys(inputs)) {
      if (Object.hasOwn(rest, key)) standaloneInputs[key] = Reflect.get(rest, key);
    }
    return (
      <ViewComponent
        data={rest as P}
        identityId={id}
        standaloneInputs={standaloneInputs as InputValues<I>}
      />
    );
  }
  function Part(props: SharedChildProps<P, I>) {
    const { id, ...rest } = props;
    return <ViewComponent data={rest as P} identityId={id} />;
  }
  return Object.assign(Public, {
    recipe,
    traits: recipe.traits,
    inputs,
    [RendererProps]: null as unknown as P,
    Bound: Part,
  });
}

/** Declaration keys become components; JSX remains ordinary composition. */
export function compose<const C extends Components>(
  spec: {
    components: C;
    behaviors?: readonly Behavior[];
    render?(props: SharedInputs<C>, components: Bound<C>): ReactNode;
  } & ValidCompositionSchema<C>,
) {
  assertInputSlots(Object.values(spec.components).map((item) => item.inputs));
  const recipe = merge([], spec.components, spec.behaviors ?? []);
  const bound = Object.freeze(
    Object.fromEntries(Object.entries(spec.components).map(([name, item]) => [name, item.Bound])),
  ) as Bound<C>;
  function CompositionOwner(props: OwnerProps<C>) {
    const label = useId();
    const [store] = useState(() => valueStore<Composition | null>(null));
    useEffect(() => {
      const owner = createComposition(recipe, label);
      store.set(owner);
      return () => {
        if (store.get() === owner) store.set(null);
        owner.dispose();
      };
    }, [label, store]);
    const owner = useSyncExternalStore(store.subscribe, store.get, () => null);
    const { children, ...inputs } = props;
    const arranged =
      children !== undefined ? children : (spec.render?.(inputs as SharedInputs<C>, bound) ?? null);
    return (
      <Owner value={owner}>
        <OwnerInputs value={inputs}>
          <IdentityContext value={undefined}>{arranged}</IdentityContext>
        </OwnerInputs>
      </Owner>
    );
  }
  return Object.assign(CompositionOwner, bound);
}
