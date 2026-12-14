"use client";

import * as stylex from "@stylexjs/stylex";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { DemandScheduler } from "../behaviors/demand-scheduler";
import { useRenderBehaviorWorld } from "../behaviors/render-coordinator";
import { placeLinePopover } from "@yacht-club/behaviors/chart-inspection";
import { useChartInspectionScope } from "@yacht-club/behaviors/chart-inspection/react";
import type { MortgageAssetConvergenceSnapshot } from "../domain/src/mortgage-asset-convergence";
import { currencyDigits, formatMoneyValue } from "../ui/money-input";
import { tokens } from "../ui/tokens.stylex";
import { lowerPath, type PathCommand } from "./vector-path";
import type { SlugVectorPath } from "./slug-vector-renderer";
import { useSlugSurface } from "./use-slug-surface";
import {
  createMortgageAssetChartGeometry,
  type MortgageAssetChartSegment,
} from "./mortgage-asset-chart-geometry";

export type MortgageAssetChartProps = Readonly<{
  snapshot: MortgageAssetConvergenceSnapshot;
  theme: "light" | "dark";
  scheduler: DemandScheduler | null;
  selectedDate: string | null;
  onInspect: (date: string | null) => void;
  onActivate: (date: string) => void;
  className?: string;
  ariaLabel?: string;
  assetsLabel?: string;
  coverageLabel?: string;
}>;

const styles = stylex.create({
  root: {
    display: "grid",
    gridTemplateColumns: "max-content minmax(0, 1fr)",
    columnGap: tokens.space2,
    width: "100%",
    height: 240,
    minHeight: 180,
    position: "relative",
    overflow: "hidden",
  },
  gutter: {
    minWidth: "4.5rem",
    position: "relative",
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    lineHeight: 1,
    color: tokens.colorTextFaint,
  },
  plot: { position: "relative", minWidth: 0, minHeight: 0 },
  canvas: { position: "absolute", inset: 0, width: "100%", height: "100%" },
  svg: { position: "absolute", inset: 0, display: "block", width: "100%", height: "100%" },
  labels: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    userSelect: "none",
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    color: tokens.colorTextFaint,
  },
  yLabel: { position: "absolute", right: 0, transform: "translateY(-50%)", whiteSpace: "nowrap" },
  interaction: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    padding: 0,
    border: 0,
    borderRadius: 0,
    appearance: "none",
    backgroundColor: "transparent",
    cursor: "crosshair",
    touchAction: "pan-y",
    ":focus-visible": { outline: `2px solid ${tokens.colorFocus}`, outlineOffset: -2 },
  },
  tooltip: {
    position: "absolute",
    zIndex: 4,
    top: 0,
    left: 0,
    width: "max-content",
    maxWidth: "calc(100% - 8px)",
    boxSizing: "border-box",
    padding: tokens.space2,
    border: `1px solid ${tokens.colorBorderStrong}`,
    borderRadius: tokens.radiusSm,
    backgroundColor: tokens.colorSurfaceRaised,
    boxShadow: tokens.shadowSurface,
    color: tokens.colorText,
    fontFamily: tokens.fontMono,
    fontSize: "0.6875rem",
    lineHeight: 1.45,
    pointerEvents: "none",
  },
  xLabel: { position: "absolute", bottom: 0, transform: "translateX(-50%)", whiteSpace: "nowrap" },
  grid: { position: "absolute", inset: 0, pointerEvents: "none", zIndex: 1 },
  horizontalGrid: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: "currentColor",
    opacity: 0.35,
  },
  coverageMarker: {
    position: "absolute",
    top: "8%",
    bottom: "8%",
    width: 1,
    backgroundColor: "currentColor",
    opacity: 0.8,
  },
  coverageLabel: {
    position: "absolute",
    top: "2%",
    transform: "translateX(-50%)",
    whiteSpace: "nowrap",
    fontFamily: tokens.fontMono,
    fontSize: "0.5625rem",
  },
  hit: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    fill: "transparent",
    stroke: "none",
    touchAction: "none",
    WebkitTapHighlightColor: "transparent",
  },
  marker: {
    position: "absolute",
    width: "0.75rem",
    height: "0.75rem",
    borderRadius: "50%",
    pointerEvents: "none",
    backgroundColor: "currentColor",
    boxShadow: "0 0 0 0.18rem color-mix(in srgb, currentColor 24%, transparent)",
    transform: "translate(-50%, -50%)",
    zIndex: 3,
  },
  selectionGuide: {
    position: "absolute",
    top: "8%",
    bottom: "8%",
    borderLeftWidth: 1,
    borderLeftStyle: "dotted",
    borderLeftColor: tokens.colorTextMuted,
    opacity: 0.7,
    pointerEvents: "none",
    zIndex: 2,
  },
});

