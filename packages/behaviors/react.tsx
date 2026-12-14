"use client";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { type Trait, type World } from "koota";
import {
  createInteractionScope,
  Inspectable,
  Selectable,
  HighlightTarget,
  TargetPresentation,
  type InteractionScope,
  type SelectionCapability,
  type SelectionTargetBinding,
} from "./selection.ts";
import { type TraitSnapshot, type TraitStore } from "./trait-channel.ts";

type ValueStore<T> = ReturnType<typeof createValueStore<T>>;
const Context = createContext<ValueStore<InteractionScope | null> | null>(null);
const inspectionCapabilities: readonly SelectionCapability[] = [
  Inspectable,
  Selectable,
  HighlightTarget,
];
// Native activation is routed once per scope even when multiple bound views nest.
// This does not stop browser bubbling, cancel a native default, or affect other scopes.
const routedInputs = new WeakMap<Event, Set<number>>();
const moduleRevision = Symbol("behavior-react");
function routeInput(event: SyntheticEvent | undefined, scope: InteractionScope | null) {
  if (!scope) return false;
  if (!event) return true; // Imperative adapters/tests can call a binding directly.
  const owners = routedInputs.get(event.nativeEvent) ?? new Set<number>();
  if (owners.has(scope.entity)) return false;
  owners.add(scope.entity);
  routedInputs.set(event.nativeEvent, owners);
  return true;
}

function createValueStore<T>(initial: T) {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next: T) {
      if (current === next) return;
      current = next;
      for (const listener of listeners) listener();
    },
  };
}
const subscribeEmpty = () => () => {};
const getEmptyScope = () => null;

export function BehaviorScope({
  id,
  world,
  children,
}: {
  id: string;
  world?: World;
  children: ReactNode;
}) {
  const [store] = useState(() => createValueStore<InteractionScope | null>(null));
  useEffect(() => {
    const next = createInteractionScope(id, world);
    store.set(next);
    return () => {
      if (store.getSnapshot() === next) store.set(null);
      next.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- HMR module identity must replace an obsolete world and its trait bindings.
  }, [id, world, store, moduleRevision]);
  return <Context value={store}>{children}</Context>;
}
export const SelectionProvider = BehaviorScope;
export function useBehaviorScope() {
  const store = use(Context);
  return useSyncExternalStore(
    store?.subscribe ?? subscribeEmpty,
    store?.getSnapshot ?? getEmptyScope,
    getEmptyScope,
  );
}

/** Generic schema-preserving React adapter; no selection-specific subscription protocol. */
export function useTraitSnapshot<T extends Trait>(
  store: TraitStore<T> | null,
  serverSnapshot?: TraitSnapshot<T>,
) {
  const subscribe = useCallback(
    (listener: () => void) => store?.subscribe(listener) ?? (() => {}),
    [store],
  );
  const getSnapshot = useCallback(() => store?.getSnapshot(), [store]);
  const getServerSnapshot = useCallback(() => serverSnapshot, [serverSnapshot]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useTargetBehavior(
  id: string,
  capabilities: readonly SelectionCapability[] = inspectionCapabilities,
) {
  const store = use(Context);
  const scope = useSyncExternalStore(
    store?.subscribe ?? subscribeEmpty,
    store?.getSnapshot ?? getEmptyScope,
    getEmptyScope,
  );
  const bindingRef = useRef<SelectionTargetBinding | null>(null);
  const [bindings] = useState(() =>
    createValueStore<TraitStore<typeof TargetPresentation> | null>(null),
  );
  const targetStore = useSyncExternalStore(bindings.subscribe, bindings.getSnapshot, () => null);
  // Trait identity is the composition contract, not the caller's array identity.
  const inspectable = capabilities.includes(Inspectable);
  const selectable = capabilities.includes(Selectable);
  const highlight = capabilities.includes(HighlightTarget);
  useEffect(() => {
    // The provider's passive effect owns scope creation and can replace it
    // during StrictMode/Activity reconnection. A child effect may be replayed
    // with the previous render's context value, so only bind when that value
    // is still the store's current scope. The store update will rerender and
    // retry the effect after the provider reconnects.
    if (!scope || store?.getSnapshot() !== scope) return;
    const traits: SelectionCapability[] = [];
    if (inspectable) traits.push(Inspectable);
    if (selectable) traits.push(Selectable);
    if (highlight) traits.push(HighlightTarget);
    const next = scope.attachTarget(scope.target(id), traits);
    bindingRef.current = next;
    bindings.set(scope.observeTarget(next.target));
    return () => {
      if (bindingRef.current === next) bindingRef.current = null;
      next.dispose();
      bindings.set(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- HMR module identity invalidates old trait bindings even when capabilities match.
  }, [scope, store, id, inspectable, selectable, highlight, bindings, moduleRevision]);
  const state = useTraitSnapshot(targetStore);
  return {
    selected: state?.selected ?? false,
    pinned: state?.pinned ?? false,
    props: {
      // Pointer over/out bubble deepest-first. Enter is synthesized ancestor-first
      // by React, so routing it once would select an outer bound view prematurely.
      onPointerOver: inspectable
        ? (event?: React.PointerEvent) => {
            if (routeInput(event, scope)) bindingRef.current?.inspectable?.events.pointerEnter();
          }
        : undefined,
      onPointerOut: inspectable
        ? (event?: React.PointerEvent) => {
            if (
              event?.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            )
              return;
            if (routeInput(event, scope)) bindingRef.current?.inspectable?.events.pointerLeave();
          }
        : undefined,
      onFocus: inspectable
        ? (event?: React.FocusEvent) => {
            if (routeInput(event, scope)) bindingRef.current?.inspectable?.events.focus();
          }
        : undefined,
      onBlur: inspectable ? () => bindingRef.current?.inspectable?.events.blur() : undefined,
      onClick: selectable
        ? (event?: React.MouseEvent) => {
            if (routeInput(event, scope)) bindingRef.current?.selectable?.events.activate();
          }
        : undefined,
      onKeyDown: selectable
        ? (event: React.KeyboardEvent) => {
            if (event.key === "Escape" && routeInput(event, scope))
              bindingRef.current?.selectable?.events.keyDown(event.key);
          }
        : undefined,
    },
  };
}
export function useInspection(id: string) {
  return useTargetBehavior(id);
}
export function useSelection() {
  const scope = useBehaviorScope();
  const subscribe = useCallback(
    (listener: () => void) => scope?.subscribe(listener) ?? (() => {}),
    [scope],
  );
  const getSnapshot = useCallback(() => scope?.getSnapshot(), [scope]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => undefined);
  return {
    world: scope?.world ?? null,
    selectedId: snapshot?.selectedId,
    pinnedId: snapshot?.pinnedId,
    clear: () => scope?.clear(),
    hover: (id: string | null) => scope?.hover(id),
    focus: (id: string | null) => scope?.focus(id),
    pin: (id: string | null) => scope?.pin(id),
  };
}
