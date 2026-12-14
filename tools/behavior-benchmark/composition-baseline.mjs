// Deliberately small indexed-event reference implementation. It models the
// same exclusive selection, expanded flag, derived preview, and targeted
// committed subscriptions as the Koota composition benchmark.
export function createManualComposition(targetCount, observersPerTrait = 1) {
  const byId = new Map();
  const listeners = new Map();
  const entities = new Map();
  let selectedId = null;
  let notifications = 0;
  let derives = 0;
  let disposed = false;
  const allocate = (id) => {
    const entity = { id, selected: false, pinned: false, expanded: false, preview: false };
    entities.set(id, entity);
    byId.set(id, entity);
    const perTrait = new Map();
    for (const key of ["selection", "expanded", "preview"]) {
      const subscriptions = new Set();
      for (let i = 0; i < observersPerTrait; i++) subscriptions.add(() => {});
      perTrait.set(key, subscriptions);
    }
    listeners.set(id, perTrait);
    return entity;
  };
  for (let i = 0; i < targetCount; i++) allocate(`target-${i}`);
  const emit = (entity, key) => {
    for (const notify of listeners.get(entity.id)?.get(key) ?? []) {
      notifications++;
      notify();
    }
  };
  const derive = (entity) => {
    derives++;
    const next = entity.selected && entity.expanded;
    if (next !== entity.preview) {
      entity.preview = next;
      emit(entity, "preview");
    }
  };
  return {
    entities,
    act(id) {
      if (disposed) throw new Error("Disposed");
      const next = byId.get(id);
      if (!next) throw new Error(`Unknown target ${id}`);
      const previous = selectedId === null ? undefined : byId.get(selectedId);
      if (previous && previous !== next) {
        previous.selected = false;
        emit(previous, "selection");
        derive(previous);
      }
      selectedId = id;
      if (!next.selected) {
        next.selected = true;
        emit(next, "selection");
      }
      next.expanded = !next.expanded;
      emit(next, "expanded");
      derive(next);
    },
    get counters() {
      return {
        notifications,
        derives,
        entities: entities.size,
        listenerRecords: [...listeners.values()].reduce(
          (sum, byTrait) => sum + [...byTrait.values()].reduce((count, set) => count + set.size, 0),
          0,
        ),
      };
    },
    dispose() {
      disposed = true;
      selectedId = null;
      byId.clear();
      entities.clear();
      listeners.clear();
    },
  };
}
