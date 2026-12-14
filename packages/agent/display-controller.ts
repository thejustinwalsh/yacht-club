/**
 * Local, presentation-only guide state. The application resolves these semantic
 * IDs to its own DOM/chart targets; untrusted callers never provide selectors,
 * code, URLs, financial records, or mutation instructions.
 */
export const guidanceTargets = ["safe-to-spend", "allocations", "savings", "review"] as const;
export type GuidanceTarget = (typeof guidanceTargets)[number];

export const explanationKinds = [
  "safe-to-spend",
  "allocation-flow",
  "savings-reserve",
  "review-status",
] as const;
export type ExplanationKind = (typeof explanationKinds)[number];

export const patchAnimationIntents = ["attend", "explain", "acknowledge", "settle"] as const;
export type PatchAnimationIntent = (typeof patchAnimationIntents)[number];

export type PresentationPermissionContext = Readonly<{
  /** This Wave 1 controller has no backend or financial-write authority. */
  mode: "demo" | "read-only";
  sessionId: string;
  conversationId: string;
  viewId: string;
  viewVersion: string;
}>;

export type DisplayCommand =
  | Readonly<{
      type: "highlight";
      commandId: string;
      conversationId: string;
      viewId: string;
      viewVersion: string;
      target: GuidanceTarget;
      durationMs?: number;
    }>
  | Readonly<{
      type: "explain";
      commandId: string;
      conversationId: string;
      viewId: string;
      viewVersion: string;
      target: GuidanceTarget;
      explanation: ExplanationKind;
      durationMs?: number;
    }>
  | Readonly<{
      type: "patch";
      commandId: string;
      conversationId: string;
      viewId: string;
      viewVersion: string;
      intent: PatchAnimationIntent;
      target?: GuidanceTarget;
      durationMs?: number;
    }>
  | Readonly<{
      type: "clear";
      commandId: string;
      conversationId: string;
      viewId: string;
      viewVersion: string;
    }>;

export type GuidanceCancelReason = "clear" | "navigation" | "logout" | "interrupt" | "stop" | "expired";

export type GuidanceSnapshot = Readonly<{
  revision: number;
  context: PresentationPermissionContext | null;
  highlight: Readonly<{ commandId: string; target: GuidanceTarget; expiresAt: number }> | null;
  explanation: Readonly<{
    commandId: string;
    target: GuidanceTarget;
    explanation: ExplanationKind;
    expiresAt: number;
  }> | null;
  patch: Readonly<{
    commandId: string;
    intent: PatchAnimationIntent;
    target: GuidanceTarget | null;
    expiresAt: number;
  }> | null;
  cancellation: Readonly<{ reason: GuidanceCancelReason; at: number }> | null;
}>;

export type DisplayDispatchResult =
  | Readonly<{ accepted: true; snapshot: GuidanceSnapshot }>
  | Readonly<{
      accepted: false;
      code: "invalid-command" | "stale-command" | "rate-limited" | "no-presentation-permission";
    }>;

export type DisplayControllerClock = Readonly<{
  now(): number;
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}>;

export const browserDisplayClock: DisplayControllerClock = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};

export type DisplayController = Readonly<{
  getSnapshot(): GuidanceSnapshot;
  subscribe(listener: () => void): () => void;
  setContext(context: PresentationPermissionContext | null): void;
  dispatch(rawCommand: unknown): DisplayDispatchResult;
  cancel(reason: Exclude<GuidanceCancelReason, "clear" | "expired">): void;
  dispose(): void;
}>;

type Layer = "highlight" | "explanation" | "patch";
type Timers = Partial<Record<Layer, unknown>>;

