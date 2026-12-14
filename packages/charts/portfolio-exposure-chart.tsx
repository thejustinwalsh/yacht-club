"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createAllocationSelectionScope } from "../behaviors/selection";
import type { DemandScheduler } from "../behaviors/demand-scheduler";
import { useSlugSurface } from "./use-slug-surface";
import { lowerPath, type PathCommand } from "./vector-path";
import type { SlugVectorPath } from "./slug-vector-renderer";
import { formatMoneyValue } from "../ui/money-input";
import * as stylex from "@stylexjs/stylex";
import { tokens } from "../ui/tokens.stylex";

const styles = stylex.create({
  interaction: {
    outline: "none",
    ":focus-visible": { boxShadow: `inset 0 -2px 0 ${tokens.colorFocus}` },
  },
});

export type PortfolioExposureRow = Readonly<{
  id: string;
  label: string;
  /** Exact non-negative minor-unit value for one currency. */
  minor: string;
}>;

export type PortfolioExposureChartProps = Readonly<{
  rows: readonly PortfolioExposureRow[];
  currency: string;
  selectedId: string | null;
  scheduler: DemandScheduler | null;
  theme: "light" | "dark";
  onInspect: (id: string | null) => void;
  onActivate: (id: string) => void;
}>;

const MAX_ROWS = 12;
const SCALE = 1_000_000_000_000n;
const COLORS = {
  light: ["#e65f2b", "#7043d6", "#9cbd22", "#b9b1c1", "#bd3f79", "#198b9b"],
  dark: ["#ff784f", "#a88bff", "#c5e94a", "#77717e", "#f070a6", "#58cad0"],
} as const;

const reducedMotionQuery = () => window.matchMedia("(prefers-reduced-motion: reduce)");
const subscribeReducedMotion = (listener: () => void) => {
  const query = reducedMotionQuery();
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};
const getReducedMotionSnapshot = () => reducedMotionQuery().matches;

export function portfolioExposureColors(theme: "light" | "dark"): readonly string[] {
  return COLORS[theme];
}

type Segment = Readonly<{
  id: string;
  label: string;
  minor: bigint;
  start: number;
  end: number;
  color: string;
}>;

function segmentsFor(
  rows: readonly PortfolioExposureRow[],
  theme: "light" | "dark",
): readonly Segment[] {
  if (rows.length > MAX_ROWS) throw new Error(`Portfolio exposure is bounded to ${MAX_ROWS} rows.`);
  if (new Set(rows.map((row) => row.id)).size !== rows.length || rows.some((row) => !row.id))
    throw new Error("Portfolio exposure rows require unique non-empty IDs.");
  const parsed = rows
    .map((row, paletteIndex) => {
      if (!/^(0|[1-9]\d*)$/.test(row.minor))
        throw new Error("Exposure values must be non-negative integer minor units.");
      return { id: row.id, label: row.label, minor: BigInt(row.minor), paletteIndex };
    })
    .filter((row) => row.minor > 0n);
  const total = parsed.reduce((sum, row) => sum + row.minor, 0n);
  if (total === 0n) return [];
  let cursor = 0n;
  const palette = portfolioExposureColors(theme);
  return parsed.map((row, index) => {
    const start = Number((cursor * SCALE) / total) / Number(SCALE);
    cursor += row.minor;
    const end = index === parsed.length - 1 ? 1 : Number((cursor * SCALE) / total) / Number(SCALE);
    return { ...row, start, end, color: palette[row.paletteIndex % palette.length]! };
  });
}

function rect(left: number, right: number, top: number, bottom: number): readonly PathCommand[] {
  return [
    { type: "M", to: [left, top] },
    { type: "L", to: [right, top] },
    { type: "L", to: [right, bottom] },
    { type: "L", to: [left, bottom] },
    { type: "Z" },
  ];
}

function hexRgba(hex: string, alpha: number): readonly [number, number, number, number] {
  const red = parseInt(hex.slice(1, 3), 16) / 255;
  const green = parseInt(hex.slice(3, 5), 16) / 255;
  const blue = parseInt(hex.slice(5, 7), 16) / 255;
  return [red, green, blue, alpha];
}

