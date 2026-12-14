"use client";

import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type PointerEvent,
  type RefObject,
} from "react";
import * as stylex from "@stylexjs/stylex";
import type { DemandScheduler } from "../behaviors/demand-scheduler";
import { useRenderBehaviorWorld } from "../behaviors/render-coordinator";
import { placeLinePopover } from "@yacht-club/behaviors/chart-inspection";
import { useChartInspectionScope } from "@yacht-club/behaviors/chart-inspection/react";
import { formatUnitPrice } from "../ui/investment-decision";
import { DataTableDisclosure, DataTableHeader, dataTableStyles } from "../ui/data-table-control";
import { tokens } from "../ui/tokens.stylex";
import { lowerPath, screenSpaceLine, type PathCommand } from "./vector-path";
import type { SlugVectorPath } from "./slug-vector-renderer";
import { useSlugSurface } from "./use-slug-surface";
import {
  createObservedPriceGeometry,
  type ObservedPriceGeometry,
  type ObservedPricePoint,
} from "./observed-price-geometry";

export type { ObservedPricePoint } from "./observed-price-geometry";

export type ObservedPriceSeriesProps = Readonly<{
  points: readonly ObservedPricePoint[];
  currency: string;
  sourceLabel: string;
  symbol: string;
  theme: "light" | "dark";
  scheduler: DemandScheduler | null;
  ariaLabel?: string;
  className?: string;
}>;

const styles = stylex.create({
  root: {
    display: "grid",
    gap: tokens.space2,
    minWidth: 0,
    color: tokens.colorText,
  },
  plot: {
    position: "relative",
    minWidth: 0,
    height: 200,
    overflow: "hidden",
    color: tokens.colorTextMuted,
  },
  canvas: { position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" },
  svg: {
    position: "absolute",
    inset: 0,
    display: "block",
    width: "100%",
    height: "100%",
    overflow: "visible",
    pointerEvents: "none",
  },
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
  axis: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
    lineHeight: 1,
    color: tokens.colorTextFaint,
  },
  yTop: {
    position: "absolute",
    top: "12%",
    right: tokens.space2,
    transform: "translateY(-100%)",
    textAlign: "right",
  },
  yBottom: {
    position: "absolute",
    top: "76%",
    right: tokens.space2,
    transform: "translateY(-100%)",
    textAlign: "right",
  },
  xStart: { position: "absolute", left: "6%", bottom: "7%" },
  xEnd: { position: "absolute", right: "6%", bottom: "7%", textAlign: "right" },
  status: { margin: 0, color: tokens.colorTextMuted, fontSize: "0.8125rem", lineHeight: 1.45 },
  tooltip: {
    position: "absolute",
    zIndex: 3,
    top: 0,
    left: 0,
    boxSizing: "border-box",
    width: "max-content",
    maxWidth: "calc(100% - 8px)",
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
  visuallyHidden: {
    position: "absolute",
    width: 1,
    height: 1,
    padding: 0,
    margin: -1,
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
    borderWidth: 0,
  },
});

const colors = {
  light: { line: "#6435D7", grid: "#B4AEA4", text: "#17151B" },
  dark: { line: "#B49AFF", grid: "#514C58", text: "#F4F1E9" },
} as const;
const FALLBACK_VIEWPORT: Readonly<{ width: number; height: number }> = Object.freeze({
  width: 1000,
  height: 800,
});

function useObservedViewport(ref: RefObject<HTMLDivElement | null>) {
  const snapshot = useRef(FALLBACK_VIEWPORT);
  const subscribe = useCallback(
    (notify: () => void) => {
      const plot = ref.current;
      if (!plot) return () => {};
      const update = () => {
        const bounds = plot.getBoundingClientRect();
        if (bounds.width <= 0 || bounds.height <= 0) return;
        if (snapshot.current.width === bounds.width && snapshot.current.height === bounds.height)
          return;
        snapshot.current = { width: bounds.width, height: bounds.height };
        notify();
      };
      const observer = new ResizeObserver(update);
      observer.observe(plot);
      update();
      return () => observer.disconnect();
    },
    [ref],
  );
  const getSnapshot = useCallback(() => snapshot.current, []);
  return useSyncExternalStore(subscribe, getSnapshot, () => FALLBACK_VIEWPORT);
}

function rgba(hex: string, alpha = 1): readonly [number, number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
    alpha,
  ];
}

