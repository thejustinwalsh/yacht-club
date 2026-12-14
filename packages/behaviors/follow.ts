import { trait, type World } from "koota";
import type { DemandScheduler } from "./demand-scheduler.ts";

/** Presentation coordinates only. Never use this to interpolate domain values. */
export const Follow = trait({
  current: 0,
  target: 0,
  time: 0,
  initialized: false,
  moving: false,
});

/** Interruptible, frame-rate independent ease-out on the existing frame coordinator. */
export function createFollow(
  world: World,
  scheduler: DemandScheduler,
  write: (position: number) => void,
  options: Readonly<{ responseMs?: number; precision?: number; now?: () => number }> = {},
) {
  const responseMs = options.responseMs ?? 35;
  const precision = options.precision ?? 0.0005;
  if (
    !Number.isFinite(responseMs) ||
    responseMs <= 0 ||
    !Number.isFinite(precision) ||
    precision <= 0
  )
    throw new Error("Follow requires positive finite timing and precision.");
  const now = options.now ?? (() => performance.now());
  const entity = world.spawn(Follow);
  let disposed = false;
  let version = 0;
  let visible = true;
  const surface = scheduler.register({
    draw(_version, time) {
      if (disposed || !world.isInitialized || !entity.isAlive()) return;
      const state = entity.get(Follow)!;
      const alpha = 1 - Math.exp(-Math.max(0, time - state.time) / responseMs);
      const next = state.current + (state.target - state.current) * alpha;
      const moving = Math.abs(state.target - next) > precision;
      const current = moving ? next : state.target;
      entity.set(Follow, { current, time, moving });
      write(current);
      if (moving) surface.invalidate(++version);
    },
  });
  return {
    entity,
    to(target: number, immediate = false) {
      if (disposed || !world.isInitialized || !entity.isAlive() || !Number.isFinite(target)) return;
      const state = entity.get(Follow)!;
      const snap = immediate || !visible || !state.initialized;
      // Retarget from the actual displayed position, never from the previous destination.
      entity.set(Follow, {
        target,
        initialized: true,
        time: snap || !state.moving ? now() : state.time,
        current: snap ? target : state.current,
        moving: !snap && Math.abs(target - state.current) > precision,
      });
      if (snap) write(target);
      else surface.invalidate(++version);
    },
    setVisible(next: boolean) {
      if (disposed || visible === next) return;
      visible = next;
      surface.setVisible(next);
      if (!world.isInitialized || !entity.isAlive()) return;
      const state = entity.get(Follow)!;
      entity.set(Follow, { current: state.target, time: now(), moving: false });
      if (next && state.initialized) write(state.target);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      surface.dispose();
      if (world.isInitialized && entity.isAlive()) entity.destroy();
    },
  };
}
