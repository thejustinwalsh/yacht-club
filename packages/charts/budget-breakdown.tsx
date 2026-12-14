"use client";

import { useRef, type KeyboardEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import type { DemandScheduler } from "../behaviors/demand-scheduler";
import { tokens } from "../ui/tokens.stylex";
import { lowerPath, type PathCommand, type PathPoint } from "./vector-path";
import type { SlugVectorPath } from "./slug-vector-renderer";
import { useSlugSurface } from "./use-slug-surface";

export type BudgetRingSegment = Readonly<{
  kind: string;
  start: number;
  end: number;
  color: string;
}>;
const styles = stylex.create({
  plot: {
    position: "relative",
    width: "100%",
    aspectRatio: "1 / 1",
    maxWidth: 240,
    marginInline: "auto",
    touchAction: "pan-y",
    outline: "none",
    ":focus-visible": { boxShadow: `inset 0 -2px 0 ${tokens.colorFocus}` },
  },
  layer: { position: "absolute", inset: 0, width: "100%", height: "100%" },
});
const TAU = Math.PI * 2;
const OUTER = 0.94;
const INNER = 0.7;
const point = (radius: number, angle: number): PathPoint => [
  Math.sin(angle) * radius,
  Math.cos(angle) * radius,
];

// Cubic arcs are lowered to Slug's analytic quadratics. The same commands
// supply the fallback; chart hit testing uses these polar bounds, not nodes.
function arc(radius: number, start: number, end: number): PathCommand[] {
  const count = Math.max(1, Math.ceil(Math.abs(end - start) / (Math.PI / 2)));
  return Array.from({ length: count }, (_, index): PathCommand => {
    const from = start + ((end - start) * index) / count;
    const to = start + ((end - start) * (index + 1)) / count;
    const handle = (4 / 3) * Math.tan((to - from) / 4);
    const p0 = point(radius, from);
    const p1 = point(radius, to);
    return {
      type: "C",
      control1: [
        p0[0] + handle * Math.cos(from) * radius,
        p0[1] - handle * Math.sin(from) * radius,
      ],
      control2: [p1[0] - handle * Math.cos(to) * radius, p1[1] + handle * Math.sin(to) * radius],
      to: p1,
    };
  });
}
function commands(segment: BudgetRingSegment): readonly PathCommand[] {
  const gap = Math.min(0.018, (segment.end - segment.start) * TAU * 0.08);
  const start = segment.start * TAU + gap;
  const end = segment.end * TAU - gap;
  return [
    { type: "M", to: point(OUTER, start) },
    ...arc(OUTER, start, end),
    { type: "L", to: point(INNER, end) },
    ...arc(INNER, end, start),
    { type: "Z" },
  ];
}
function rgba(hex: string, alpha: number): readonly [number, number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
    alpha,
  ];
}
function pathString(path: readonly PathCommand[]): string {
  return path
    .map((command) => {
      if (command.type === "M" || command.type === "L")
        return `${command.type}${command.to.join(",")}`;
      if (command.type === "C")
        return `C${command.control1.join(",")} ${command.control2.join(",")} ${command.to.join(",")}`;
      if (command.type === "Q") return `Q${command.control.join(",")} ${command.to.join(",")}`;
      return "Z";
    })
    .join(" ");
}

