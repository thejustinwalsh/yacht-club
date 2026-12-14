"use client";

import { useEffect, useLayoutEffect, useMemo, useId, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { DemandScheduler } from "../behaviors/demand-scheduler";
import { useRenderBehaviorWorld } from "../behaviors/render-coordinator";
import { placeLinePopover } from "@yacht-club/behaviors/chart-inspection";
import { useChartInspectionScope } from "@yacht-club/behaviors/chart-inspection/react";
import type { FixedRateMortgageProjection } from "../domain/src/mortgage-projection";
import { currencyDigits, formatMoneyValue } from "../ui/money-input";
import { tokens } from "../ui/tokens.stylex";
import { lowerPath, type PathCommand } from "./vector-path";
import type { SlugVectorPath } from "./slug-vector-renderer";
import { useSlugSurface } from "./use-slug-surface";
import {
  createMortgagePayoffGeometry,
  type MortgagePayoffViewport,
  type MortgagePayoffGeometry,
  type MortgagePayoffSeries,
} from "./mortgage-payoff-geometry";

export type MortgagePayoffChartProps = Readonly<{
  baseline: FixedRateMortgageProjection;
  accelerated: FixedRateMortgageProjection;
  theme: "light" | "dark";
  scheduler: DemandScheduler | null;
  selected: "baseline" | "accelerated" | null;
  height?: number;
  className?: string;
  ariaLabel?: string;
  onInspectSeries?: (series: "baseline" | "accelerated", action: "hover" | "focus" | "pin") => void;
}>;

const styles = stylex.create({
  root: {
    containerName: "mortgage-payoff-chart",
    containerType: "inline-size",
    display: "grid",
    gridTemplateColumns: "max-content minmax(0, 1fr)",
    gridTemplateRows: "minmax(0, 1fr)",
    columnGap: tokens.space2,
    position: "relative",
    width: "100%",
    minHeight: 0,
    height: 300,
    overflow: "hidden",
  },
  gutter: {
    minHeight: 0,
    position: "relative",
    minWidth: "4.5rem",
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    lineHeight: 1,
    "@container mortgage-payoff-chart (max-width: 28rem)": {
      fontSize: "0.5625rem",
      minWidth: "3.75rem",
    },
  },
  plot: { position: "relative", minHeight: 0, minWidth: 0, height: "100%" },
  canvas: { position: "absolute", inset: 0, width: "100%", height: "100%" },
  svg: { display: "block", width: "100%", height: "100%" },
  grid: { position: "absolute", inset: 0, pointerEvents: "none" },
  horizontalGrid: {
    position: "absolute",
    left: "5%",
    right: "5%",
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: "currentColor",
    opacity: 0.35,
  },
  verticalGrid: {
    position: "absolute",
    top: "7%",
    bottom: "7%",
    borderLeftWidth: 1,
    borderLeftStyle: "solid",
    borderLeftColor: "currentColor",
    opacity: 0.25,
  },
  labels: {
    position: "absolute",
    inset: 0,
    color: "currentColor",
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    lineHeight: 1,
    pointerEvents: "none",
    userSelect: "none",
  },
  yLabel: {
    position: "absolute",
    right: 0,
    transform: "translateY(-50%)",
    whiteSpace: "nowrap",
  },
  xLabel: {
    position: "absolute",
    bottom: 0,
    transform: "translateX(-50%)",
    whiteSpace: "nowrap",
    "@container mortgage-payoff-chart (max-width: 28rem)": {
      lineHeight: 1.1,
      maxWidth: "4.25rem",
      textAlign: "center",
      whiteSpace: "normal",
    },
  },
  points: { position: "absolute", inset: 0, pointerEvents: "none" },
  interactionPlane: {
    appearance: "none",
    backgroundColor: "transparent",
    borderWidth: 0,
    borderStyle: "none",
    outline: "none",
    boxShadow: "none",
    borderRadius: 0,
    touchAction: "pan-y",
    cursor: "crosshair",
    height: "100%",
    inset: 0,
    margin: 0,
    padding: 0,
    pointerEvents: "auto",
    position: "absolute",
    width: "100%",
    ":focus-visible": {
      outlineColor: tokens.colorAccent,
      outlineOffset: 2,
      outlineStyle: "solid",
      outlineWidth: 2,
    },
  },
  pointTooltip: {
    backgroundColor: tokens.colorSurfaceRaised,
    borderColor: tokens.colorBorderStrong,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    boxShadow: tokens.shadowSurface,
    color: tokens.colorText,
    fontFamily: tokens.fontMono,
    fontSize: "0.7rem",
    left: 0,
    maxWidth: "calc(100% - 8px)",
    width: "max-content",
    boxSizing: "border-box",
    padding: tokens.space2,
    pointerEvents: "none",
    position: "absolute",
    top: 0,
    whiteSpace: "normal",
    zIndex: 3,
  },
});

const colors = {
  light: {
    baseline: "#ED4B18",
    accelerated: "#6435D7",
    grid: "#9D9588",
    text: "#5F5965",
  },
  dark: {
    baseline: "#FF784F",
    accelerated: "#B49AFF",
    grid: "#655F6D",
    text: "#B8B1BE",
  },
} as const;

const STROKE_HALF_WIDTH_PX = 1.5;

function rgba(hex: string, alpha: number): readonly [number, number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
    alpha,
  ];
}