const colors = {
  light: { mortgage: "#ED4B18", assets: "#6435D7" },
  dark: { mortgage: "#FF784F", assets: "#B49AFF" },
} as const;

function rgba(hex: string, alpha: number): readonly [number, number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
    alpha,
  ];
}

function segmentRuns(segments: readonly MortgageAssetChartSegment[]) {
  const runs: MortgageAssetChartSegment[][] = [];
  for (const segment of segments) {
    const run = runs.at(-1);
    if (!run || run.at(-1)!.dateTo !== segment.dateFrom) runs.push([segment]);
    else run.push(segment);
  }
  return runs;
}

function outlineCommands(
  run: readonly MortgageAssetChartSegment[],
  strokePixels: number,
  viewport: Readonly<{ width: number; height: number }>,
): readonly PathCommand[] {
  const points = run.length ? [run[0]!.from, ...run.map((segment) => segment.to)] : [];
  if (points.length < 2) return [];
  const halfWidth = strokePixels;
  const toPixels = (point: { x: number; y: number }) => ({
    x: point.x * viewport.width * 0.5,
    y: point.y * viewport.height * 0.5,
  });
  const pixelPoints = points.map(toPixels);
  const normals = pixelPoints.slice(1).map((point, index) => {
    const previous = pixelPoints[index]!;
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    const length = Math.hypot(dx, dy) || 1;
    return { x: -dy / length, y: dx / length };
  });
  const offsets = (side: number) =>
    pixelPoints.map((point, index) => {
      const before = normals[Math.max(0, index - 1)]!;
      const after = normals[Math.min(normals.length - 1, index)]!;
      if (index === 0 || index === pixelPoints.length - 1) {
        const normal = index === 0 ? after : before;
        return {
          x: point.x + normal.x * halfWidth * side,
          y: point.y + normal.y * halfWidth * side,
        };
      }
      const mx = before.x + after.x;
      const my = before.y + after.y;
      const magnitude = Math.hypot(mx, my);
      if (magnitude < 0.000001)
        return { x: point.x + after.x * halfWidth * side, y: point.y + after.y * halfWidth * side };
      const ux = mx / magnitude;
      const uy = my / magnitude;
      const denominator = ux * after.x + uy * after.y;
      const miter = Math.min(
        halfWidth / Math.max(0.000001, Math.abs(denominator)),
        halfWidth * 2.5,
      );
      return { x: point.x + ux * miter * side, y: point.y + uy * miter * side };
    });
  const outline = [...offsets(1), ...offsets(-1).reverse()];
  const normalized = outline.map((point): readonly [number, number] => [
    (point.x * 2) / Math.max(1, viewport.width),
    (point.y * 2) / Math.max(1, viewport.height),
  ]);
  return [
    { type: "M", to: normalized[0]! },
    ...normalized.slice(1).map((to): PathCommand => ({ type: "L", to })),
    { type: "Z" },
  ];
}

function pathForRun(
  run: readonly MortgageAssetChartSegment[],
  strokePixels: number,
  viewport: Readonly<{ width: number; height: number }>,
): string {
  return outlineCommands(run, strokePixels, viewport)
    .map((command) =>
      command.type === "Z" ? "Z" : `${command.type} ${command.to[0]} ${command.to[1]}`,
    )
    .join(" ");
}

function pathsForSeries(
  segments: readonly MortgageAssetChartSegment[],
  id: string,
  color: string,
  selected: boolean,
  strokePixels: number,
  viewport: Readonly<{ width: number; height: number }>,
): readonly SlugVectorPath[] {
  return segmentRuns(segments)
    .map((run, index) => {
      const lowered = lowerPath(outlineCommands(run, strokePixels, viewport), {
        cubicTolerance: 0.001,
      });
      return {
        id: `mortgage-assets:${id}:${index}`,
        curves: lowered.curves,
        bounds: lowered.bounds!,
        startColor: rgba(color, selected ? 1 : 0.85),
        endColor: rgba(color, selected ? 1 : 0.85),
        gradient: [-1, 0, 1, 0] as const,
        motionWeight: selected ? 1 : 0,
      };
    })
    .filter((path) => Boolean(path.bounds));
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
}

function axisMoney(minor: string, currency: string): string {
  const scale = 10n ** BigInt(currencyDigits(currency));
  const rounded = (BigInt(minor) + scale / 2n) / scale;
  return `${currency} ${rounded.toLocaleString("en-US")}`;
}

