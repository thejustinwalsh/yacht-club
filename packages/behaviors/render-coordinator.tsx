"use client";
import { createWorld, type World } from "koota";
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import {
  createDemandScheduler,
  browserAnimationFrameClock,
  type DemandScheduler,
} from "./demand-scheduler";
const WorldContext = createContext<World | null>(null);
const Context = createContext<DemandScheduler | null>(null);
export function RenderCoordinator({ children }: { children: ReactNode }) {
  const [world, setWorld] = useState<World | null>(null);
  const [scheduler, setScheduler] = useState<DemandScheduler | null>(null);
  useEffect(() => {
    const behaviorWorld = createWorld({ traits: [] });
    setWorld(behaviorWorld);
    const next = createDemandScheduler(browserAnimationFrameClock);
    const visibility = () => (document.hidden ? next.suspend() : next.resume());
    visibility();
    setScheduler(next);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      next.dispose();
      behaviorWorld.destroy();
    };
  }, []);
  return (
    <WorldContext value={world}>
      <Context value={scheduler}>{children}</Context>
    </WorldContext>
  );
}
export function useRenderCoordinator() {
  return use(Context);
}

export function useRenderBehaviorWorld() {
  return use(WorldContext);
}