function strokeCommands(
  segment: MortgagePayoffSeries["segments"][number],
  widthPixels: number,
  viewport: MortgagePayoffViewport,
): readonly PathCommand[] {
  const dx = segment.to.x - segment.from.x;
  const dy = segment.to.y - segment.from.y;
  // Coordinates are in a -1..1 viewBox that is stretched to the plot. Build
  // the normal in screen pixels first, then map it back to normalized space;
  // this keeps dashes and strokes the same physical size at every aspect.
  const pixelDx = dx * (viewport.width / 2);
  const pixelDy = dy * (viewport.height / 2);
  const length = Math.hypot(pixelDx, pixelDy) || 1;
  const pixelNx = (-pixelDy / length) * widthPixels;
  const pixelNy = (pixelDx / length) * widthPixels;
  const nx = (pixelNx * 2) / Math.max(1, viewport.width);
  const ny = (pixelNy * 2) / Math.max(1, viewport.height);
  return [
    { type: "M", to: [segment.from.x + nx, segment.from.y + ny] },
    { type: "L", to: [segment.to.x + nx, segment.to.y + ny] },
    { type: "L", to: [segment.to.x - nx, segment.to.y - ny] },
    { type: "L", to: [segment.from.x - nx, segment.from.y - ny] },
    { type: "Z" },
  ];
}

function seriesPaths(
  series: MortgagePayoffSeries,
  color: string,
  selected: boolean,
  viewport: MortgagePayoffViewport,
): readonly SlugVectorPath[] {
  const paths: SlugVectorPath[] = [];
  const maxSegmentsPerPath = 120;
  let commands: PathCommand[] = [];
  let chunk = 0;
  const flush = () => {
    if (commands.length === 0) return;
    const lowered = lowerPath(commands, { cubicTolerance: 0.001 });
    if (lowered.bounds) {
      paths.push({
        id: `mortgage:${series.id}:${chunk++}`,
        curves: lowered.curves,
        bounds: lowered.bounds,
        startColor: rgba(color, selected ? 1 : 0.58),
        endColor: rgba(color, selected ? 1 : 0.58),
        gradient: [-1, 0, 1, 0],
      });
    }
    commands = [];
  };
  let count = 0;
  for (const segment of series.segments) {
    if (segment.drawn) {
      commands.push(...strokeCommands(segment, STROKE_HALF_WIDTH_PX, viewport));
      count += 1;
    }
    if (count >= maxSegmentsPerPath) {
      flush();
      count = 0;
    }
  }
  flush();
  return paths;
}

function paintGeometry(
  geometry: MortgagePayoffGeometry,
  theme: "light" | "dark",
  selected: MortgagePayoffChartProps["selected"],
  height: number,
  width: number,
): readonly SlugVectorPath[] {
  const palette = colors[theme];
  return [
    ...seriesPaths(
      geometry.series.baseline,
      palette.baseline,
      selected === null || selected === "baseline",
      { width, height },
    ),
    ...seriesPaths(
      geometry.series.accelerated,
      palette.accelerated,
      selected === null || selected === "accelerated",
      { width, height },
    ),
  ];
}

