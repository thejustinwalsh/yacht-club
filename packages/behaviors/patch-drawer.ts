/**
 * Timer-free choreography for Patch's drawer. The view owns animation timing
 * and dispatches `phase-complete` only after its current visual phase settles.
 */
export type PatchDrawerState =
  | "home"
  | "opening"
  | "emerging"
  | "available"
  | "companion"
  | "chat"
  | "returning"
  | "closing";

export type PatchDrawerEvent =
  | "summon"
  | "phase-complete"
  | "toggle-patch"
  | "open-chat"
  | "send-home"
  | "idle";

const unchanged = (state: PatchDrawerState) => state;

/**
 * Reduces user intent and completed visual phases without owning timers or DOM
 * state. `summon` reverses a return safely; `send-home` reverses a summon.
 */
export function reducePatchDrawer(
  state: PatchDrawerState,
  event: PatchDrawerEvent,
): PatchDrawerState {
  switch (event) {
    case "summon":
      // Opening is always a summoned state. It also cleanly reverses a close.
      return state === "home" || state === "returning" || state === "closing"
        ? "opening"
        : unchanged(state);

    case "phase-complete":
      switch (state) {
        case "opening":
          return "emerging";
        case "emerging":
          return "available";
        case "returning":
          return "closing";
        case "closing":
          return "home";
        default:
          return unchanged(state);
      }

    case "toggle-patch":
      // The launcher is visible while Patch emerges. Honor a tap immediately;
      // the later animation completion is inert once chat is open.
      if (state === "emerging" || state === "available" || state === "companion") return "chat";
      if (state === "chat") return "available";
      return unchanged(state);

    case "open-chat":
      return state === "available" || state === "companion" ? "chat" : state;

    case "send-home":
      // Returning keeps the drawer open while Patch rotates and jumps inside.
      return state === "opening" ||
        state === "emerging" ||
        state === "available" ||
        state === "companion" ||
        state === "chat"
        ? "returning"
        : unchanged(state);

    case "idle":
      // The caller dispatches this only after its own inactivity guards have
      // cleared speech, runs, and unsent chat drafts.
      return state === "available" || state === "companion" || state === "chat"
        ? "returning"
        : unchanged(state);
  }
}

/** The always-mounted home handle is the stable summon affordance. */
export function isPatchDrawerHandleVisible(_state: PatchDrawerState): boolean {
  return true;
}

/** The drawer opens only for the three choreography phases that need it. */
export function isPatchDrawerOpen(state: PatchDrawerState): boolean {
  return state === "opening" || state === "emerging" || state === "returning";
}

/** Prevent callers from dispatching automatic idle work during visual motion. */
export function isPatchDrawerTransitioning(state: PatchDrawerState): boolean {
  return (
    state === "opening" || state === "emerging" || state === "returning" || state === "closing"
  );
}

export function hasPatchQuestionPrompts(state: PatchDrawerState): boolean {
  return state === "available";
}

export function hasPatchChat(state: PatchDrawerState): boolean {
  return state === "chat";
}
