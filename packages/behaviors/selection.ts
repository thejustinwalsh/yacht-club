import { createWorld, type ConfigurableTrait, type Entity, type Trait, type World } from "koota";
import {
  HighlightTarget,
  InScope,
  Inspectable,
  InteractionEvent,
  Represents,
  Selectable,
  Selected,
  SelectionScope,
  SelectionState,
  SelectionTarget,
  TargetPresentation,
  type CommittedInteraction,
  type SelectionCapability,
  type SelectionSource,
} from "./schema.ts";
import {
  createNotificationBatch,
  createTraitChannel,
  type SubscriptionOptions,
  type TraitChannel,
  type TraitStore,
} from "./trait-channel.ts";
export * from "./schema.ts";

export type SelectionSnapshot = Readonly<{
  scopeId: string;
  hoveredId: string | null;
  focusedId: string | null;
  pinnedId: string | null;
  selectedId: string | null;
  source: SelectionSource;
  revision: number;
}>;
export type InspectableBinding = Readonly<{
  events: Readonly<{
    pointerEnter(): void;
    pointerLeave(): void;
    focus(): void;
    blur(): void;
  }>;
}>;
export type SelectableBinding = Readonly<{
  events: Readonly<{
    activate(): void;
    keyDown(key: string): void;
  }>;
}>;
export type HighlightTargetBinding = Readonly<{
  isHighlighted(): boolean;
  selection(): SelectionSnapshot;
}>;
export type SelectionTargetBinding = Readonly<{
  targetId: string;
  entity: Entity;
  target: Entity;
  inspectable?: InspectableBinding;
  selectable?: SelectableBinding;
  highlightTarget?: HighlightTargetBinding;
  dispose(): void;
}>;
export type SelectionCommand =
  | Readonly<{
      type: "hover" | "focus" | "pin";
      target: Entity | null;
      /** A representation makes capability and stale-exit checks explicit. */
      representation?: Entity;
    }>
  | Readonly<{ type: "clear" }>;
export type BehaviorSystem = (event: CommittedInteraction, scope: InteractionScope) => void;

export type InteractionScope = Readonly<{
  world: World;
  entity: Entity;
  /** Stable logical entities outlive individual mounted representations. */
  target(id: string): Entity;
  createChannel<T extends Trait>(trait: T): TraitChannel<T>;
  releaseTarget(id: string): void;
  dispatch(command: SelectionCommand): void;
  addSystem(system: BehaviorSystem, options?: SubscriptionOptions): () => void;
  subscribeEvent(
    listener: (event: CommittedInteraction) => void,
    options?: SubscriptionOptions,
  ): () => void;
  getSnapshot(): SelectionSnapshot;
  subscribe(listener: () => void, options?: SubscriptionOptions): () => void;
  subscribeTarget(id: string, listener: () => void, options?: SubscriptionOptions): () => void;
  getTargetState(id: string): number;
  observeTarget(target: Entity): TraitStore<typeof TargetPresentation>;
  hover(id: string | null): void;
  focus(id: string | null): void;
  pin(id: string | null): void;
  clear(): void;
  attach(id: string, capabilities: readonly SelectionCapability[]): SelectionTargetBinding;
  attachTarget(target: Entity, traits: readonly ConfigurableTrait[]): SelectionTargetBinding;
  dispose(): void;
}>;

/** Compatibility name for existing application imports. Prefer InteractionScope. */
export type AllocationSelectionScope = InteractionScope;

/**
 * Opinionated directed inputs, pin > focus > hover, committed subscriptions,
 * FIFO reentrant commands, and explicit ownership. No DOM event propagation.
 * `retainTargets` is for virtualized views; the legacy adapter releases the last binding.
 */