function markerCommands(
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
): readonly PathCommand[] {
  const k = 0.5522847498;
  return [
    { type: "M", to: [x + radiusX, y] },
    {
      type: "C",
      control1: [x + radiusX, y + radiusY * k],
      control2: [x + radiusX * k, y + radiusY],
      to: [x, y + radiusY],
    },
    {
      type: "C",
      control1: [x - radiusX * k, y + radiusY],
      control2: [x - radiusX, y + radiusY * k],
      to: [x - radiusX, y],
    },
    {
      type: "C",
      control1: [x - radiusX, y - radiusY * k],
      control2: [x - radiusX * k, y - radiusY],
      to: [x, y - radiusY],
    },
    {
      type: "C",
      control1: [x + radiusX * k, y - radiusY],
      control2: [x + radiusX, y - radiusY * k],
      to: [x + radiusX, y],
    },
    { type: "Z" },
  ];
}

function slugPaths(
  geometry: ObservedPriceGeometry,
  theme: "light" | "dark",
  height: number,
  width: number,
): readonly SlugVectorPath[] {
  const color = rgba(colors[theme].line, 0.92);
  const paths: SlugVectorPath[] = [];
  const viewport = { width, height };
  geometry.segments.forEach((segment, segmentIndex) => {
    let commands: PathCommand[] = [];
    let chunk = 0;
    const flush = () => {
      if (!commands.length) return;
      const lowered = lowerPath(commands);
      if (lowered.bounds)
        paths.push({
          id: `observed:${segmentIndex}:${chunk++}`,
          curves: lowered.curves,
          bounds: lowered.bounds,
          startColor: color,
          endColor: color,
          gradient: [-1, 0, 1, 0],
        });
      commands = [];
    };
    if (segment.length === 1) {
      const point = segment[0]!;
      commands.push(...markerCommands(point.x * 2 - 1, 1 - point.y * 2, 6 / width, 6 / height));
      flush();
      return;
    }
    for (let index = 1; index < segment.length; index += 1) {
      const from = segment[index - 1]!;
      const to = segment[index]!;
      commands.push(
        ...screenSpaceLine(
          [from.x * 2 - 1, 1 - from.y * 2],
          [to.x * 2 - 1, 1 - to.y * 2],
          1,
          viewport,
        ),
      );
      if (index % 100 === 0) flush();
    }
    flush();
  });
  return paths;
}

function timestamp(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "UTC",
        timeZoneName: "short",
      }).format(date);
}

