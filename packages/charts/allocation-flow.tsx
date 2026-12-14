"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useSlugSurface } from "./use-slug-surface";
import { type SlugVectorPath } from "./slug-vector-renderer";
import { lowerPath } from "./vector-path";
import { type DemandScheduler } from "../behaviors/demand-scheduler.ts";
import {
  createAllocationFlowGeometry,
  type AllocationFlowBreakdown,
  cubicPath,
  type AllocationFlowInput,
} from "./allocation-flow-geometry.ts";

function interactionStrength(
  progress: number,
  entering: boolean,
  duration: number,
  initialStrength = 1,
) {
  const attack = entering ? Math.min(0.2, 60 / Math.max(duration, 1)) : 0;
  return entering
    ? progress < attack
      ? progress / Math.max(attack, 0.001)
      : (1 - (progress - attack) / Math.max(1 - attack, 0.001)) ** 2
    : initialStrength * (1 - progress) ** 2;
}

function allocationFlowMotion(
  time: number,
  start: number,
  until: number,
  reduced: boolean,
  entering: boolean,
  fromX: number,
  toX: number,
  initialStrength: number,
): readonly [number, number, number, number] {
  if (reduced || until <= start || time >= until) return [2, 2, 0, 0.16];
  const progress = Math.max(0, Math.min(1, (time - start) / (until - start)));
  const strength = interactionStrength(progress, entering, until - start, initialStrength);
  const lightX = fromX + (toX - fromX) * (1 - (1 - progress) ** 2);
  return [2, lightX, strength * 0.9, 0.12];
}

export type AllocationFlowProps = Readonly<{
  allocations: readonly AllocationFlowInput[];
  totalMinor: string;
  selectedId: string | null;
  /** A validated child partition continues a root ribbon from its destination band. */
  breakdown?: AllocationFlowBreakdown | null;
  theme: "light" | "dark";
  /** Parent components own DOM labels; the renderer intentionally draws no text. */
  ariaLabel: string;
  className?: string;
  height?: number;
  reducedMotion?: boolean;
  /** Shared application coordinator. A missing coordinator leaves the SVG data view active. */
  scheduler?: DemandScheduler | null;
  onHover?: (id: string | null) => void;
  onFocus?: (id: string | null) => void;
  onActivate?: (id: string) => void;
}>;

type LatestProps = Pick<
  AllocationFlowProps,
  "allocations" | "totalMinor" | "selectedId" | "theme" | "breakdown"
>;

function resolveHeight(value: number | undefined): number {
  return Number.isFinite(value) ? Math.min(480, Math.max(120, value!)) : 240;
}

function fallbackGeometry(props: LatestProps, height: number) {
  return createAllocationFlowGeometry(
    props.allocations,
    props.totalMinor,
    props.selectedId,
    height,
    props.breakdown,
  );
}

