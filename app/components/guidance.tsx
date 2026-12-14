"use client";
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import {
  createDisplayController,
  type DisplayController,
  type GuidanceSnapshot,
} from "../../packages/agent/display-controller";
const Context = createContext<{
  controller: DisplayController | null;
  snapshot: GuidanceSnapshot | null;
}>({ controller: null, snapshot: null });
export function GuidanceProvider({
  viewId,
  children,
}: {
  viewId: string;
  children: ReactNode;
}) {
  const [value, setValue] = useState<{
    controller: DisplayController | null;
    snapshot: GuidanceSnapshot | null;
  }>({ controller: null, snapshot: null });
  useEffect(() => {
    const controller = createDisplayController({
      mode: "demo",
      sessionId: "synthetic-session",
      conversationId: "patch-demo",
      viewId,
      viewVersion: "1",
    });
    const update = () =>
      setValue({ controller, snapshot: controller.getSnapshot() });
    const unsubscribe = controller.subscribe(update);
    update();
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [viewId]);
  return <Context value={value}>{children}</Context>;
}
export function useGuidance() {
  return use(Context);
}
export function useGuidanceTarget(target: string) {
  const { snapshot } = useGuidance();
  return snapshot?.highlight?.target === target;
}