function makePaths(
  segments: readonly Segment[],
  selectedId: string | null,
  theme: "light" | "dark",
): readonly SlugVectorPath[] {
  const paths: SlugVectorPath[] = [];
  for (const segment of segments) {
    const selected = selectedId === segment.id;
    const segmentWidth = (segment.end - segment.start) * 1.88;
    const inset = Math.min(0.006, segmentWidth * 0.08);
    const left = -0.94 + segment.start * 1.88 + inset;
    const right = -0.94 + segment.end * 1.88 - inset;
    if (right <= left) continue;
    const lowered = lowerPath(rect(left, right, -0.42, 0.42));
    if (!lowered.bounds) continue;
    paths.push({
      id: `exposure:${segment.id}`,
      curves: lowered.curves,
      bounds: lowered.bounds,
      startColor: hexRgba(segment.color, selected ? 1 : 0.86),
      endColor: hexRgba(segment.color, selected ? 1 : 0.86),
      gradient: [left, 0, right, 0],
      motionWeight: selected ? 1 : 0,
    });
    if (selected) {
      const rim = lowerPath(rect(left, right, 0.42, 0.5));
      if (rim.bounds)
        paths.push({
          id: `exposure-rim:${segment.id}`,
          curves: rim.curves,
          bounds: rim.bounds,
          startColor: hexRgba(theme === "dark" ? "#ffffff" : "#21172b", 0.65),
          endColor: hexRgba(theme === "dark" ? "#ffffff" : "#21172b", 0.65),
          gradient: [left, 0, right, 0],
          motionWeight: 2,
        });
    }
  }
  return paths;
}

function formatMinor(minor: bigint, currency: string): string {
  return formatMoneyValue({ minor: String(minor), currency });
}