export function ObservedPriceSeries({
  points,
  currency,
  sourceLabel,
  symbol,
  theme,
  scheduler,
  ariaLabel = `${symbol} observed price history`,
  className,
}: ObservedPriceSeriesProps) {
  const geometry = useMemo(() => createObservedPriceGeometry(points, currency), [points, currency]);
  const palette = colors[theme];
  const plotRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<SVGEllipseElement>(null);
  const leaderRef = useRef<SVGLineElement>(null);
  const viewport = useObservedViewport(plotRef);
  const { canvasRef, webGpuReady, webGpuUnavailable } = useSlugSurface((height, width) => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    return slugPaths(geometry, theme, height / ratio, width / ratio);
  }, scheduler);
  const scopeId = useId();
  const world = useRenderBehaviorWorld();
  const { scope, snapshot: inspection } = useChartInspectionScope(scopeId, world);
  const lines = useMemo(
    () =>
      geometry.segments.map((segment, index) => ({
        id: `segment:${index}`,
        points: segment.map(({ x, y }) => ({ x, y })),
      })),
    [geometry],
  );
  useLayoutEffect(() => {
    scope?.setViewport(viewport.width, viewport.height);
    scope?.setGeometry(lines);
  }, [scope, viewport, lines]);
  const selected = inspection.active
    ? geometry.segments[Number(inspection.seriesId.split(":")[1])]?.[inspection.index]
    : undefined;
  useLayoutEffect(() => {
    const place = () => {
      const position = scope?.getPosition();
      const plot = plotRef.current;
      const tooltip = tooltipRef.current;
      if (!position || !plot || !tooltip || !selected) return;
      const width = plot.clientWidth;
      const height = plot.clientHeight;
      // A collected observation has one exact instant: point to that sample,
      // rather than implying a price between independently received facts.
      const x = selected.x * width;
      const y = selected.y * height;
      const placed = placeLinePopover(
        { x, y, tangentX: position.tangentX, tangentY: position.tangentY },
        { width, height },
        { width: tooltip.offsetWidth, height: tooltip.offsetHeight },
      );
      tooltip.style.transform = `translate3d(${placed.left}px, ${placed.top}px, 0)`;
      markerRef.current?.setAttribute("cx", String(x / width));
      markerRef.current?.setAttribute("cy", String(y / height));
      leaderRef.current?.setAttribute("x1", String(x / width));
      leaderRef.current?.setAttribute("y1", String(y / height));
      leaderRef.current?.setAttribute("x2", String(placed.endX / width));
      leaderRef.current?.setAttribute("y2", String(placed.endY / height));
    };
    place();
    return scope?.subscribePosition(place);
  }, [scope, inspection, selected]);
  const selectedIndex = selected
    ? geometry.points.findIndex((point) => point.observation.id === selected.observation.id)
    : -1;
  const inspectPoint = (index: number) => {
    const point = geometry.points[Math.max(0, Math.min(geometry.points.length - 1, index))];
    if (point) scope?.inspect(point.x, point.y, "keyboard");
  };
  const pointerInspect = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    scope?.inspect(
      (event.clientX - bounds.left) / bounds.width,
      (event.clientY - bounds.top) / bounds.height,
      "pointer",
    );
  };
  const svgSegments = geometry.segments.map((segment, index) => (
    <path
      key={`segment-${index}`}
      d={segment
        .map(({ x, y }, pointIndex) => `${pointIndex === 0 ? "M" : "L"} ${x} ${y}`)
        .join(" ")}
      fill="none"
      stroke={palette.line}
      strokeWidth="2"
      vectorEffect="non-scaling-stroke"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ));
  return (
    <section
      className={[stylex.props(styles.root).className, className].filter(Boolean).join(" ")}
      aria-label={ariaLabel}
    >
      {geometry.points.length === 0 ? (
        <p {...stylex.props(styles.status)}>No observed prices are available.</p>
      ) : (
        <>
          {geometry.points.length === 1 ? (
            <p {...stylex.props(styles.status)}>1 observation · no trend line</p>
          ) : null}
          <div
            ref={plotRef}
            {...stylex.props(styles.plot)}
            data-patch-protected="chart"
            data-renderer={webGpuReady ? "typegpu-slug" : "svg-fallback"}
          >
            <svg
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              {...stylex.props(styles.svg)}
              aria-hidden="true"
            >
              <line
                x1="0.06"
                x2="0.94"
                y1="0.88"
                y2="0.88"
                stroke={palette.grid}
                strokeOpacity="0.3"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <line
                x1="0.06"
                x2="0.94"
                y1="0.5"
                y2="0.5"
                stroke={palette.grid}
                strokeOpacity="0.2"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <canvas
              ref={canvasRef}
              {...stylex.props(styles.canvas)}
              aria-hidden="true"
              style={{ visibility: webGpuReady ? "visible" : "hidden" }}
            />
            <svg
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              {...stylex.props(styles.svg)}
              aria-hidden="true"
              style={{ display: webGpuReady ? "none" : "block" }}
            >
              {svgSegments}
              {geometry.points.map((point) => (
                <ellipse
                  key={point.observation.id}
                  cx={point.x}
                  cy={point.y}
                  rx={4 / viewport.width}
                  ry={4 / viewport.height}
                  fill={palette.line}
                />
              ))}
            </svg>
            <svg
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              {...stylex.props(styles.svg)}
              aria-hidden="true"
            >
              {webGpuReady
                ? geometry.points.map((point) => (
                    <ellipse
                      key={point.observation.id}
                      cx={point.x}
                      cy={point.y}
                      rx={4 / viewport.width}
                      ry={4 / viewport.height}
                      fill={palette.line}
                    />
                  ))
                : null}
              {inspection.active ? (
                <g>
                  <line
                    ref={leaderRef}
                    stroke={palette.text}
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <ellipse
                    ref={markerRef}
                    rx={6 / viewport.width}
                    ry={6 / viewport.height}
                    fill={palette.line}
                    stroke={palette.text}
                    strokeWidth="1.5"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              ) : null}
            </svg>
            <div {...stylex.props(styles.axis)} aria-hidden="true">
              <span {...stylex.props(styles.yTop)}>
                {formatUnitPrice(
                  points.length
                    ? geometry.points.reduce((high, point) => (point.y < high.y ? point : high))
                        .observation.unitPrice
                    : { currency, minorAtoms: "0", scale: 0 },
                )}
              </span>
              <span {...stylex.props(styles.yBottom)}>
                {formatUnitPrice(
                  points.length
                    ? geometry.points.reduce((low, point) => (point.y > low.y ? point : low))
                        .observation.unitPrice
                    : { currency, minorAtoms: "0", scale: 0 },
                )}
              </span>
              <span {...stylex.props(styles.xStart)}>
                {timestamp(geometry.points[0]!.observation.observedAt)}
              </span>
              {geometry.points.length > 1 ? (
                <span {...stylex.props(styles.xEnd)}>
                  {timestamp(geometry.points.at(-1)!.observation.observedAt)}
                </span>
              ) : null}
            </div>
            <div
              tabIndex={0}
              role="application"
              {...stylex.props(styles.interaction)}
              aria-label={`Inspect ${symbol} observations by time; use arrow keys`}
              onPointerMove={pointerInspect}
              onPointerEnter={pointerInspect}
              onPointerDown={pointerInspect}
              onPointerLeave={(event) => {
                if (event.pointerType === "mouse") scope?.clear();
              }}
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) inspectPoint(0);
              }}
              onBlur={() => scope?.clear()}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  scope?.clear();
                  return;
                }
                if (event.key === "Home" || event.key === "End") {
                  event.preventDefault();
                  inspectPoint(event.key === "Home" ? 0 : geometry.points.length - 1);
                  return;
                }
                const delta =
                  event.key === "ArrowRight" || event.key === "ArrowDown"
                    ? 1
                    : event.key === "ArrowLeft" || event.key === "ArrowUp"
                      ? -1
                      : 0;
                if (!delta) return;
                event.preventDefault();
                inspectPoint(Math.max(0, selectedIndex + delta));
              }}
            />
            {selected ? (
              <div ref={tooltipRef} role="tooltip" {...stylex.props(styles.tooltip)}>
                <strong>{formatUnitPrice(selected.observation.unitPrice)}</strong>
                <br />
                Observed {selected.observation.observedAt}
                <br />
                Received {selected.observation.receivedAt}
                {selected.observation.delayed ? " · delayed" : ""}
              </div>
            ) : null}
            {webGpuUnavailable ? <span className="sr-only">Using SVG chart rendering.</span> : null}
          </div>
        </>
      )}
      {points.length ? (
        <DataTableDisclosure label="View exact observations">
          <table {...stylex.props(dataTableStyles.table)}>
            <caption {...stylex.props(dataTableStyles.caption, styles.visuallyHidden)}>
              {symbol} · {sourceLabel} observed prices
            </caption>
            <DataTableHeader>
              <th
                scope="col"
                {...stylex.props(
                  dataTableStyles.cell,
                  dataTableStyles.header,
                  dataTableStyles.rowLabel,
                )}
              >
                Observed at
              </th>
              <th scope="col" {...stylex.props(dataTableStyles.cell, dataTableStyles.header)}>
                Price
              </th>
              <th scope="col" {...stylex.props(dataTableStyles.cell, dataTableStyles.header)}>
                Received at
              </th>
              <th scope="col" {...stylex.props(dataTableStyles.cell, dataTableStyles.header)}>
                Timing
              </th>
            </DataTableHeader>
            <tbody>
              {geometry.points.map(({ observation }) => (
                <tr key={observation.id}>
                  <th scope="row" {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}>
                    {observation.observedAt}
                  </th>
                  <td {...stylex.props(dataTableStyles.cell)}>
                    {formatUnitPrice(observation.unitPrice)}
                  </td>
                  <td {...stylex.props(dataTableStyles.cell)}>{observation.receivedAt}</td>
                  <td {...stylex.props(dataTableStyles.cell)}>
                    {observation.delayed ? "Delayed" : "Recorded"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTableDisclosure>
      ) : null}
    </section>
  );
}