function allocationPaths(props: LatestProps, height: number): readonly SlugVectorPath[] {
  const geometry = createAllocationFlowGeometry(
    props.allocations,
    props.totalMinor,
    props.selectedId,
    height,
    props.breakdown,
  );
  const paths: SlugVectorPath[] = geometry.ribbons.map((ribbon) => {
    const t = ribbon.top,
      b = ribbon.bottom;
    const lowered = lowerPath(
      [
        { type: "M", to: [t[0], t[1]] },
        {
          type: "C",
          control1: [t[2], t[3]],
          control2: [t[4], t[5]],
          to: [t[6], t[7]],
        },
        { type: "L", to: [b[6], b[7]] },
        {
          type: "C",
          control1: [b[4], b[5]],
          control2: [b[2], b[3]],
          to: [b[0], b[1]],
        },
        { type: "Z" },
      ],
      { cubicTolerance: 0.0001 },
    );
    const hex = ribbon.color.replace("#", "");
    const rgb = [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
    return {
      id: ribbon.id,
      motionWeight: props.selectedId === ribbon.id || props.selectedId === ribbon.parentId ? 1 : 0,
      curves: lowered.curves,
      bounds: lowered.bounds!,
      startColor: [
        rgb[0],
        rgb[1],
        rgb[2],
        ribbon.parentId ? ribbon.opacity : ribbon.opacity * 0.36,
      ],
      endColor: [rgb[0], rgb[1], rgb[2], ribbon.opacity],
      gradient: [t[0], 0, t[6], 0],
    };
  });
  for (const node of geometry.nodes) {
    const lowered = lowerPath([
      { type: "M", to: [node.left, node.top] },
      { type: "L", to: [node.right, node.top] },
      { type: "L", to: [node.right, node.bottom] },
      { type: "L", to: [node.left, node.bottom] },
      { type: "Z" },
    ]);
    if (!lowered.bounds) continue;
    const hex = (node.color ?? (props.theme === "dark" ? "#b49aff" : "#6435d7")).slice(1);
    const rgb = [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
    paths.push({
      id: node.id,
      curves: lowered.curves,
      bounds: lowered.bounds,
      startColor: [rgb[0], rgb[1], rgb[2], node.opacity],
      endColor: [rgb[0] * 0.78, rgb[1] * 0.78, rgb[2] * 0.78, node.opacity],
      gradient: [0, node.top, 0, node.bottom],
    });
  }
  const selected = geometry.ribbons.find((ribbon) => ribbon.id === props.selectedId);
  if (selected) {
    const edgePath = (edge: "top" | "bottom") => {
      const ratio = edge === "top" ? 0.035 : 0.965;
      const base = edge === "top" ? selected.top : selected.bottom;
      const near = (index: number) =>
        selected.top[index]! + (selected.bottom[index]! - selected.top[index]!) * ratio;
      return lowerPath(
        [
          { type: "M", to: [base[0], base[1]] },
          {
            type: "C",
            control1: [base[2], base[3]],
            control2: [base[4], base[5]],
            to: [base[6], base[7]],
          },
          { type: "L", to: [near(6), near(7)] },
          {
            type: "C",
            control1: [near(4), near(5)],
            control2: [near(2), near(3)],
            to: [near(0), near(1)],
          },
          { type: "Z" },
        ],
        { cubicTolerance: 0.0001 },
      );
    };
    for (const [edge, lowered] of [
      ["top", edgePath("top")],
      ["bottom", edgePath("bottom")],
    ] as const) {
      if (!lowered.bounds) continue;
      const base = edge === "top" ? selected.top : selected.bottom;
      const hex = selected.color.replace("#", "");
      const rgb = [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
      paths.push({
        id: `allocation-rim:${edge}:${selected.id}`,
        motionWeight: 2,
        curves: lowered.curves,
        bounds: lowered.bounds,
        startColor: [rgb[0], rgb[1], rgb[2], 0.42],
        endColor: [rgb[0], rgb[1], rgb[2], 0.42],
        gradient: [base[0], 0, base[6], 0],
      });
    }
  }
  return paths;
}

/**
 * One TypeGPU canvas for the three-way paycheck allocation. It uses the shared
 * demand scheduler; there is deliberately no `useFrame`, idle RAF, or GPU text.
 */
export function AllocationFlow({
  allocations,
  totalMinor,
  selectedId,
  breakdown = null,
  theme,
  ariaLabel,
  className,
  height,
  reducedMotion,
  scheduler = null,
  onHover,
  onFocus,
  onActivate,
}: AllocationFlowProps) {
  const gradientId = useId();
  const resolvedHeight = resolveHeight(height);
  const props = { allocations, totalMinor, selectedId, theme, breakdown };
  const [systemReduced, setSystemReduced] = useState(false);
  const reduced = reducedMotion || systemReduced;
  const arrival = useRef({ start: 0, until: 0 });
  const interaction = useRef({
    start: 0,
    until: 0,
    entering: true,
    fromX: -0.2,
    toX: 0,
    initialStrength: 0,
  });
  const pointerTarget = useRef(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const invalidateRef = useRef<() => void>(() => {});
  const pathCache = useRef<{ key: string; paths: readonly SlugVectorPath[] } | null>(null);
  const signature = allocations.map((item) => `${item.id}:${item.minor}`).join("|");
  useEffect(() => {
    if (reduced) {
      arrival.current = { start: 0, until: 0 };
      return;
    }
    const start = performance.now();
    arrival.current = { start, until: start + 900 };
  }, [signature, reduced]);
  const beginInteraction = (toX = 0) => {
    if (reduced) return;
    const start = performance.now();
    interaction.current = {
      start,
      until: start + 420,
      entering: true,
      fromX: interaction.current.toX,
      toX,
      initialStrength: 0,
    };
    pointerTarget.current = toX;
    rootRef.current?.setAttribute("data-light-target", toX.toFixed(3));
    invalidateRef.current();
  };
  const endInteraction = () => {
    if (reduced) return;
    const start = performance.now();
    const previous = interaction.current;
    const progress =
      previous.until <= previous.start
        ? 1
        : Math.max(0, Math.min(1, (start - previous.start) / (previous.until - previous.start)));
    const currentStrength = interactionStrength(
      progress,
      previous.entering,
      previous.until - previous.start,
      previous.initialStrength,
    );
    interaction.current = {
      start,
      until: start + Math.max(80, 180 * currentStrength),
      entering: false,
      fromX: previous.toX,
      toX: previous.toX,
      initialStrength: currentStrength,
    };
    pointerTarget.current = interaction.current.toX;
    rootRef.current?.setAttribute("data-light-target", pointerTarget.current.toFixed(3));
    invalidateRef.current();
  };
  const pointerX = (event: { clientX: number; currentTarget: SVGPathElement }) => {
    const bounds = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0) return 0;
    return Math.max(-0.88, Math.min(0.88, ((event.clientX - bounds.left) / bounds.width) * 2 - 1));
  };
  const moveInteraction = (toX: number) => {
    if (reduced) return;
    const start = performance.now();
    if (interaction.current.entering && start < interaction.current.until) {
      interaction.current = { ...interaction.current, toX };
      pointerTarget.current = toX;
      rootRef.current?.setAttribute("data-light-target", toX.toFixed(3));
      invalidateRef.current();
      return;
    }
    interaction.current = {
      start,
      until: start + 260,
      entering: true,
      fromX: interaction.current.toX,
      toX,
      initialStrength: 0,
    };
    pointerTarget.current = toX;
    rootRef.current?.setAttribute("data-light-target", toX.toFixed(3));
    invalidateRef.current();
  };
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setSystemReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!selectedId || reduced) return;
    beginInteraction(pointerTarget.current);
  }, [selectedId, reduced]);
  const { canvasRef, webGpuReady, webGpuUnavailable, invalidate } = useSlugSurface(
    (height, width) => {
      const breakdownKey = breakdown
        ? `${breakdown.parentId}:${breakdown.children.map((item) => `${item.id}:${item.minor}:${item.color}`).join("|")}`
        : "";
      const key = `${theme}:${selectedId ?? ""}:${totalMinor}:${signature}:${allocations.map((item) => item.color).join(",")}:${breakdownKey}:${height}:${width}`;
      if (!pathCache.current || pathCache.current.key !== key)
        pathCache.current = { key, paths: allocationPaths(props, height) };
      return pathCache.current.paths;
    },
    scheduler,
    {
      selection: () => {
        const now = performance.now();
        if (now >= interaction.current.until || !selectedId)
          return [0, 0.2, 0, theme === "light" ? 1 : 0];
        const progress = Math.max(
          0,
          Math.min(
            1,
            (now - interaction.current.start) /
              (interaction.current.until - interaction.current.start),
          ),
        );
        const position =
          interaction.current.fromX +
          (interaction.current.toX - interaction.current.fromX) * (1 - (1 - progress) ** 2);
        const strength = interactionStrength(
          progress,
          interaction.current.entering,
          interaction.current.until - interaction.current.start,
          interaction.current.initialStrength,
        );
        return [position, 0.2, strength, theme === "light" ? 1 : 0];
      },
      motion: (time) => {
        const now = performance.now();
        const active = now < interaction.current.until;
        return active
          ? allocationFlowMotion(
              time,
              interaction.current.start,
              interaction.current.until,
              reduced,
              interaction.current.entering,
              interaction.current.fromX,
              interaction.current.toX,
              interaction.current.initialStrength,
            )
          : allocationFlowMotion(
              time,
              arrival.current.start,
              arrival.current.until,
              reduced,
              true,
              -0.2,
              0,
              0,
            );
      },
      isAnimating: () =>
        !reduced && performance.now() < Math.max(arrival.current.until, interaction.current.until),
    },
  );
  invalidateRef.current = invalidate;

  const fallback = fallbackGeometry(props, resolvedHeight);
  const viewBox = "-1 -1 2 2";
  return (
    <div
      className={className}
      ref={rootRef}
      data-theme={theme}
      data-reduced-motion={reduced ? "true" : "false"}
      data-selected-allocation={selectedId ?? ""}
      data-light-target={pointerTarget.current.toFixed(3)}
      data-patch-protected="chart"
      data-renderer={webGpuReady ? "typegpu-slug" : "svg-fallback"}
      style={{
        position: "relative",
        width: "100%",
        height: resolvedHeight,
        maxHeight: resolvedHeight,
        touchAction: "pan-y",
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-renderer="typegpu-slug"
        data-draw-count="0"
        style={{
          position: "absolute",
          inset: 0,
          visibility: webGpuReady ? "visible" : "hidden",
          width: "100%",
          height: "100%",
        }}
      />
      <svg
        viewBox={viewBox}
        preserveAspectRatio="none"
        role="img"
        aria-label={ariaLabel}
        style={{
          display: webGpuReady ? "none" : "block",
          width: "100%",
          height: "100%",
        }}
        data-webgpu-fallback={webGpuUnavailable ? "unavailable" : "loading"}
      >
        <defs>
          {fallback.ribbons.map((ribbon, index) => (
            <linearGradient key={ribbon.id} id={`${gradientId}-${index}`}>
              <stop stopColor={ribbon.color} stopOpacity={ribbon.parentId ? 1 : 0.36} />
              <stop offset="1" stopColor={ribbon.color} />
            </linearGradient>
          ))}
        </defs>
        <g transform="scale(1 -1)">
          {fallback.ribbons.map((ribbon, index) => (
            <path
              key={ribbon.id}
              d={cubicPath(ribbon)}
              fill={`url(#${gradientId}-${index})`}
              fillOpacity={ribbon.opacity}
            />
          ))}
          {fallback.nodes.map((node) => (
            <rect
              key={node.id}
              x={node.left}
              y={node.bottom}
              width={node.right - node.left}
              height={node.top - node.bottom}
              fill={node.color ?? (theme === "dark" ? "#b49aff" : "#6435d7")}
              fillOpacity={node.opacity}
            />
          ))}
        </g>
      </svg>
      <svg
        viewBox={viewBox}
        preserveAspectRatio="none"
        aria-label={ariaLabel}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
        }}
        data-allocation-interaction="true"
      >
        <g transform="scale(1 -1)" style={{ pointerEvents: "auto" }}>
          {fallback.ribbons.map((ribbon) => (
            <path
              key={ribbon.id}
              d={cubicPath(ribbon)}
              fill="transparent"
              data-allocation-id={ribbon.id}
              data-parent-allocation={ribbon.parentId}
              tabIndex={0}
              role="button"
              aria-label={`Inspect ${
                [...allocations, ...(breakdown?.children ?? [])].find(
                  (item) => item.id === ribbon.id,
                )?.label ?? "category"
              } allocation`}
              style={{ outline: "none" }}
              vectorEffect="non-scaling-stroke"
              onPointerEnter={(event) => {
                if (event.pointerType === "touch") return;
                beginInteraction(pointerX(event));
                onHover?.(ribbon.id);
              }}
              onPointerMove={(event) => {
                if (event.pointerType === "touch") return;
                moveInteraction(pointerX(event));
              }}
              onPointerLeave={(event) => {
                if (event.pointerType === "touch") return;
                endInteraction();
                onHover?.(null);
              }}
              onPointerCancel={() => {
                endInteraction();
                onHover?.(null);
              }}
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) {
                  event.currentTarget.style.stroke = ribbon.color;
                  event.currentTarget.style.strokeWidth = "2px";
                  event.currentTarget.style.strokeOpacity = "0.9";
                }
                beginInteraction(0);
                onFocus?.(ribbon.id);
              }}
              onBlur={(event) => {
                event.currentTarget.style.removeProperty("stroke");
                event.currentTarget.style.removeProperty("stroke-width");
                event.currentTarget.style.removeProperty("stroke-opacity");
                endInteraction();
                onFocus?.(null);
              }}
              onClick={(event) => {
                moveInteraction(pointerX(event));
                onActivate?.(ribbon.id);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onActivate?.(ribbon.id);
                }
              }}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}