/** Compact 100%-of-priced-subtotal exposure strip. DOM owns values and interaction; Slug paints only the marks. */
export function PortfolioExposureChart({
  rows,
  currency,
  selectedId,
  scheduler,
  theme,
  onInspect,
  onActivate,
}: PortfolioExposureChartProps) {
  const instanceId = useId();
  const normalized = useMemo(() => segmentsFor(rows, theme), [rows, theme]);
  const targetSignature = JSON.stringify(normalized.map((segment) => segment.id));
  const targetIds = useMemo(() => JSON.parse(targetSignature) as string[], [targetSignature]);
  const [scope, setScope] = useState<ReturnType<typeof createAllocationSelectionScope> | null>(
    null,
  );
  const systemReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const lastInspectionRef = useRef<string | null>(null);
  const lightRef = useRef({ start: 0, until: 0, from: 0, to: 0 });

  useEffect(() => {
    const next = createAllocationSelectionScope(`portfolio-exposure-${instanceId}`);
    setScope(next);
    return () => next.dispose();
  }, [instanceId]);
  useEffect(() => {
    if (!scope) return;
    const bindings = targetIds.map((id) => scope.attach(id, []));
    return () => bindings.forEach((binding) => binding.dispose());
  }, [scope, targetIds]);

  const selection = useSyncExternalStore(
    scope?.subscribe ?? (() => () => {}),
    scope?.getSnapshot ?? (() => EMPTY_SELECTION),
    () => EMPTY_SELECTION,
  );
  const inspectedId = selection.selectedId;
  const visualSelectedId = inspectedId ?? selectedId;
  const inspected = normalized.find((segment) => segment.id === inspectedId) ?? null;
  const paint = (_height: number, _width: number): readonly SlugVectorPath[] =>
    makePaths(normalized, visualSelectedId, theme);
  const { canvasRef, webGpuReady, webGpuUnavailable, invalidate } = useSlugSurface(
    paint,
    scheduler,
    {
      isAnimating: () => !getReducedMotionSnapshot() && performance.now() < lightRef.current.until,
      motion: (time) => {
        const { start, until, from, to } = lightRef.current;
        if (getReducedMotionSnapshot() || until <= start || time >= until) return [2, 2, 0, 0.16];
        const progress = Math.max(0, Math.min(1, (time - start) / (until - start)));
        const strength = Math.sin(progress * Math.PI) ** 1.35 * 0.8;
        return [2, from + (to - from) * progress, strength, 0.12];
      },
      selection: () => {
        const highlighted = normalized.find((segment) => segment.id === visualSelectedId);
        if (!highlighted) return [0, 0.14, 0, theme === "light" ? 1 : 0];
        const center = -0.94 + ((highlighted.start + highlighted.end) / 2) * 1.88;
        const radius = Math.max(0.004, ((highlighted.end - highlighted.start) * 1.88) / 2);
        return [center, radius, 0.18, theme === "light" ? 1 : 0];
      },
    },
  );
  const label =
    normalized.length === 0 ? "No priced holdings" : "Portfolio exposure by priced value";
  const reportInspection = (id: string | null, time: number) => {
    if (lastInspectionRef.current === id) return;
    lastInspectionRef.current = id;
    onInspect(id);
    const segment = normalized.find((item) => item.id === id);
    if (segment && !systemReducedMotion) {
      const middle = (segment.start + segment.end) / 2;
      lightRef.current = {
        start: time,
        until: time + 360,
        from: -0.94 + (segment.start + middle * 0.18) * 1.88,
        to: -0.94 + (segment.end - (segment.end - middle) * 0.18) * 1.88,
      };
      invalidate();
    }
  };

  const resolveAt = (clientX: number) => {
    const bounds = rootRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0 || normalized.length === 0) return null;
    const viewportPosition = (clientX - bounds.left) / bounds.width;
    const position = Math.max(0, Math.min(1, (viewportPosition - 0.03) / 0.94));
    return (
      normalized.find((segment) => position >= segment.start && position < segment.end) ??
      normalized.at(-1)!
    );
  };
  const inspectAt = (clientX: number, time: number) => {
    const target = resolveAt(clientX);
    if (!target) return;
    scope?.pin(null);
    scope?.focus(null);
    scope?.hover(target.id);
    reportInspection(target.id, time);
  };
  const moveFocus = (direction: -1 | 1, time: number) => {
    if (normalized.length === 0) return;
    const current = normalized.findIndex((segment) => segment.id === inspectedId);
    const index =
      current < 0
        ? direction > 0
          ? 0
          : normalized.length - 1
        : Math.max(0, Math.min(normalized.length - 1, current + direction));
    const target = normalized[index]!;
    scope?.pin(null);
    scope?.focus(target.id);
    reportInspection(target.id, time);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      moveFocus(1, event.timeStamp);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      moveFocus(-1, event.timeStamp);
    } else if (event.key === "Enter" && inspected) {
      event.preventDefault();
      scope?.pin(inspected.id);
      onActivate(inspected.id);
    } else if (event.key === "Escape") {
      scope?.clear();
      reportInspection(null, event.timeStamp);
    }
  };
  const renderer = webGpuReady ? "typegpu-slug" : "svg-fallback";

  return (
    <div
      ref={rootRef}
      {...stylex.props(styles.interaction)}
      data-portfolio-exposure=""
      data-patch-protected="chart"
      data-renderer={renderer}
      data-webgpu-unavailable={webGpuUnavailable ? "true" : "false"}
      role="group"
      aria-label={label}
      aria-roledescription="interactive portfolio exposure chart"
      aria-describedby={`${instanceId}-readout`}
      tabIndex={normalized.length ? 0 : -1}
      onPointerMove={(event) => inspectAt(event.clientX, event.timeStamp)}
      onPointerDown={(event) => inspectAt(event.clientX, event.timeStamp)}
      onPointerLeave={(event) => {
        scope?.hover(null);
        if (selection.source === "hover") {
          reportInspection(null, event.timeStamp);
        }
      }}
      onFocus={(event) => {
        if (!inspected && normalized[0]) {
          scope?.focus(normalized[0].id);
          reportInspection(normalized[0].id, event.timeStamp);
        }
      }}
      onBlur={() => {
        scope?.focus(null);
      }}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        if (event.detail === 0) return;
        const target = resolveAt(event.clientX);
        if (target) {
          reportInspection(target.id, event.timeStamp);
          scope?.pin(target.id);
          onActivate(target.id);
        }
      }}
      style={{
        position: "relative",
        width: "100%",
        height: 72,
        outlineOffset: 3,
        touchAction: "pan-y",
        cursor: normalized.length ? "crosshair" : "default",
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-renderer="pending"
        data-draw-count="0"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: 48,
          visibility: webGpuReady ? "visible" : "hidden",
        }}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 1000 48"
        preserveAspectRatio="none"
        data-renderer="svg-fallback"
        data-webgpu-fallback={webGpuUnavailable ? "unavailable" : "waiting"}
        style={{ display: webGpuReady ? "none" : "block", width: "100%", height: 48 }}
      >
        {normalized.length ? (
          <rect
            x="30"
            y="13.92"
            width="940"
            height="20.16"
            fill={theme === "dark" ? "#322d38" : "#e5e0e9"}
          />
        ) : null}
        {normalized.map((segment) => {
          const x = 30 + segment.start * 940;
          const width = Math.max(0, (segment.end - segment.start) * 940);
          const gap = Math.min(3, width * 0.08);
          const active = visualSelectedId === segment.id;
          return width > 0 ? (
            <g key={segment.id}>
              <rect
                x={x + gap}
                y="13.92"
                width={Math.max(0, width - gap * 2)}
                height="20.16"
                fill={segment.color}
                opacity={active ? 1 : 0.86}
              />
              {active ? (
                <rect
                  x={x + gap}
                  y="12"
                  width={Math.max(0, width - gap * 2)}
                  height="1.92"
                  fill={theme === "dark" ? "#ffffff" : "#21172b"}
                  opacity="0.65"
                />
              ) : null}
            </g>
          ) : null;
        })}
      </svg>
      <div
        aria-live="polite"
        aria-atomic="true"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 3,
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          font: "500 12px/1.3 Inter, sans-serif",
          color: theme === "dark" ? "#f1edf5" : "#28232d",
        }}
      >
        <span id={`${instanceId}-readout`}>
          {inspected?.label ?? (normalized.length ? "" : "No priced holdings")}
        </span>
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", whiteSpace: "nowrap" }}>
          {inspected ? formatMinor(inspected.minor, currency) : ""}
        </span>
      </div>
    </div>
  );
}

const EMPTY_SELECTION = Object.freeze({
  scopeId: "",
  hoveredId: null,
  focusedId: null,
  pinnedId: null,
  selectedId: null,
  source: null,
  revision: 0,
});