/** A period's exact cash targets, painted by the shared TypeGPU/Slug pipeline. */
export function BudgetBreakdownRing({
  segments,
  selectedId,
  scheduler,
  theme,
  onHover,
  onFocus,
  onActivate,
  onClear,
  label = "Cash budget breakdown",
}: {
  segments: readonly BudgetRingSegment[];
  selectedId: string | null;
  scheduler: DemandScheduler | null;
  theme: "light" | "dark";
  onHover: (id: string | null) => void;
  onFocus: (id: string | null) => void;
  onActivate: (id: string) => void;
  onClear: () => void;
  label?: string;
}) {
  const light = useRef({ until: 0, id: "" });
  const paintedSegments = segments.length
    ? segments
    : [{ kind: "empty", start: 0, end: 1, color: theme === "light" ? "#DDD9D0" : "#38343E" }];
  const paths: readonly SlugVectorPath[] = paintedSegments.flatMap((segment) => {
    const path = lowerPath(commands(segment), { cubicTolerance: 0.00015 });
    if (!path.bounds) return [];
    const opacity = selectedId && selectedId !== segment.kind ? 0.28 : 1;
    return [
      {
        id: `budget:${segment.kind}`,
        curves: path.curves,
        bounds: path.bounds,
        startColor: rgba(segment.color, opacity * 0.65),
        endColor: rgba(segment.color, opacity),
        gradient: [-1, -1, 1, 1],
        motionWeight: segment.kind === selectedId ? 1 : 0,
      },
    ];
  });
  const { canvasRef, webGpuReady, invalidate } = useSlugSurface(() => paths, scheduler, {
    isAnimating: () =>
      performance.now() < light.current.until &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches,
    motion: (time) => [
      2,
      0,
      matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : Math.max(0, (light.current.until - time) / 300) * 0.35,
      0.3,
    ],
    selection: () => [0, 2, 0, theme === "light" ? 1 : 0],
  });
  const hit = (x: number, y: number, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const px = ((x - rect.left) / rect.width) * 2 - 1;
    const py = 1 - ((y - rect.top) / rect.height) * 2;
    const radius = Math.hypot(px, py);
    if (radius < INNER - 0.06 || radius > OUTER + 0.04) return null;
    const fraction = ((Math.atan2(px, py) + TAU) % TAU) / TAU;
    return (
      segments.find((segment) => fraction >= segment.start && fraction < segment.end)?.kind ?? null
    );
  };
  const inspect = (id: string | null) => {
    onHover(id);
    if (id && id !== light.current.id) {
      light.current = { id, until: performance.now() + 300 };
      invalidate();
    }
  };
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      onClear();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      if (selectedId) {
        event.preventDefault();
        onActivate(selectedId);
      }
      return;
    }
    const direction =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!direction) return;
    event.preventDefault();
    const index = segments.findIndex((segment) => segment.kind === selectedId);
    const next = segments[(index + direction + segments.length) % segments.length];
    if (next) onFocus(next.kind);
  };
  return (
    <div
      {...stylex.props(styles.plot)}
      data-budget-ring
      data-patch-protected="chart"
      data-renderer={webGpuReady ? "typegpu-slug" : "svg-fallback"}
      data-selected-budget={selectedId ?? ""}
      role="group"
      aria-label={label}
      aria-roledescription="interactive ring chart"
      tabIndex={segments.length ? 0 : -1}
      onKeyDown={keyDown}
      onFocus={() => {
        if (!selectedId && segments[0]) onFocus(segments[0].kind);
      }}
      onBlur={() => onFocus(null)}
      onPointerMove={(event) => inspect(hit(event.clientX, event.clientY, event.currentTarget))}
      onPointerLeave={() => {
        onHover(null);
        light.current.id = "";
      }}
      onClick={(event) => {
        if (event.detail === 0) return;
        const id = hit(event.clientX, event.clientY, event.currentTarget);
        if (id) onActivate(id);
      }}
    >
      <canvas
        ref={canvasRef}
        {...stylex.props(styles.layer)}
        aria-hidden="true"
        style={{ visibility: webGpuReady ? "visible" : "hidden" }}
      />
      <svg
        {...stylex.props(styles.layer)}
        viewBox="-1 -1 2 2"
        aria-hidden="true"
        style={{ display: webGpuReady ? "none" : "block" }}
      >
        <g transform="scale(1,-1)">
          {paintedSegments.map((segment) => (
            <path
              key={segment.kind}
              d={pathString(commands(segment))}
              fill={segment.color}
              opacity={selectedId && selectedId !== segment.kind ? 0.28 : 0.9}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}
