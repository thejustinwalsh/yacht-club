"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import * as stylex from "@stylexjs/stylex";
import type { DemandScheduler } from "../behaviors/demand-scheduler";
import { useRenderBehaviorWorld } from "../behaviors/render-coordinator";
import { placeLinePopover } from "@yacht-club/behaviors/chart-inspection";
import { useChartInspectionScope } from "@yacht-club/behaviors/chart-inspection/react";
import { currencyDigits, formatMoneyValue } from "../ui/money-input";
import { tokens } from "../ui/tokens.stylex";
import { lowerPath } from "./vector-path";
import { createContinuousStrokeCommands } from "./stroke-geometry";
import type { SlugVectorPath } from "./slug-vector-renderer";
import { useSlugSurface } from "./use-slug-surface";
import type { DebtPayoffGeometry } from "./debt-payoff-geometry";

export type DebtPayoffChartProps = Readonly<{
  geometry: DebtPayoffGeometry;
  theme: "light" | "dark";
  scheduler: DemandScheduler | null;
  ariaLabel: string;
  density?: "default" | "compact";
}>;

const colors = {
  light: { line: "#E65F2B", grid: "#A69B91", text: "#625B64", focus: "#D74E20" },
  dark: { line: "#FF784F", grid: "#655F6D", text: "#B8B1BE", focus: "#FF916F" },
} as const;
const reducedMotionQuery = () => window.matchMedia("(prefers-reduced-motion: reduce)");
const subscribeReducedMotion = (listener: () => void) => {
  const query = reducedMotionQuery();
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};
const getReducedMotionSnapshot = () => reducedMotionQuery().matches;

const styles = stylex.create({
  root: {
    containerName: "debt-payoff-chart",
    containerType: "inline-size",
    display: "grid",
    gridTemplateColumns: "max-content minmax(0, 1fr)",
    gridTemplateRows: "minmax(0, 1fr)",
    columnGap: tokens.space2,
    position: "relative",
    width: "100%",
    height: 180,
    boxSizing: "border-box",
    paddingTop: 6,
    paddingBottom: 18,
    minHeight: 0,
    overflow: "hidden",
  },
  compactRoot: { height: 112 },
  gutter: {
    position: "relative",
    minWidth: "3.5rem",
    fontFamily: tokens.fontMono,
    fontSize: "0.5625rem",
    lineHeight: 1,
    "@container debt-payoff-chart (max-width: 20rem)": { minWidth: "2.75rem", fontSize: "0.5rem" },
  },
  plot: { position: "relative", minWidth: 0, minHeight: 0, height: "100%" },
  canvas: { position: "absolute", inset: 0, width: "100%", height: "100%" },
  svg: {
    position: "absolute",
    inset: 0,
    display: "block",
    width: "100%",
    height: "100%",
    overflow: "visible",
  },
  grid: { position: "absolute", inset: 0, pointerEvents: "none" },
  hGrid: {
    position: "absolute",
    left: 0,
    right: 0,
    borderTop: "1px solid currentColor",
    opacity: 0.3,
  },
  labels: {
    position: "absolute",
    inset: 0,
    color: "currentColor",
    fontFamily: tokens.fontMono,
    fontSize: "0.5625rem",
    lineHeight: 1,
    pointerEvents: "none",
    userSelect: "none",
  },
  yLabel: { position: "absolute", right: 0, transform: "translateY(-50%)", whiteSpace: "nowrap" },
  xLabel: {
    position: "absolute",
    bottom: -16,
    transform: "translateX(-50%)",
    whiteSpace: "nowrap",
  },
  interaction: {
    appearance: "none",
    backgroundColor: "transparent",
    border: 0,
    outline: "none",
    boxShadow: "none",
    borderRadius: 0,
    touchAction: "pan-y",
    cursor: "crosshair",
    height: "100%",
    inset: 0,
    margin: 0,
    padding: 0,
    position: "absolute",
    width: "100%",
    ":focus-visible": { boxShadow: `inset 0 -2px 0 ${tokens.colorFocus}` },
  },
  tooltip: {
    backgroundColor: tokens.colorSurfaceRaised,
    borderColor: tokens.colorBorderStrong,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    boxShadow: tokens.shadowSurface,
    color: tokens.colorText,
    fontFamily: tokens.fontMono,
    fontSize: "0.65rem",
    left: 0,
    maxWidth: "calc(100% - 8px)",
    width: "max-content",
    boxSizing: "border-box",
    padding: tokens.space2,
    pointerEvents: "none",
    position: "absolute",
    top: 0,
    whiteSpace: "nowrap",
    zIndex: 3,
  },
});