export function createAllocationSelectionScope(
  scopeId: string,
  sharedWorld?: World,
  options: Readonly<{ retainTargets?: boolean }> = {},
): InteractionScope {
  if (!scopeId) throw new Error("A selection scope needs a stable non-empty ID.");
  const world = sharedWorld ?? createWorld();
  const ownsWorld = !sharedWorld;
  if (!world.isInitialized) throw new Error("A selection scope needs a live Koota world.");
  const entity = world.spawn(SelectionScope({ id: scopeId }), SelectionState, InteractionEvent);
  const targets = new Map<string, Entity>(); // ID boundary only; state belongs to traits.
  // Binding lifetime is independent of Koota queries. In particular, legacy
  // last-binding release must not scan every remaining representation per bind.
  const bindingCounts = new Map<Entity, number>();
  const notifications = createNotificationBatch();
  const presentations = createTraitChannel(world, TargetPresentation, notifications);
  const states = createTraitChannel(world, SelectionState, notifications);
  const events = createTraitChannel(world, InteractionEvent, notifications);
  const stateStore = states.observe(entity);
  const eventStore = events.observe(entity);
  const systems = new Set<BehaviorSystem>();
  const systemSubscriptions = new Set<() => void>();
  const extensionChannels = new Set<{ dispose(): void; forget(target: Entity): void }>();
  const queue: (() => void)[] = [];
  let processing = false;
  let disposed = false;
  let snapshot: SelectionSnapshot = {
    scopeId,
    hoveredId: null,
    focusedId: null,
    pinnedId: null,
    selectedId: null,
    source: null,
    revision: 0,
  };
  const live = () => !disposed && world.isInitialized && entity.isAlive();
  const idOf = (target: Entity | null) => target?.get(SelectionTarget)?.targetId ?? null;
  const owned = (target: Entity | null): target is Entity =>
    target !== null &&
    live() &&
    world.has(target) &&
    target.has(SelectionTarget) &&
    target.has(InScope(entity));

  const enqueue = (operation: () => void) => {
    if (!live()) return;
    queue.push(operation);
    if (processing) return;
    processing = true;
    const errors: unknown[] = [];
    try {
      while (queue.length && live()) {
        const next = queue.shift()!;
        try {
          notifications.batch(next);
        } catch (error) {
          errors.push(error);
        }
      }
    } finally {
      processing = false;
      queue.length = 0;
    }
    if (errors.length) throw new AggregateError(errors, "Behavior dispatch completed with errors.");
  };
  const publish = (kind: CommittedInteraction["kind"], target: Entity | null) => {
    const state = entity.get(SelectionState)!;
    const selected = state.pinned ?? state.focused ?? state.hovered;
    const source = state.pinned
      ? "pinned"
      : state.focused
        ? "focus"
        : state.hovered
          ? "hover"
          : null;
    const previousSelected = state.selected;
    const revision = state.revision + 1;
    const updatePresentation = (logical: Entity | null) => {
      if (!owned(logical)) return;
      const isSelected = logical === selected;
      const pinned = logical === state.pinned;
      if (isSelected && source) {
        if (!logical.has(Selected)) logical.add(Selected({ source }));
        else if (logical.get(Selected)!.source !== source) logical.set(Selected, { source });
      } else if (logical.has(Selected)) logical.remove(Selected);
      const current = logical.get(TargetPresentation)!;
      if (current.selected !== isSelected || current.pinned !== pinned)
        logical.set(TargetPresentation, { selected: isSelected, pinned });
    };
    updatePresentation(previousSelected);
    if (selected !== previousSelected) updatePresentation(selected);
    snapshot = Object.freeze({
      scopeId,
      hoveredId: idOf(state.hovered),
      focusedId: idOf(state.focused),
      pinnedId: idOf(state.pinned),
      selectedId: idOf(selected),
      source,
      revision,
    });
    entity.set(SelectionState, { selected, source, revision });
    const event: CommittedInteraction = Object.freeze({ kind, target, revision });
    entity.set(InteractionEvent, event);
    const errors: unknown[] = [];
    for (const system of [...systems]) {
      if (!systems.has(system)) continue;
      try {
        system(event, scope);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "Behavior system failed after commit.");
  };
  const dispatch = (command: SelectionCommand) =>
    enqueue(() => {
      if (command.type === "clear") {
        const state = entity.get(SelectionState)!;
        if (!state.hovered && !state.focused && !state.pinned) return;
        entity.set(SelectionState, {
          hovered: null,
          focused: null,
          pinned: null,
          hoveredView: null,
          focusedView: null,
        });
        publish("clear", null);
        return;
      }
      const { target, representation } = command;
      if (target !== null && !owned(target)) return;
      if (representation !== undefined) {
        if (!world.has(representation) || !representation.has(InScope(entity))) return;
        const capability = command.type === "pin" ? Selectable : Inspectable;
        if (!representation.has(capability)) return;
        const represented = representation.targetFor(Represents);
        if (target !== null && represented !== target) return;
        if (target === null) {
          const currentState = entity.get(SelectionState)!;
          const origin =
            command.type === "hover" ? currentState.hoveredView : currentState.focusedView;
          if (origin !== representation) return;
        }
      }
      const state = entity.get(SelectionState)!;
      const current =
        command.type === "hover"
          ? state.hovered
          : command.type === "focus"
            ? state.focused
            : state.pinned;
      const view = representation ?? null;
      if (current === target) {
        if (command.type === "hover" && state.hoveredView !== view)
          entity.set(SelectionState, { hoveredView: view });
        if (command.type === "focus" && state.focusedView !== view)
          entity.set(SelectionState, { focusedView: view });
        return;
      }
      if (command.type === "hover")
        entity.set(SelectionState, { hovered: target, hoveredView: view });
      else if (command.type === "focus")
        entity.set(SelectionState, { focused: target, focusedView: view });
      else entity.set(SelectionState, { pinned: target });
      publish(command.type, target);
    });
  const target = (id: string): Entity => {
    if (!live()) throw new Error("Cannot attach a target to a disposed selection scope.");
    if (!id) throw new Error("A selection target needs a stable non-empty ID.");
    const existing = targets.get(id);
    if (existing && owned(existing)) return existing;
    const logical = world.spawn(
      InScope(entity),
      SelectionTarget({ targetId: id }),
      TargetPresentation,
    );
    targets.set(id, logical);
    bindingCounts.set(logical, 0);
    return logical;
  };
  const releaseTarget = (id: string) =>
    enqueue(() => {
      const logical = targets.get(id);
      if (!logical || !owned(logical)) return;
      const state = entity.get(SelectionState)!;
      entity.set(SelectionState, {
        hovered: state.hovered === logical ? null : state.hovered,
        focused: state.focused === logical ? null : state.focused,
        pinned: state.pinned === logical ? null : state.pinned,
        hoveredView: state.hovered === logical ? null : state.hoveredView,
        focusedView: state.focused === logical ? null : state.focusedView,
      });
      const views = extensionChannels.size
        ? [...world.query(InScope(entity), Represents(logical))]
        : [];
      // Make the ID available for a fresh generation during detach callbacks.
      // Keeping the old entity in the map lets a reentrant attach bind to an
      // entity that this release is about to destroy.
      if (targets.get(id) === logical) targets.delete(id);
      bindingCounts.delete(logical);
      try {
        publish("detach", logical);
      } finally {
        logical.destroy();
        // Deliver the terminal snapshot before dropping the channel's strong reference.
        enqueue(() => {
          presentations.forget(logical);
          for (const channel of extensionChannels) {
            channel.forget(logical);
            for (const view of views) channel.forget(view);
          }
        });
      }
    });
  const attachTarget = (
    logical: Entity,
    capabilities: readonly ConfigurableTrait[],
  ): SelectionTargetBinding => {
    if (!owned(logical)) throw new Error("A representation requires a live target in this scope.");
    const targetId = logical.get(SelectionTarget)!.targetId;
    const traits: ConfigurableTrait[] = [InScope(entity), Represents(logical)];
    for (const capability of capabilities)
      if (!traits.includes(capability)) traits.push(capability);
    const representation = world.spawn(...traits);
    bindingCounts.set(logical, (bindingCounts.get(logical) ?? 0) + 1);
    try {
      enqueue(() => publish("attach", logical));
    } catch (error) {
      // A failed extension must not strand an unreturned representation.
      representation.destroy();
      const remaining = (bindingCounts.get(logical) ?? 1) - 1;
      if (remaining > 0) bindingCounts.set(logical, remaining);
      else bindingCounts.delete(logical);
      for (const channel of extensionChannels) channel.forget(representation);
      throw error;
    }
    let released = false;
    const active = () => !released && live() && world.has(representation);
    const send = (type: "hover" | "focus" | "pin", next: Entity | null) => {
      if (active()) dispatch({ type, target: next, representation });
    };
    return {
      entity: representation,
      target: logical,
      targetId,
      inspectable: capabilities.includes(Inspectable)
        ? {
            events: {
              pointerEnter: () => send("hover", logical),
              pointerLeave: () => send("hover", null),
              focus: () => send("focus", logical),
              blur: () => send("focus", null),
            },
          }
        : undefined,
      selectable: capabilities.includes(Selectable)
        ? {
            events: {
              activate: () => send("pin", logical),
              keyDown: (key) => {
                if (active() && key === "Escape") dispatch({ type: "clear" });
              },
            },
          }
        : undefined,
      highlightTarget: capabilities.includes(HighlightTarget)
        ? {
            isHighlighted: () => active() && !!logical.get(TargetPresentation)?.selected,
            selection: () => snapshot,
          }
        : undefined,
      dispose() {
        if (released) return;
        released = true;
        enqueue(() => {
          if (!world.has(representation)) return;
          const state = entity.get(SelectionState)!;
          const changes: {
            hovered?: Entity | null;
            focused?: Entity | null;
            hoveredView?: Entity | null;
            focusedView?: Entity | null;
          } = {};
          if (state.hoveredView === representation) {
            changes.hovered = null;
            changes.hoveredView = null;
          }
          if (state.focusedView === representation) {
            changes.focused = null;
            changes.focusedView = null;
          }
          representation.destroy();
          enqueue(() => {
            for (const channel of extensionChannels) channel.forget(representation);
          });
          // Old callers release the last representation. New adapters retain logical identity.
          const remainingBindings = Math.max(0, (bindingCounts.get(logical) ?? 1) - 1);
          if (remainingBindings > 0) bindingCounts.set(logical, remainingBindings);
          else bindingCounts.delete(logical);
          if (!options.retainTargets && remainingBindings === 0) {
            releaseTarget(targetId);
          } else {
            entity.set(SelectionState, changes);
            // Preserve the legacy linked hover when another view still represents the target.
            if (!options.retainTargets && state.hovered === logical && changes.hovered === null)
              entity.set(SelectionState, { hovered: logical });
            publish("detach", logical);
          }
        });
      },
    };
  };
  const lookup = (id: string | null) => (id === null ? null : (targets.get(id) ?? null));
  const scope: InteractionScope = {
    world,
    entity,
    target,
    releaseTarget,
    dispatch,
    attachTarget,
    createChannel(trait) {
      if (!live()) throw new Error("Cannot create a channel on a disposed selection scope.");
      const channel = createTraitChannel(world, trait, notifications);
      extensionChannels.add(channel);
      return channel;
    },
    observeTarget(logical) {
      if (!owned(logical)) throw new Error("Cannot observe a target outside this live scope.");
      return presentations.observe(logical);
    },
    attach: (id, capabilities) => attachTarget(target(id), capabilities),
    getSnapshot: () => snapshot,
    subscribe(listener, subscription) {
      let previous = snapshot;
      return stateStore.subscribe(() => {
        if (previous === snapshot) return;
        previous = snapshot;
        listener();
      }, subscription);
    },
    subscribeTarget(id, listener, subscription) {
      if (!live()) return () => {};
      return presentations.observe(target(id)).subscribe(listener, subscription);
    },
    getTargetState(id) {
      const logical = targets.get(id);
      const state = logical ? presentations.observe(logical).getSnapshot() : undefined;
      return (state?.selected ? 1 : 0) | (state?.pinned ? 2 : 0);
    },
    hover: (id) => {
      if (id === null || targets.has(id)) dispatch({ type: "hover", target: lookup(id) });
    },
    focus: (id) => {
      if (id === null || targets.has(id)) dispatch({ type: "focus", target: lookup(id) });
    },
    pin: (id) => {
      if (id === null || targets.has(id)) dispatch({ type: "pin", target: lookup(id) });
    },
    clear: () => dispatch({ type: "clear" }),
    addSystem(system, subscription = {}) {
      if (!live() || subscription.signal?.aborted) return () => {};
      systems.add(system);
      const unsubscribe = () => {
        systems.delete(system);
        systemSubscriptions.delete(unsubscribe);
        subscription.signal?.removeEventListener("abort", unsubscribe);
      };
      systemSubscriptions.add(unsubscribe);
      subscription.signal?.addEventListener("abort", unsubscribe, { once: true });
      return unsubscribe;
    },
    subscribeEvent(listener, subscription) {
      return eventStore.subscribe(() => {
        const event = eventStore.getSnapshot();
        if (event) listener(event);
      }, subscription);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      presentations.dispose();
      states.dispose();
      events.dispose();
      for (const unsubscribe of [...systemSubscriptions]) unsubscribe();
      queue.length = 0;
      for (const channel of extensionChannels) channel.dispose();
      extensionChannels.clear();
      if (world.isInitialized) {
        if (ownsWorld) world.destroy();
        else if (entity.isAlive()) entity.destroy();
      }
      targets.clear();
      bindingCounts.clear();
    },
  };
  return scope;
}

/** Retain logical targets by default in the new public composition API. */
export function createInteractionScope(id: string, world?: World) {
  return createAllocationSelectionScope(id, world, { retainTargets: true });
}