function tickValues(maximumMinor: string) {
  const maximum = BigInt(maximumMinor);
  if (maximum <= 0n) return [{ minor: "0", position: 92 }];
  return [0, 1, 2, 3, 4].map((index) => {
    const minor = ((maximum * BigInt(index)) / 4n).toString();
    return { minor, position: 92 - (84 * index) / 4 };
  });
}

export function MortgageAssetChart({
  snapshot,
  theme,
  scheduler,
  selectedDate,
  onInspect,
  onActivate,
  className,
  assetsLabel = "After-tax assets",
  coverageLabel = "Covered",
  ariaLabel = "Mortgage and after-tax assets",
}: MortgageAssetChartProps) {
  const plotRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const leaderRef = useRef<SVGLineElement>(null);
  const [viewport, setViewport] = useState({ width: 1000, height: 240 });
  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    const measure = () => {
      const { width, height } = plot.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      setViewport((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(plot);
    return () => observer.disconnect();
  }, []);
  const geometry = createMortgageAssetChartGeometry(snapshot, viewport);
  const palette = colors[theme];
  const selectedPoint = geometry.points.find((point) => point.date === selectedDate) ?? null;
  const behaviorWorld = useRenderBehaviorWorld();
  const scopeId = useId();
  const { scope, snapshot: inspection } = useChartInspectionScope(scopeId, behaviorWorld);
  useLayoutEffect(() => {
    scope?.setViewport(viewport.width, viewport.height, 32);
    const assets: { id: string; points: { x: number; y: number }[] }[] = [];
    let run: { id: string; points: { x: number; y: number }[] } | null = null;
    geometry.points.forEach((point, index) => {
      if (point.assetsY === null) {
        run = null;
        return;
      }
      if (!run) {
        run = { id: `assets:${index}`, points: [] };
        assets.push(run);
      }
      run.points.push({ x: (point.x + 1) / 2, y: (1 - point.assetsY) / 2 });
    });
    scope?.setGeometry([
      {
        id: "mortgage",
        points: geometry.points.map((point) => ({
          x: (point.x + 1) / 2,
          y: (1 - point.mortgageY) / 2,
        })),
      },
      ...assets,
    ]);
  }, [scope, geometry, viewport]);
  const sampleIndex = inspection.seriesId.startsWith("assets:")
    ? Number(inspection.seriesId.slice("assets:".length)) + inspection.index
    : inspection.index;
  const inspectedPoint = inspection.active ? geometry.points[sampleIndex] : null;
  useLayoutEffect(() => {
    const place = () => {
      const state = scope?.getPosition();
      const plot = plotRef.current;
      const tip = tooltipRef.current;
      if (!state || !plot || !tip || !inspectedPoint) return;
      const width = plot.clientWidth,
        height = plot.clientHeight;
      const x = state.normalizedX * width,
        y = state.normalizedY * height;
      const result = placeLinePopover(
        { x, y, tangentX: state.tangentX, tangentY: state.tangentY },
        { width, height },
        { width: tip.offsetWidth, height: tip.offsetHeight },
      );
      tip.style.transform = `translate3d(${result.left}px, ${result.top}px, 0)`;
      if (markerRef.current) {
        markerRef.current.style.left = `${x}px`;
        markerRef.current.style.top = `${y}px`;
      }
      leaderRef.current?.setAttribute("x1", String(x / width));
      leaderRef.current?.setAttribute("y1", String(y / height));
      leaderRef.current?.setAttribute("x2", String(result.endX / width));
      leaderRef.current?.setAttribute("y2", String(result.endY / height));
    };
    place();
    return scope?.subscribePosition(place);
  }, [scope, inspection, inspectedPoint]);
  const { canvasRef, webGpuReady, webGpuUnavailable } = useSlugSurface(
    (height, width) => {
      // Slug receives backing-store pixels; visual stroke widths use CSS pixels.
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      const display = { width: width / pixelRatio, height: height / pixelRatio };
      const next = createMortgageAssetChartGeometry(snapshot, display);
      return [
        ...pathsForSeries(
          next.mortgage,
          "mortgage",
          palette.mortgage,
          Boolean(selectedDate),
          next.strokePixels,
          display,
        ),
        ...pathsForSeries(
          next.assets,
          "assets",
          palette.assets,
          Boolean(selectedDate),
          next.strokePixels,
          display,
        ),
      ];
    },
    scheduler,
    {
      selection: () => [selectedPoint?.x ?? 0, 0.12, selectedPoint ? 1 : 0, 0],
    },
  );
  const currency = snapshot.currency ?? "USD";
  const ticks = tickValues(geometry.maximumMinor);
  const coveragePoint =
    snapshot.firstObservedCoverageOn === null
      ? null
      : (geometry.points.find((point) => point.date === snapshot.firstObservedCoverageOn) ?? null);
  const dates =
    geometry.points.length > 1 ? [geometry.points[0]!, geometry.points.at(-1)!] : geometry.points;
  const selectionMarkers: readonly (readonly [string, number | null, string])[] = selectedPoint
    ? [
        ["mortgage", selectedPoint.mortgageY, palette.mortgage],
        ["assets", selectedPoint.assetsY, palette.assets],
      ]
    : [];
  const inspectPointer = (event: {
    clientX: number;
    clientY: number;
    currentTarget: HTMLDivElement;
  }) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    scope?.inspect(
      (event.clientX - bounds.left) / bounds.width,
      (event.clientY - bounds.top) / bounds.height,
      "pointer",
    );
    const position = scope?.getPosition();
    const index = position
      ? position.seriesId.startsWith("assets:")
        ? Number(position.seriesId.slice("assets:".length)) + position.index
        : position.index
      : -1;
    onInspect(position?.active ? (geometry.points[index]?.date ?? null) : null);
  };
  const activeIndex = inspectedPoint ? sampleIndex : -1;
  return (
    <div
      className={[stylex.props(styles.root).className, className].filter(Boolean).join(" ")}
      data-mortgage-asset-chart=""
      data-patch-protected="chart"
      data-renderer={webGpuReady ? "typegpu-slug" : "svg-fallback"}
      role="group"
      aria-label={ariaLabel}
    >
      <div {...stylex.props(styles.gutter)} aria-hidden="true">
        {ticks.map((tick) => (
          <span
            key={tick.position}
            {...stylex.props(styles.yLabel)}
            style={{ top: `${tick.position}%` }}
          >
            {axisMoney(tick.minor, currency)}
          </span>
        ))}
      </div>
      <div ref={plotRef} {...stylex.props(styles.plot)}>
        <canvas
          ref={canvasRef}
          {...stylex.props(styles.canvas)}
          aria-hidden="true"
          data-renderer="typegpu-slug"
          style={{ visibility: webGpuReady ? "visible" : "hidden" }}
        />
        <div
          {...stylex.props(styles.grid)}
          style={{ color: theme === "dark" ? "#655F6D" : "#9D9588" }}
          aria-hidden="true"
        >
          {ticks.map((tick) => (
            <span
              key={`grid-${tick.position}`}
              {...stylex.props(styles.horizontalGrid)}
              style={{ top: `${tick.position}%` }}
            />
          ))}
          {coveragePoint && (
            <>
              <span
                {...stylex.props(styles.coverageMarker)}
                style={{
                  left: `${((coveragePoint.x + 1) / 2) * 100}%`,
                  color: theme === "dark" ? "#e9f238" : "#777c00",
                }}
              />
              <span
                {...stylex.props(styles.coverageLabel)}
                style={{
                  left: `clamp(4.5rem, ${((coveragePoint.x + 1) / 2) * 100}%, calc(100% - 4.5rem))`,
                  color: theme === "dark" ? "#e9f238" : "#777c00",
                }}
              >
                {coverageLabel} {dateLabel(coveragePoint.date)}
              </span>
            </>
          )}
        </div>
        <svg
          {...stylex.props(styles.svg)}
          viewBox="-1 -1 2 2"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{ display: "block" }}
          data-webgpu-fallback={webGpuUnavailable ? "unavailable" : "loading"}
        >
          <g transform="scale(1 -1)" style={{ visibility: webGpuReady ? "hidden" : "visible" }}>
            {segmentRuns(geometry.mortgage).map((run, index) => (
              <path
                key={`m-${index}`}
                d={pathForRun(run, geometry.strokePixels, viewport)}
                fill={palette.mortgage}
                opacity={
                  selectedDate &&
                  !run.some(
                    (segment) =>
                      segment.dateFrom === selectedDate || segment.dateTo === selectedDate,
                  )
                    ? 0.48
                    : 1
                }
              />
            ))}
            {segmentRuns(geometry.assets).map((run, index) => (
              <path
                key={`a-${index}`}
                d={pathForRun(run, geometry.strokePixels, viewport)}
                fill={palette.assets}
                opacity={
                  selectedDate &&
                  !run.some(
                    (segment) =>
                      segment.dateFrom === selectedDate || segment.dateTo === selectedDate,
                  )
                    ? 0.48
                    : 1
                }
              />
            ))}
          </g>
        </svg>
        <div
          tabIndex={0}
          role="application"
          aria-label={`${ariaLabel}; use arrow keys to inspect dates`}
          data-chart-inspection=""
          {...stylex.props(styles.interaction)}
          onPointerEnter={inspectPointer}
          onPointerMove={inspectPointer}
          onPointerDown={inspectPointer}
          onPointerUp={(event) => {
            const point = scope?.getPosition();
            const date = point?.active
              ? geometry.points[
                  point.seriesId.startsWith("assets:")
                    ? Number(point.seriesId.slice("assets:".length)) + point.index
                    : point.index
                ]?.date
              : null;
            if (date) onActivate(date);
            if (event.pointerType !== "mouse") {
              scope?.clear();
              onInspect(null);
            }
          }}
          onPointerLeave={() => {
            scope?.clear();
            onInspect(null);
          }}
          onPointerCancel={() => {
            scope?.clear();
            onInspect(null);
          }}
          onFocus={(event) => {
            if (event.currentTarget.matches(":focus-visible") && geometry.points[0])
              scope?.inspect(
                (geometry.points[0]!.x + 1) / 2,
                (1 - geometry.points[0]!.mortgageY) / 2,
                "keyboard",
              );
          }}
          onBlur={() => {
            scope?.clear();
            onInspect(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              scope?.clear();
              onInspect(null);
              return;
            }
            const delta =
              event.key === "ArrowRight" || event.key === "ArrowDown"
                ? 1
                : event.key === "ArrowLeft" || event.key === "ArrowUp"
                  ? -1
                  : 0;
            if (!delta && event.key !== "Home" && event.key !== "End") return;
            event.preventDefault();
            const index =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? geometry.points.length - 1
                  : Math.max(
                      0,
                      Math.min(
                        geometry.points.length - 1,
                        (activeIndex < 0 ? 0 : activeIndex) + delta,
                      ),
                    );
            const point = geometry.points[index];
            if (point) {
              scope?.inspect((point.x + 1) / 2, (1 - point.mortgageY) / 2, "keyboard");
              onInspect(point.date);
            }
          }}
        />
        {inspection.active && inspectedPoint && (
          <>
            <svg
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                pointerEvents: "none",
                zIndex: 3,
              }}
            >
              <line
                ref={leaderRef}
                stroke={theme === "dark" ? "#F4F1E9" : "#17151B"}
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <span
              ref={markerRef}
              aria-hidden="true"
              {...stylex.props(styles.marker)}
              style={{
                left: 0,
                top: 0,
                color: inspection.seriesId.startsWith("assets:")
                  ? palette.assets
                  : palette.mortgage,
                border: `1px solid ${theme === "dark" ? "#F4F1E9" : "#17151B"}`,
              }}
            />
            <div ref={tooltipRef} role="tooltip" {...stylex.props(styles.tooltip)}>
              <strong>{dateLabel(inspectedPoint.date)}</strong>
              <span style={{ display: "block" }}>
                Mortgage · {formatMoneyValue(snapshot.samples[sampleIndex]!.mortgagePrincipal)}
              </span>
              {snapshot.samples[sampleIndex]?.afterTaxAssets && (
                <span style={{ display: "block" }}>
                  {assetsLabel} · {formatMoneyValue(snapshot.samples[sampleIndex]!.afterTaxAssets!)}
                </span>
              )}
            </div>
          </>
        )}
        {selectedPoint && (
          <>
            <span
              {...stylex.props(styles.selectionGuide)}
              aria-hidden="true"
              style={{ left: `${((selectedPoint.x + 1) / 2) * 100}%` }}
            />
            {selectionMarkers.map(([series, y, color]) =>
              y === null ? null : (
                <span
                  key={series}
                  data-selection-marker={series}
                  {...stylex.props(styles.marker)}
                  aria-hidden="true"
                  style={{
                    left: `${((selectedPoint.x + 1) / 2) * 100}%`,
                    top: `${((1 - y) / 2) * 100}%`,
                    color,
                  }}
                />
              ),
            )}
          </>
        )}
        <div {...stylex.props(styles.labels)} aria-hidden="true">
          {dates.map((point, index) => (
            <span
              key={point.date}
              {...stylex.props(styles.xLabel)}
              style={{
                left: `${((point.x + 1) / 2) * 100}%`,
                transform:
                  index === 0
                    ? "translateX(0)"
                    : index === dates.length - 1
                      ? "translateX(-100%)"
                      : "translateX(-50%)",
              }}
            >
              {dateLabel(point.date)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
