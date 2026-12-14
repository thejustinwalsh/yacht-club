export type AnimationFrameClock = Readonly<{
  requestFrame(callback: FrameRequestCallback): number;
  cancelFrame(handle: number): void;
}>;

export type DemandSurface = Readonly<{
  /** Draw the latest eligible version once. Never use this as a perpetual loop. */
  draw(version: number, time: number): void;
}>;

export type ScheduledSurface = Readonly<{
  invalidate(version: number): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}>;

export type DemandScheduler = Readonly<{
  register(surface: DemandSurface): ScheduledSurface;
  suspend(): void;
  resume(): void;
  dispose(): void;
  getDebugSnapshot(): Readonly<{
    surfaceCount: number;
    scheduled: boolean;
    suspended: boolean;
  }>;
}>;

export type DemandSchedulerOptions = Readonly<{
  /**
   * Draw failures are isolated so one canvas cannot prevent eligible peers from
   * rendering. A failed surface stays idle until a later external invalidation.
   */
  onDrawError?: (error: unknown, surface: DemandSurface) => void;
}>;

type SurfaceState = {
  disposed: boolean;
  dirty: boolean;
  invalidationEpoch: number;
  latestVersion: number;
  visible: boolean;
  surface: DemandSurface;
};

/**
 * One RAF coordinator for independent canvases. Hidden or suspended surfaces
 * retain only their newest version; eligibility schedules exactly one render.
 */
export function createDemandScheduler(
  clock: AnimationFrameClock,
  options: DemandSchedulerOptions = {},
): DemandScheduler {
  const surfaces = new Set<SurfaceState>();
  let disposed = false;
  let suspended = false;
  let frameHandle: number | null = null;

  const canDraw = (state: SurfaceState) =>
    !state.disposed && state.visible && state.dirty;
  const hasDrawDemand = () => [...surfaces].some(canDraw);

  const cancelIfIdle = () => {
    if (frameHandle !== null && (!hasDrawDemand() || suspended || disposed)) {
      clock.cancelFrame(frameHandle);
      frameHandle = null;
    }
  };

  const requestIfNeeded = () => {
    if (disposed || suspended || frameHandle !== null || !hasDrawDemand())
      return;
    frameHandle = clock.requestFrame(onFrame);
  };

  const onFrame: FrameRequestCallback = (time) => {
    frameHandle = null;
    if (disposed || suspended) return;

    for (const state of surfaces) {
      if (!canDraw(state)) continue;
      const version = state.latestVersion;
      const invalidationEpoch = state.invalidationEpoch;
      try {
        state.surface.draw(version, time);
        // Preserve re-entrant demand even if it repeats the same data version.
        if (!state.disposed && state.invalidationEpoch === invalidationEpoch) {
          state.dirty = false;
        }
      } catch (error) {
        // Never auto-retry a throwing draw: it would turn a persistent renderer
        // failure into an unbounded animation loop. A later external update may
        // invalidate the surface again after the host handles the failure.
        state.dirty = false;
        try {
          options.onDrawError?.(error, state.surface);
        } catch {
          // Error reporting must not prevent other eligible surfaces from drawing.
        }
      }
    }

    // A draw can schedule another frame re-entrantly, then fail or settle before
    // this frame ends. Remove that no-op callback before deciding whether demand
    // still warrants a follow-up frame.
    cancelIfIdle();
    requestIfNeeded();
  };

  return {
    register(surface) {
      if (disposed)
        throw new Error(
          "Cannot register a surface on a disposed demand scheduler.",
        );
      const state: SurfaceState = {
        disposed: false,
        dirty: false,
        invalidationEpoch: 0,
        latestVersion: 0,
        visible: true,
        surface,
      };
      surfaces.add(state);

      return {
        invalidate(version) {
          if (state.disposed || disposed || !Number.isFinite(version)) return;
          state.latestVersion = Math.max(state.latestVersion, version);
          state.invalidationEpoch += 1;
          state.dirty = true;
          requestIfNeeded();
        },
        setVisible(visible) {
          if (state.disposed || disposed || state.visible === visible) return;
          state.visible = visible;
          cancelIfIdle();
          requestIfNeeded();
        },
        dispose() {
          if (state.disposed) return;
          state.disposed = true;
          surfaces.delete(state);
          cancelIfIdle();
        },
      };
    },
    suspend() {
      if (disposed || suspended) return;
      suspended = true;
      cancelIfIdle();
    },
    resume() {
      if (disposed || !suspended) return;
      suspended = false;
      requestIfNeeded();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelIfIdle();
      surfaces.clear();
    },
    getDebugSnapshot: () => ({
      surfaceCount: surfaces.size,
      scheduled: frameHandle !== null,
      suspended,
    }),
  };
}

/** The browser adapter is explicit so tests and non-browser renderers can inject a clock. */
export const browserAnimationFrameClock: AnimationFrameClock = {
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (handle) => cancelAnimationFrame(handle),
};