function rgba(hex: string, alpha: number): readonly [number, number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
    alpha,
  ];
}
function dateLabel(value: string): string {
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(
        date,
      );
}
function exactDateLabel(value: string): string {
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(date);
}
function axisMoney(minor: string, currency: string): string {
  const digits = currencyDigits(currency);
  const scale = 10n ** BigInt(digits);
  const amount = BigInt(minor);
  const rounded = (amount + scale / 2n) / scale;
  return `${currency} ${rounded.toLocaleString("en-US")}`;
}
function linePath(
  geometry: DebtPayoffGeometry,
  width: number,
  height: number,
  color: string,
): SlugVectorPath | null {
  const lowered = lowerPath(createContinuousStrokeCommands(geometry.samples, { width, height }, 2));
  if (!lowered.bounds) return null;
  return {
    id: "debt-payoff:balance",
    curves: lowered.curves,
    bounds: lowered.bounds,
    startColor: rgba(color, 1),
    endColor: rgba(color, 1),
    gradient: [-1, 0, 1, 0],
    motionWeight: 1,
  };
}

export function DebtPayoffChart({
  geometry,
  theme,
  scheduler,
  ariaLabel,
  density = "default",
}: DebtPayoffChartProps) {
  const palette = colors[theme];
  const plotRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<SVGCircleElement>(null);
  const leaderRef = useRef<SVGLineElement>(null);
  const light = useRef({ start: 0, until: 0, x: 2 });
  const [viewport, setViewport] = useState<Readonly<{ width: number; height: number }> | undefined>(
    undefined,
  );
  const resolvedViewport = useMemo(() => viewport ?? { width: 1, height: 1 }, [viewport]);
  const behaviorWorld = useRenderBehaviorWorld();
  const scopeId = useId();
  const { scope, snapshot } = useChartInspectionScope(scopeId, behaviorWorld);
  const reduced = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );
  const samples = geometry.samples;
  const maximum = BigInt(geometry.maximumMinor);
  const axisTicks = [maximum.toString(), ((maximum + 1n) / 2n).toString(), "0"];

  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    const resize = () => {
      const bounds = plot.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0)
        setViewport({ width: bounds.width, height: bounds.height });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(plot);
    resize();
    return () => observer.disconnect();
  }, []);
  const points = useMemo(() => samples.map((sample) => ({ x: sample.x, y: sample.y })), [samples]);
  useLayoutEffect(() => {
    scope?.setViewport(resolvedViewport.width, resolvedViewport.height, 32);
    scope?.setGeometry([{ id: "balance", points }]);
  }, [scope, points, resolvedViewport]);
  const paint = (pixelHeight: number, pixelWidth: number) => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const path = linePath(geometry, pixelWidth / ratio, pixelHeight / ratio, palette.line);
    return path ? [path] : [];
  };
  const { canvasRef, webGpuReady, webGpuUnavailable, invalidate } = useSlugSurface(
    paint,
    scheduler,
    {
      isAnimating: () => !reduced && performance.now() < light.current.until,
      motion: (time) => {
        const { start, until, x } = light.current;
        if (reduced || until <= start || time >= until) return [2, 2, 0, 0.16];
        const progress = Math.max(0, Math.min(1, (time - start) / (until - start)));
        return [2, x, Math.sin(progress * Math.PI) ** 1.2 * 0.65, 0.11];
      },
      selection: () => [0, 0.14, 0, theme === "light" ? 1 : 0],
    },
  );
  useEffect(() => {
    if (!scope) return;
    return scope.subscribe(() => {
      const inspected = scope.getSnapshot();
      if (reduced || !inspected.active) return;
      const sample = samples[inspected.index];
      if (!sample) return;
      const start = performance.now();
      light.current = { start, until: start + 420, x: sample.x * 2 - 1 };
      invalidate();
    });
  }, [scope, samples, reduced, invalidate]);
  useLayoutEffect(() => {
    const place = () => {
      const state = scope?.getPosition();
      const plot = plotRef.current;
      const tip = tooltipRef.current;
      if (!state || !plot || !tip) return;
      const width = plot.clientWidth;
      const height = plot.clientHeight;
      const x = state.normalizedX * width;
      const y = state.normalizedY * height;
      const placed = placeLinePopover(
        { x, y, tangentX: state.tangentX, tangentY: state.tangentY },
        { width, height },
        { width: tip.offsetWidth, height: tip.offsetHeight },
      );
      tip.style.transform = `translate3d(${placed.left}px, ${placed.top}px, 0)`;
      markerRef.current?.setAttribute("cx", String(x));
      markerRef.current?.setAttribute("cy", String(y));
      leaderRef.current?.setAttribute("x1", String(x));
      leaderRef.current?.setAttribute("y1", String(y));
      leaderRef.current?.setAttribute("x2", String(placed.endX));
      leaderRef.current?.setAttribute("y2", String(placed.endY));
    };
    place();
    return scope?.subscribePosition(place);
  }, [scope, snapshot]);
  const activeSample = samples[Math.max(0, Math.min(samples.length - 1, snapshot.index))];
  const hitPoint = (event: { clientX: number; clientY: number; currentTarget: HTMLDivElement }) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    scope?.inspect(
      (event.clientX - bounds.left) / bounds.width,
      (event.clientY - bounds.top) / bounds.height,
      "pointer",
    );
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      scope?.clear();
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
          ? samples.length - 1
          : Math.max(0, Math.min(samples.length - 1, snapshot.index + delta));
    const sample = samples[index];
    if (sample) scope?.inspect(sample.x, sample.y, "keyboard");
  };
  const fallback = lowerPath(createContinuousStrokeCommands(points, resolvedViewport, 2));
  const svgPath = fallback.curves
    .map(
      (curve, index) =>
        `${index === 0 ? `M ${curve.p0[0]} ${curve.p0[1]}` : ""} Q ${curve.p1[0]} ${curve.p1[1]} ${curve.p2[0]} ${curve.p2[1]}`,
    )
    .join(" ");
  return (
    <div
      {...stylex.props(styles.root, density === "compact" && styles.compactRoot)}
      data-debt-payoff-chart=""
      data-theme={theme}
      data-patch-protected="chart"
      data-renderer={webGpuReady ? "typegpu-slug" : "svg-fallback"}
      role="group"
      aria-label={ariaLabel}
    >
      <div {...stylex.props(styles.gutter)} aria-hidden="true" style={{ color: palette.text }}>
        {axisTicks.map((tick, index) => (
          <span
            key={`balance-${index}`}
            {...stylex.props(styles.yLabel)}
            style={{ top: `${index * 50}%` }}
          >
            {axisMoney(tick, geometry.currency)}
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
          {axisTicks.map((tick, index) => (
            <span
              key={`grid-${index}`}
              {...stylex.props(styles.hGrid)}
              style={{ top: `${index * 50}%` }}
            />
          ))}
        </div>
        {!webGpuReady && fallback.bounds ? (
          <svg
            viewBox="-1 -1 2 2"
            preserveAspectRatio="none"
            {...stylex.props(styles.svg)}
            aria-hidden="true"
            data-webgpu-fallback={webGpuUnavailable ? "unavailable" : "loading"}
          >
            <path d={svgPath} fill={palette.line} transform="scale(1,-1)" />
          </svg>
        ) : null}
        <div
          tabIndex={0}
          role="application"
          {...stylex.props(styles.interaction)}
          aria-label="Inspect projected debt balance by date; use arrow keys"
          aria-describedby={snapshot.active ? `${scopeId}-tooltip` : undefined}
          onPointerMove={hitPoint}
          onPointerEnter={hitPoint}
          onPointerDown={hitPoint}
          onPointerUp={(event) => {
            if (event.pointerType !== "mouse") scope?.clear();
          }}
          onPointerCancel={() => scope?.clear()}
          onPointerLeave={() => scope?.clear()}
          onFocus={(event) => {
            if (event.currentTarget.matches(":focus-visible") && samples[0])
              scope?.inspect(samples[0].x, samples[0].y, "keyboard");
          }}
          onBlur={() => scope?.clear()}
          onKeyDown={onKeyDown}
        >
          {snapshot.active && activeSample ? (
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
                  r="3.5"
                  fill={palette.line}
                  stroke={palette.text}
                  strokeWidth="1"
                />
              </svg>
              <div
                id={`${scopeId}-tooltip`}
                ref={tooltipRef}
                role="tooltip"
                {...stylex.props(styles.tooltip)}
              >
                <strong>{exactDateLabel(activeSample.date)}</strong>
                <br />
                {formatMoneyValue(activeSample.balance)}
              </div>
            </>
          ) : null}
        </div>
        <div {...stylex.props(styles.labels)} aria-hidden="true" style={{ color: palette.text }}>
          {samples.length > 0 ? (
            <>
              <span
                {...stylex.props(styles.xLabel)}
                style={{ left: 0, transform: "translateX(0)" }}
              >
                {dateLabel(samples[0]!.date)}
              </span>
              {samples.length > 1 ? (
                <span
                  {...stylex.props(styles.xLabel)}
                  style={{ left: "100%", transform: "translateX(-100%)" }}
                >
                  {dateLabel(samples.at(-1)!.date)}
                </span>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