function dateLabel(value: string): string {
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function axisMoney(minor: string, currency: string): string {
  const digits = currencyDigits(currency);
  const scale = 10n ** BigInt(digits);
  const value = BigInt(minor);
  const absolute = value < 0n ? -value : value;
  const rounded = (absolute + scale / 2n) / scale;
  return `${value < 0n ? "−" : ""}${currency} ${rounded.toLocaleString("en-US")}`;
}

function principalTicks(projection: FixedRateMortgageProjection, openingMinor: string) {
  const opening = BigInt(openingMinor);
  return [0, 1, 2, 3, 4].map((index) => ({
    label: axisMoney(
      ((opening * BigInt(4 - index)) / 4n).toString(),
      projection.rows[0]?.openingPrincipal.currency ?? "USD",
    ),
    position: 7 + (86 * index) / 4,
  }));
}

function timelineTicks(projection: FixedRateMortgageProjection, maxMonths: number) {
  const rows = projection.rows;
  if (rows.length === 0) return [{ label: "Before schedule", position: 5 }];
  const paymentIndexes = [...new Set([Math.round(maxMonths / 2), maxMonths])].filter(
    (index) => index > 0,
  );
  return [
    { label: "Start", position: 5 },
    ...paymentIndexes.map((paymentIndex) => ({
      label: dateLabel(rows[paymentIndex - 1]!.paymentOn),
      position: 5 + (90 * paymentIndex) / maxMonths,
    })),
  ].filter((tick, index, ticks) => index === 0 || tick.label !== ticks[index - 1]!.label);
}

export function MortgagePayoffChart({
  baseline,
  accelerated,
  theme,
  scheduler,
  selected,
  height = 300,
  className,
  ariaLabel = "Mortgage payoff comparison",
  onInspectSeries,
}: MortgagePayoffChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const [svgViewport, setSvgViewport] = useState({ width: 1000, height: 1000 });
  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    const resize = () => {
      const bounds = plot.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0)
        setSvgViewport({ width: bounds.width, height: bounds.height });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(plot);
    return () => observer.disconnect();
  }, []);
  const geometry = useMemo(
    () => createMortgagePayoffGeometry(baseline, accelerated, svgViewport),
    [baseline, accelerated, svgViewport],
  );
  const rootClassName = stylex.props(styles.root).className;
  const { canvasRef, webGpuReady, webGpuUnavailable } = useSlugSurface((height, width) => {
    // The surface supplies backing-store pixels; dash/stroke sizes are CSS
    // pixels so high-density displays match the SVG fallback.
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const viewport: MortgagePayoffViewport = {
      width: width / pixelRatio,
      height: height / pixelRatio,
    };
    return paintGeometry(
      createMortgagePayoffGeometry(baseline, accelerated, viewport),
      theme,
      selected,
      viewport.height,
      viewport.width,
    );
  }, scheduler);
  const palette = colors[theme];
  const axisProjection = baseline.rows.length >= accelerated.rows.length ? baseline : accelerated;
  const yTicks = principalTicks(axisProjection, geometry.openingPrincipalMinor);
  const xTicks = timelineTicks(axisProjection, geometry.maxMonths);
  const behaviorWorld = useRenderBehaviorWorld();
  const scopeId = useId();
  const tooltipRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<SVGCircleElement>(null);
  const leaderRef = useRef<SVGLineElement>(null);
  const { scope: inspectionScope, snapshot: inspection } = useChartInspectionScope(
    scopeId,
    behaviorWorld,
  );
  useEffect(() => {
    if (!inspectionScope) return;
    const clear = () => {
      if (inspectionScope.getSnapshot().source === "touch") inspectionScope.clear();
    };
    const clearOutsidePointer = (event: PointerEvent) => {
      const chart = chartRef.current;
      if (chart && event.target instanceof Node && !chart.contains(event.target)) clear();
    };
    document.addEventListener("pointerdown", clearOutsidePointer, true);
    document.addEventListener("scroll", clear, true);
    window.addEventListener("blur", clear);
    return () => {
      document.removeEventListener("pointerdown", clearOutsidePointer, true);
      document.removeEventListener("scroll", clear, true);
      window.removeEventListener("blur", clear);
    };
  }, [inspectionScope]);
  useLayoutEffect(() => {
    inspectionScope?.setViewport(svgViewport.width, svgViewport.height);
    inspectionScope?.setGeometry(
      Object.values(geometry.series).map((line) => ({
        id: line.id,
        points: line.points.map((p) => ({
          x: (p.x + 1) / 2,
          y: (1 - p.y) / 2,
        })),
      })),
    );
  }, [inspectionScope, geometry, svgViewport]);
  useLayoutEffect(() => {
    const place = () => {
      const state = inspectionScope?.getPosition();
      const plot = plotRef.current;
      const tip = tooltipRef.current;
      if (!state || !plot || !tip) return;
      const width = plot.clientWidth,
        height = plot.clientHeight;
      const x = state.normalizedX * width,
        y = state.normalizedY * height;
      const { left, top, endX, endY } = placeLinePopover(
        { x, y, tangentX: state.tangentX, tangentY: state.tangentY },
        { width, height },
        { width: tip.offsetWidth, height: tip.offsetHeight },
      );
      tip.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      markerRef.current?.setAttribute("cx", String(x));
      markerRef.current?.setAttribute("cy", String(y));
      const leader = leaderRef.current;
      if (leader) {
        leader.setAttribute("x1", String(x));
        leader.setAttribute("y1", String(y));
        leader.setAttribute("x2", String(endX));
        leader.setAttribute("y2", String(endY));
      }
    };
    place();
    return inspectionScope?.subscribePosition(place);
  }, [inspectionScope, inspection]);
  const projections = { baseline, accelerated } as const;
  const seriesLabels = {
    baseline: "Scheduled payments",
    accelerated: "With extra principal",
  } as const;
  const pointDetails = (series: "baseline" | "accelerated", index: number) => {
    const projection = projections[series];
    const row = projection.rows[index - 1];
    return {
      date: row?.paymentOn ?? "Before schedule",
      amount: row?.closingPrincipal ??
        projection.rows[0]?.openingPrincipal ?? { currency: "USD", minor: "0" },
    };
  };
  const activeIndex = Math.min(geometry.maxMonths, Math.max(0, inspection.index));
  const activeDetails = inspection.hits.flatMap<{
    series: "baseline" | "accelerated";
    details: ReturnType<typeof pointDetails>;
  }>((hit) => {
    const series = hit.seriesId;
    if (series !== "baseline" && series !== "accelerated") return [];
    return [{ series, details: pointDetails(series, hit.index) }];
  });
  const inspectAt = (event: {
    clientX: number;
    clientY: number;
    pointerType: string;
    currentTarget: HTMLDivElement;
  }) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    inspectionScope?.inspect(
      x,
      (event.clientY - bounds.top) / bounds.height,
      event.pointerType === "touch" ? "touch" : "pointer",
    );
  };
  const svgPaths = (series: MortgagePayoffSeries, color: string) =>
    series.segments
      .filter((segment) => segment.drawn)
      .map((segment, index) => {
        const d = strokeCommands(segment, STROKE_HALF_WIDTH_PX, svgViewport)
          .map((command) =>
            command.type === "M"
              ? `M ${command.to[0]} ${command.to[1]}`
              : command.type === "L"
                ? `L ${command.to[0]} ${command.to[1]}`
                : "Z",
          )
          .join(" ");
        return (
          <path
            key={`${series.id}-${index}`}
            d={d}
            fill={color}
            opacity={selected === null || selected === series.id ? 1 : 0.38}
          />
        );
      });
  return (
    <div
      ref={chartRef}
      className={[rootClassName, className].filter(Boolean).join(" ")}
      style={{ height }}
      data-payoff-chart=""
      data-theme={theme}
      data-patch-protected="chart"
      data-renderer={webGpuReady ? "typegpu-slug" : "svg-fallback"}
      role="group"
      aria-label={ariaLabel}
    >
      <div {...stylex.props(styles.gutter)} aria-hidden="true" style={{ color: palette.text }}>
        {yTicks.map((tick) => (
          <span
            key={`y-${tick.position}`}
            {...stylex.props(styles.yLabel)}
            style={{ top: `${tick.position}%` }}
          >
            {tick.label}
          </span>
        ))}
      </div>
      <div ref={plotRef} {...stylex.props(styles.plot)}>
        <canvas
          ref={canvasRef}
          {...stylex.props(styles.canvas)}
          aria-hidden="true"
          data-renderer="typegpu-slug"
          data-draw-count="0"
          style={{ visibility: webGpuReady ? "visible" : "hidden" }}
        />
        <div {...stylex.props(styles.grid)} aria-hidden="true" style={{ color: palette.grid }}>
          {yTicks.map((tick) => (
            <span
              key={`horizontal-${tick.position}`}
              {...stylex.props(styles.horizontalGrid)}
              style={{ top: `${tick.position}%` }}
            />
          ))}
          {xTicks.map((tick, index) => (
            <span
              key={`vertical-${index}-${tick.position}`}
              {...stylex.props(styles.verticalGrid)}
              style={{ left: `${tick.position}%` }}
            />
          ))}
        </div>
        <svg
          ref={svgRef}
          viewBox="-1 -1 2 2"
          preserveAspectRatio="none"
          {...stylex.props(styles.svg)}
          aria-hidden="true"
          data-webgpu-fallback={webGpuUnavailable ? "unavailable" : "loading"}
          style={{ display: webGpuReady ? "none" : "block" }}
        >
          <g transform="scale(1 -1)">
            {svgPaths(geometry.series.baseline, palette.baseline)}
            {svgPaths(geometry.series.accelerated, palette.accelerated)}
          </g>
        </svg>
        <div {...stylex.props(styles.points)} aria-hidden="false">
          <div
            tabIndex={0}
            role="application"
            data-chart-inspection=""
            {...stylex.props(styles.interactionPlane)}
            aria-label="Inspect mortgage payoff by month; use arrow keys"
            onPointerMove={inspectAt}
            onPointerEnter={inspectAt}
            onPointerDown={inspectAt}
            onPointerUp={(event) => {
              if (event.pointerType !== "mouse" && event.pointerType !== "touch")
                inspectionScope?.clear();
            }}
            onPointerCancel={() => inspectionScope?.clear()}
            onPointerLeave={(event) => {
              if (event.pointerType !== "touch") inspectionScope?.clear();
            }}
            onFocus={(event) => {
              if (event.currentTarget.matches(":focus-visible"))
                inspectionScope?.inspect(0.05, 0.07, "keyboard");
            }}
            onBlur={() => inspectionScope?.clear()}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                inspectionScope?.clear();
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
                    ? geometry.maxMonths
                    : Math.max(0, Math.min(geometry.maxMonths, activeIndex + delta));
              const p =
                geometry.series.baseline.points[
                  Math.min(index, geometry.series.baseline.points.length - 1)
                ]!;
              inspectionScope?.inspect(
                0.05 + (0.9 * index) / Math.max(1, geometry.maxMonths),
                (1 - p.y) / 2,
                "keyboard",
              );
            }}
          />
          {inspection.active ? (
            <>
              <svg
                width="100%"
                height="100%"
                style={{
                  position: "absolute",
                  inset: 0,
                  overflow: "visible",
                  pointerEvents: "none",
                  zIndex: 2,
                }}
                aria-hidden="true"
              >
                <line ref={leaderRef} stroke={palette.text} strokeWidth="1" />
                <circle
                  ref={markerRef}
                  r="4"
                  fill={inspection.seriesId === "baseline" ? palette.baseline : palette.accelerated}
                  stroke={palette.text}
                  strokeWidth="1"
                />
              </svg>
              <div ref={tooltipRef} role="tooltip" {...stylex.props(styles.pointTooltip)}>
                <strong>
                  {activeDetails[0]?.details.date === "Before schedule"
                    ? `Before ${dateLabel(baseline.rows[0]?.paymentOn ?? "")}`
                    : dateLabel(activeDetails[0]?.details.date ?? "")}
                </strong>
                {activeDetails.map(({ series, details }) => (
                  <span key={series} style={{ display: "block" }}>
                    {seriesLabels[series]} · {formatMoneyValue(details.amount)}
                  </span>
                ))}
              </div>
            </>
          ) : null}
        </div>
        <div {...stylex.props(styles.labels)} aria-hidden="true" style={{ color: palette.text }}>
          {xTicks.map((tick, index) => (
            <span
              key={`x-${index}-${tick.position}`}
              {...stylex.props(styles.xLabel)}
              style={{
                left: `${tick.position}%`,
                transform:
                  index === 0
                    ? "translateX(0)"
                    : index === xTicks.length - 1
                      ? "translateX(-100%)"
                      : "translateX(-50%)",
              }}
            >
              {tick.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