const MIN_DURATION_MS = 500;
const MAX_DURATION_MS = 8_000;
const DEFAULT_DURATION_MS = 2_800;
const RATE_WINDOW_MS = 10_000;
const RATE_LIMIT = 12;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<T extends readonly string[]>(value: unknown, values: T): value is T[number] {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function stringField(value: Record<string, unknown>, key: string): string | null {
  const field = value[key];
  return typeof field === "string" && field.length > 0 && field.length <= 160 ? field : null;
}

function duration(value: Record<string, unknown>): number | null {
  if (value.durationMs === undefined) return DEFAULT_DURATION_MS;
  return typeof value.durationMs === "number" &&
    Number.isInteger(value.durationMs) &&
    value.durationMs >= MIN_DURATION_MS &&
    value.durationMs <= MAX_DURATION_MS
    ? value.durationMs
    : null;
}

/** Runtime validation boundary for all model-produced display requests. */
export function parseDisplayCommand(value: unknown): DisplayCommand | null {
  if (!isRecord(value) || typeof value.type !== "string") return null;
  const common = ["type", "commandId", "conversationId", "viewId", "viewVersion"];
  const commandId = stringField(value, "commandId");
  const conversationId = stringField(value, "conversationId");
  const viewId = stringField(value, "viewId");
  const viewVersion = stringField(value, "viewVersion");
  if (!commandId || !conversationId || !viewId || !viewVersion) return null;

  if (value.type === "clear" && hasOnlyKeys(value, common)) {
    return { type: "clear", commandId, conversationId, viewId, viewVersion };
  }

  if (value.type === "highlight" && hasOnlyKeys(value, [...common, "target", "durationMs"])) {
    const target = isOneOf(value.target, guidanceTargets) ? value.target : null;
    const durationMs = duration(value);
    return target && durationMs !== null
      ? { type: "highlight", commandId, conversationId, viewId, viewVersion, target, durationMs }
      : null;
  }

  if (value.type === "explain" && hasOnlyKeys(value, [...common, "target", "explanation", "durationMs"])) {
    const target = isOneOf(value.target, guidanceTargets) ? value.target : null;
    const explanation = isOneOf(value.explanation, explanationKinds) ? value.explanation : null;
    const durationMs = duration(value);
    return target && explanation && durationMs !== null
      ? { type: "explain", commandId, conversationId, viewId, viewVersion, target, explanation, durationMs }
      : null;
  }

  if (value.type === "patch" && hasOnlyKeys(value, [...common, "intent", "target", "durationMs"])) {
    const intent = isOneOf(value.intent, patchAnimationIntents) ? value.intent : null;
    const target = value.target === undefined ? undefined : isOneOf(value.target, guidanceTargets) ? value.target : null;
    const durationMs = duration(value);
    return intent && target !== null && durationMs !== null
      ? { type: "patch", commandId, conversationId, viewId, viewVersion, intent, target, durationMs }
      : null;
  }

  return null;
}

function isCurrent(command: DisplayCommand, context: PresentationPermissionContext | null): boolean {
  return context !== null &&
    command.conversationId === context.conversationId &&
    command.viewId === context.viewId &&
    command.viewVersion === context.viewVersion;
}

export function createDisplayController(
  initialContext: PresentationPermissionContext | null,
  clock: DisplayControllerClock = browserDisplayClock,
): DisplayController {
  let context = initialContext;
  let disposed = false;
  let timers: Timers = {};
  let recentDispatches: number[] = [];
  const listeners = new Set<() => void>();
  let snapshot: GuidanceSnapshot = {
    revision: 0,
    context,
    highlight: null,
    explanation: null,
    patch: null,
    cancellation: null,
  };

  const publish = (next: Omit<GuidanceSnapshot, "revision">) => {
    if (disposed) return;
    snapshot = { ...next, revision: snapshot.revision + 1 };
    for (const listener of listeners) listener();
  };

  const cancelTimer = (layer: Layer) => {
    const handle = timers[layer];
    if (handle !== undefined) clock.clearTimeout(handle);
    delete timers[layer];
  };

  const clearLayers = (reason: GuidanceCancelReason, preserveContext = true) => {
    for (const layer of ["highlight", "explanation", "patch"] as const) cancelTimer(layer);
    publish({
      context: preserveContext ? context : null,
      highlight: null,
      explanation: null,
      patch: null,
      cancellation: { reason, at: clock.now() },
    });
  };

  const scheduleExpiry = (layer: Layer, commandId: string, expiresAt: number) => {
    cancelTimer(layer);
    timers[layer] = clock.setTimeout(() => {
      if (disposed) return;
      const current = snapshot[layer];
      if (!current || current.commandId !== commandId || current.expiresAt !== expiresAt) return;
      delete timers[layer];
      publish({
        ...snapshot,
        [layer]: null,
        cancellation: { reason: "expired", at: clock.now() },
      });
    }, Math.max(0, expiresAt - clock.now()));
  };

  const withinRateLimit = () => {
    const now = clock.now();
    recentDispatches = recentDispatches.filter((then) => now - then < RATE_WINDOW_MS);
    if (recentDispatches.length >= RATE_LIMIT) return false;
    recentDispatches.push(now);
    return true;
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setContext(nextContext) {
      if (disposed) return;
      const changed = context?.sessionId !== nextContext?.sessionId ||
        context?.conversationId !== nextContext?.conversationId ||
        context?.viewId !== nextContext?.viewId ||
        context?.viewVersion !== nextContext?.viewVersion ||
        context?.mode !== nextContext?.mode;
      context = nextContext;
      if (changed) clearLayers(nextContext ? "navigation" : "logout", nextContext !== null);
    },
    dispatch(rawCommand) {
      if (disposed || context === null) return { accepted: false, code: "no-presentation-permission" };
      const command = parseDisplayCommand(rawCommand);
      if (!command) return { accepted: false, code: "invalid-command" };
      if (!isCurrent(command, context)) return { accepted: false, code: "stale-command" };
      if (!withinRateLimit()) return { accepted: false, code: "rate-limited" };
      if (command.type === "clear") {
        clearLayers("clear");
        return { accepted: true, snapshot };
      }

      const expiresAt = clock.now() + command.durationMs!;
      if (command.type === "highlight") {
        publish({ ...snapshot, highlight: { commandId: command.commandId, target: command.target, expiresAt }, cancellation: null });
        scheduleExpiry("highlight", command.commandId, expiresAt);
      } else if (command.type === "explain") {
        publish({
          ...snapshot,
          explanation: { commandId: command.commandId, target: command.target, explanation: command.explanation, expiresAt },
          cancellation: null,
        });
        scheduleExpiry("explanation", command.commandId, expiresAt);
      } else {
        publish({
          ...snapshot,
          patch: { commandId: command.commandId, intent: command.intent, target: command.target ?? null, expiresAt },
          cancellation: null,
        });
        scheduleExpiry("patch", command.commandId, expiresAt);
      }
      return { accepted: true, snapshot };
    },
    cancel(reason) {
      if (disposed) return;
      clearLayers(reason);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const layer of ["highlight", "explanation", "patch"] as const) cancelTimer(layer);
      listeners.clear();
      context = null;
    },
  };
}
