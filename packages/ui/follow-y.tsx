"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { World } from "koota";
import { createFollow } from "@yacht-club/behaviors";
import type { DemandScheduler } from "@yacht-club/behaviors";

/** Full-height coordinate layer: the child keeps its own size and anchor offset. */
export function FollowY({
  position,
  world,
  scheduler,
  immediate = false,
  children,
}: {
  position: number;
  world: World;
  scheduler: DemandScheduler | null;
  immediate?: boolean;
  children: ReactNode;
}) {
  const element = useRef<HTMLDivElement>(null);
  const follow = useRef<ReturnType<typeof createFollow> | null>(null);
  useLayoutEffect(() => {
    const node = element.current;
    if (!node || !scheduler || !world.isInitialized) return;
    const next = createFollow(world, scheduler, (value) => {
      node.style.transform = `translate3d(0, ${value * 100}%, 0)`;
    });
    follow.current = next;
    const observer = new IntersectionObserver(([entry]) =>
      next.setVisible(entry?.isIntersecting ?? false),
    );
    if (node.parentElement) observer.observe(node.parentElement);
    return () => {
      follow.current = null;
      observer.disconnect();
      next.dispose();
    };
  }, [world, scheduler]);
  useLayoutEffect(() => {
    if (follow.current) follow.current.to(position, immediate);
    else if (element.current)
      element.current.style.transform = `translate3d(0, ${position * 100}%, 0)`;
  }, [position, immediate, world, scheduler]);
  return (
    <div
      ref={element}
      data-follow-y=""
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
    >
      {children}
    </div>
  );
}
