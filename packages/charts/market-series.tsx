"use client";

import { DataTableHeader, DataTableDisclosure, dataTableStyles } from "../ui/data-table-control";
import * as stylex from "@stylexjs/stylex";
import { MarketSeriesPresentation } from "./market-series-presentation";
export { MarketSeriesPresentation } from "./market-series-presentation";
import { MarketCandleReadout } from "./market-candle-readout";
import { marketSeriesMotion } from "./market-series-motion";
import { FollowY } from "../ui/follow-y";
import { tokens } from "../ui/tokens.stylex";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createWorld } from "koota";
import {
  collection,
  component,
  compose,
  input,
  type CollectionView,
} from "@yacht-club/behaviors/composition/react";
import type { DemandScheduler } from "../behaviors/demand-scheduler";
import {
  HighlightTarget,
  Inspectable,
  Selectable,
  TargetPresentation,
} from "@yacht-club/behaviors/selection";
import { lowerPath, screenSpaceLine, type PathCommand } from "./vector-path";
import type { SlugVectorPath } from "./slug-vector-renderer";
import { useSlugSurface } from "./use-slug-surface";
import { createMarketSeriesGeometry, type MarketSeriesGeometry } from "./market-series-geometry";
import type { MarketCandle } from "./market-series-types";
export type { MarketCandle } from "./market-series-types";
export { createMarketSeriesGeometry } from "./market-series-geometry";

export type MarketSeriesProps = Readonly<{
  candles: readonly MarketCandle[];
  currentPrice: string;
  theme: "light" | "dark";
  scheduler?: DemandScheduler | null;
  ariaLabel?: string;
  className?: string;
  reducedMotion?: boolean;
}>;

export type { MarketSeriesGeometry } from "./market-series-geometry";

const styles = stylex.create({
  root: {
    position: "relative",
    width: "100%",
    minHeight: 240,
    height: 300,
    overflow: "visible",
    backgroundColor: "transparent",
  },
  canvas: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    pointerEvents: "none",
  },
  fallback: {
    display: "block",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
  },
  interaction: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    cursor: "crosshair",
    touchAction: "pan-y",
    ":focus-visible": {
      outline: `2px solid ${tokens.colorFocus}`,
      outlineOffset: -2,
    },
  },
  labels: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
  },
  pulse: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    border: "1px solid var(--chart-pulse, transparent)",
    opacity: 0,
  },
});

const palette = {
  light: {
    up: "#18835F",
    down: "#ED4B18",
    grid: "#B4AEA4",
    line: "#6435D7",
    text: "#17151B",
  },
  dark: {
    up: "#6DE2B5",
    down: "#FF784F",
    grid: "#514C58",
    line: "#B49AFF",
    text: "#F4F1E9",
  },
} as const;

function rgba(hex: string, alpha = 1): readonly [number, number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
    alpha,
  ];
}

function rect(x0: number, x1: number, y0: number, y1: number): readonly PathCommand[] {
  return [
    { type: "M", to: [x0, y0] },
    { type: "L", to: [x1, y0] },
    { type: "L", to: [x1, y1] },
    { type: "L", to: [x0, y1] },
    { type: "Z" },
  ];
}

function marker(x: number, y: number, rx: number, ry: number): readonly PathCommand[] {
  const k = 0.5522847498;
  return [
    { type: "M", to: [x + rx, y] },
    {
      type: "C",
      control1: [x + rx, y + ry * k],
      control2: [x + rx * k, y + ry],
      to: [x, y + ry],
    },
    {
      type: "C",
      control1: [x - rx * k, y + ry],
      control2: [x - rx, y + ry * k],
      to: [x - rx, y],
    },
    {
      type: "C",
      control1: [x - rx, y - ry * k],
      control2: [x - rx * k, y - ry],
      to: [x, y - ry],
    },
    {
      type: "C",
      control1: [x + rx * k, y - ry],
      control2: [x + rx, y - ry * k],
      to: [x + rx, y],
    },
    { type: "Z" },
  ];
}

function paintMarketSeries(
  geometry: MarketSeriesGeometry,
  theme: "light" | "dark",
  selectedId: string | null,
  height: number,
  width: number,
): readonly SlugVectorPath[] {
  const colors = palette[theme];
  const line = (x0: number, y0: number, x1: number, y1: number, halfWidth: number) =>
    screenSpaceLine([x0, y0], [x1, y1], halfWidth, { width, height });
  const selectedX = geometry.candles.find((c) => c.id === selectedId)?.x;
  const paths: SlugVectorPath[] = [];
  const add = (id: string, commands: readonly PathCommand[], color: string, alpha = 1) => {
    const lowered = lowerPath(commands);
    if (lowered.bounds)
      paths.push({
        id,
        motionWeight: id.startsWith("close-glow:") ? 2 : id.startsWith("close:") ? 1 : 0,
        curves: lowered.curves,
        bounds: lowered.bounds,
        startColor: rgba(color, alpha),
        endColor: rgba(color, alpha),
        gradient: [-1, 0, 1, 0],
      });
  };
  {
    const gridWidth = 0.5;
    for (const y of [-0.45, -0.05, 0.35, 0.75])
      add(`grid:${y}`, line(-0.92, y, 0.92, y, gridWidth), colors.grid, 0.35);
    const bodyWidth = Math.min(0.008, 0.65 / Math.max(geometry.candles.length, 1));
    const wickWidth = 0.5;
    geometry.candles.forEach((candle) => {
      const selected = candle.id === selectedId;
      const color = candle.close >= candle.open ? colors.up : colors.down;
      add(
        `${candle.id}:wick`,
        line(candle.x, candle.high, candle.x, candle.low, wickWidth),
        color,
        selected ? 0.75 : selectedX !== undefined && candle.x > selectedX ? 0.05 : 0.18,
      );
      add(
        `${candle.id}:volume`,
        rect(candle.x - bodyWidth, candle.x + bodyWidth, -0.86, -0.86 + candle.volume * 0.2),
        color,
        selectedX !== undefined && candle.x > selectedX ? 0.08 : 0.3,
      );
    });
    for (let index = 1; index < geometry.candles.length; index += 1) {
      const from = geometry.candles[index - 1]!,
        to = geometry.candles[index]!;
      if (selectedX !== undefined && to.x >= selectedX - 0.14 && from.x <= selectedX + 0.04) {
        add(
          `close-glow:${index}`,
          line(from.x, from.close, to.x, to.close, 3),
          colors.line,
          theme === "light" ? 0.08 : 0.22,
        );
      }
      add(`close:${index}`, line(from.x, from.close, to.x, to.close, 1), colors.line, 0.82);
    }
    if (selectedId) {
      const selected = geometry.candles.find((candle) => candle.id === selectedId);
      if (selected) {
        add(
          "selection-marker",
          marker(selected.x, selected.close, 8 / Math.max(width, 1), 8 / Math.max(height, 1)),
          colors.line,
          0.8,
        );
        add("selection-x", line(selected.x, -0.45, selected.x, 0.75, 0.5), colors.line, 0.55);
        add(
          "selection-y",
          line(selected.x, selected.close, 0.92, selected.close, 0.5),
          colors.line,
          0.55,
        );
      }
    }
  }
  return paths;
}

export function candleId(candle: MarketCandle): `candle:${number}` {
  return `candle:${candle.time}`;
}
type CandleInput = { candles: readonly MarketCandle[] };
/** Canonical composition inputs reused by every market view that shares a slot. */
export const marketInputs = Object.freeze({
  candles: input<readonly MarketCandle[]>(),
  currentPrice: input<string>(),
  theme: input<"light" | "dark">(),
  scheduler: input.optional<DemandScheduler | null>(),
});

export const Candles = collection({
  traits: [Inspectable, Selectable, HighlightTarget, TargetPresentation],
  keys: ({ candles }: CandleInput) => candles.map(candleId),
});

function presentationWorldStore() {
  let world: ReturnType<typeof createWorld> | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => world,
    set(next: ReturnType<typeof createWorld> | null) {
      world = next;
      for (const notify of listeners) notify();
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
  };
}
function subscribeReducedMotion(notify: () => void) {
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
const readReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function MarketSeriesPlot(
  props: MarketSeriesProps & { selection: CollectionView<`candle:${number}`> },
) {
  const [store] = useState(presentationWorldStore);
  const world = useSyncExternalStore(store.subscribe, store.get, () => null);
  useEffect(() => {
    const next = createWorld(MarketSeriesPresentation);
    store.set(next);
    return () => {
      store.set(null);
      // Release the bounded Koota world slot before replacement effects acquire one.
      // Renderer callbacks check eligibility before touching a retired world.
      next.destroy();
    };
  }, [store]);
  return world ? (
    <MarketSeriesPlotContent {...props} world={world} />
  ) : (
    <div style={{ height: 300 }} />
  );
}
function MarketSeriesPlotContent({
  candles,
  currentPrice,
  theme,
  scheduler = null,
  ariaLabel = "Market price series",
  className,
  reducedMotion = false,
  selection,
  world,
}: MarketSeriesProps & {
  selection: CollectionView<`candle:${number}`>;
  world: ReturnType<typeof createWorld>;
}) {
  const geometry = createMarketSeriesGeometry(candles, currentPrice);
  const systemReduced = useSyncExternalStore(
    subscribeReducedMotion,
    readReducedMotion,
    () => false,
  );
  const reduced = reducedMotion || systemReduced;
  const [pulse, setPulse] = useState(false);
  const signature =
    currentPrice +
    "|" +
    candles.map((c) => `${c.time}:${c.open}:${c.high}:${c.low}:${c.close}:${c.volume}`).join("|");
  const previousSignature = useRef<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    // The parent may retire this external resource before child effect cleanup.
    // oxlint-disable-next-line react-effect/no-event-handler
    if (!world.isInitialized) return;
    // Committed semantic input is projected into the independent GPU presentation world.
    // oxlint-disable-next-line react-effect/no-pass-data-to-parent
    world.set(MarketSeriesPresentation, { selectedId: selection.selectedId });
  }, [world, selection.selectedId]);
  useEffect(() => {
    if (!world.isInitialized) return;
    if (previousSignature.current === signature) return;
    const revealing = previousSignature.current === null;
    previousSignature.current = signature;
    // Revision advances once per confirmed source update, never per animation frame.
    // oxlint-disable-next-line react-effect/no-adjust-state-on-prop-change
    setVersion((previous) => previous + 1);
    const start = performance.now();
    // This effect ingests data into the renderer, not parent React state.
    // oxlint-disable-next-line react-effect/no-pass-live-state-to-parent
    world.set(MarketSeriesPresentation, {
      confirmedVersion: (world.get(MarketSeriesPresentation)?.confirmedVersion ?? 0) + 1,
      revealing,
      phase: reduced ? "settled" : "arriving",
      arrivalStart: start,
      arrivalUntil: start + (reduced ? 0 : revealing ? 1200 : 1000),
    });
    setPulse(!reduced);
    const timer = setTimeout(
      () => {
        if (!world.isInitialized) return;
        world.set(MarketSeriesPresentation, { phase: "settled" });
        setPulse(false);
      },
      revealing ? 1400 : 1000,
    );
    return () => clearTimeout(timer);
  }, [signature, reduced, world]);
  const selectedIndex = selection.selectedId
    ? geometry.candles.findIndex((candle) => candle.id === selection.selectedId)
    : -1;
  const interactionRef = useRef<HTMLDivElement>(null);
  const draggingPointer = useRef<number | null>(null);
  const [keyboardInspection, setKeyboardInspection] = useState(false);
  const vectorCache = useRef<{
    key: string;
    geometry: MarketSeriesGeometry;
    paths: readonly SlugVectorPath[];
  } | null>(null);
  const { canvasRef, webGpuReady, webGpuUnavailable } = useSlugSurface(
    (height, width) => {
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      const key = `${theme}:${selection.selectedId}:${height}:${width}:${pixelRatio}`;
      if (
        !vectorCache.current ||
        vectorCache.current.key !== key ||
        vectorCache.current.geometry !== geometry
      )
        vectorCache.current = {
          key,
          geometry,
          paths: paintMarketSeries(
            geometry,
            theme,
            selection.selectedId,
            height / pixelRatio,
            width / pixelRatio,
          ),
        };
      return vectorCache.current.paths;
    },
    scheduler,
    {
      selection: () => [
        geometry.candles[selectedIndex]?.x ?? 0,
        0.14,
        selectedIndex >= 0 ? 1 : 0,
        theme === "light" ? 1 : 0,
      ],
      onReady: () => {
        if (reduced || !world.isInitialized) return;
        const start = performance.now();
        world.set(MarketSeriesPresentation, {
          revealing: true,
          arrivalStart: start,
          arrivalUntil: start + 1200,
          phase: "arriving",
        });
      },
      motion: (time) => {
        const state = world.isInitialized ? world.get(MarketSeriesPresentation) : undefined;
        return marketSeriesMotion(
          time,
          state?.arrivalStart ?? 0,
          state?.arrivalUntil ?? 0,
          state?.revealing ?? false,
          reduced,
        );
      },
      isAnimating: () =>
        world.isInitialized &&
        !reduced &&
        performance.now() < (world.get(MarketSeriesPresentation)?.arrivalUntil ?? 0),
    },
  );
  const colors = palette[theme];
  const pulseStyle: Record<string, string> = { "--chart-pulse": colors.line };
  const selectAt = (index: number, pin = false) => {
    const candle = candles[index];
    if (!candle) return;
    (pin ? selection.select : selection.focus)(candleId(candle));
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      selection.clear();
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      setKeyboardInspection(true);
      const next = Math.max(
        0,
        Math.min(
          candles.length - 1,
          (selectedIndex < 0 ? 0 : selectedIndex) + (event.key === "ArrowRight" ? 1 : -1),
        ),
      );
      selectAt(next);
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (selectedIndex >= 0) selectAt(selectedIndex, true);
    }
  };
  const pointerIndex = (x: number, bounds: DOMRect) => {
    setKeyboardInspection(false);
    const clip = ((x - bounds.left) / bounds.width) * 2 - 1;
    return geometry.candles.reduce(
      (nearest, c, index) =>
        Math.abs(c.x - clip) < Math.abs(geometry.candles[nearest]!.x - clip) ? index : nearest,
      0,
    );
  };
  return (
    <>
      <div
        className={[stylex.props(styles.root).className, className].filter(Boolean).join(" ")}
        data-market-series=""
        data-theme={theme}
        data-phase={pulse ? "arriving" : "settled"}
        data-patch-protected="chart"
        data-renderer={webGpuReady ? "typegpu-slug" : "svg-fallback"}
        data-selected-candle={selection.selectedId ?? ""}
        data-confirmed-version={version}
        style={pulseStyle}
        role="group"
        aria-label={ariaLabel}
      >
        <canvas
          ref={canvasRef}
          {...stylex.props(styles.canvas)}
          aria-hidden="true"
          data-renderer="typegpu-slug"
          data-draw-count="0"
          style={{ visibility: webGpuReady ? "visible" : "hidden" }}
        />
        <svg
          className={stylex.props(styles.fallback).className}
          viewBox="-1 -1 2 2"
          preserveAspectRatio="none"
          aria-hidden="true"
          data-webgpu-fallback={webGpuUnavailable ? "unavailable" : "loading"}
          style={{
            display: webGpuReady ? "none" : "block",
            opacity: webGpuUnavailable || reduced ? 1 : 0,
          }}
        >
          <g transform="scale(1 -1)">
            {[-0.45, -0.05, 0.35, 0.75].map((y) => (
              <line
                key={y}
                x1="-0.92"
                x2="0.92"
                y1={y}
                y2={y}
                stroke={colors.grid}
                strokeOpacity=".35"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {geometry.candles.map((candle) => {
              const color = candle.close >= candle.open ? colors.up : colors.down;
              const selected = candle.id === selection.selectedId;
              return (
                <g key={candle.id} opacity={selection.selectedId && selected ? 0.75 : 0.18}>
                  <line
                    x1={candle.x}
                    x2={candle.x}
                    y1={candle.high}
                    y2={candle.low}
                    stroke={color}
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <rect
                    x={candle.x - 0.65 / candles.length}
                    y={-0.86}
                    width={1.3 / candles.length}
                    height={candle.volume * 0.2}
                    fill={color}
                    opacity=".3"
                  />
                </g>
              );
            })}
            {selectedIndex >= 0 &&
              geometry.candles.slice(1).map((candle, index) => {
                const from = geometry.candles[index]!;
                const distance = Math.abs(
                  (from.x + candle.x) / 2 - geometry.candles[selectedIndex]!.x,
                );
                return distance < 0.14 ? (
                  <line
                    key={`rim:${candle.id}`}
                    x1={from.x}
                    x2={candle.x}
                    y1={from.close}
                    y2={candle.close}
                    stroke={colors.line}
                    strokeWidth={theme === "light" ? "3" : "6"}
                    vectorEffect="non-scaling-stroke"
                    opacity={(1 - distance / 0.14) * (theme === "light" ? 0.08 : 0.24)}
                  />
                ) : null;
              })}
            {geometry.candles.slice(1).map((candle, index) => {
              const from = geometry.candles[index]!;
              return (
                <line
                  key={`close:${candle.id}`}
                  x1={from.x}
                  x2={candle.x}
                  y1={from.close}
                  y2={candle.close}
                  stroke={colors.line}
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                  opacity={selectedIndex >= 0 && index + 1 > selectedIndex ? 0.18 : 0.82}
                />
              );
            })}
            {selection.selectedId
              ? (() => {
                  const selected = geometry.candles.find(
                    (candle) => candle.id === selection.selectedId,
                  );
                  return selected ? (
                    <>
                      <line
                        x1={selected.x}
                        x2={selected.x}
                        y1="-.45"
                        y2=".75"
                        stroke={colors.line}
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                        opacity=".55"
                      />
                      <line
                        x1={selected.x}
                        x2=".92"
                        y1={selected.close}
                        y2={selected.close}
                        stroke={colors.line}
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                        opacity=".55"
                      />
                    </>
                  ) : null;
                })()
              : null}
          </g>
        </svg>
        {!webGpuReady && selectedIndex >= 0 && (
          <span
            aria-hidden="true"
            data-market-fallback-marker=""
            style={{
              position: "absolute",
              pointerEvents: "none",
              width: 8,
              height: 8,
              borderRadius: "50%",
              backgroundColor: colors.line,
              left: `${((geometry.candles[selectedIndex]!.x + 1) / 2) * 100}%`,
              top: `${((1 - geometry.candles[selectedIndex]!.close) / 2) * 100}%`,
              transform: "translate(-50%, -50%)",
            }}
          />
        )}
        <div
          {...stylex.props(styles.pulse)}
          data-pulse={pulse ? "active" : "settled"}
          style={{
            opacity: pulse ? 0.72 : 0,
            transition: reduced ? "none" : "opacity 180ms ease-out",
          }}
        />
        <div
          ref={interactionRef}
          {...stylex.props(styles.interaction)}
          tabIndex={0}
          role="application"
          aria-label="Select a candle with the arrow keys"
          onKeyDown={onKeyDown}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            draggingPointer.current = event.pointerId;
            event.currentTarget.setPointerCapture(event.pointerId);
            selectAt(
              pointerIndex(event.clientX, event.currentTarget.getBoundingClientRect()),
              true,
            );
          }}
          onPointerMove={(event) => {
            if (!event.isPrimary) return;
            const index = pointerIndex(event.clientX, event.currentTarget.getBoundingClientRect());
            if (draggingPointer.current === event.pointerId) {
              selectAt(index, true);
              return;
            }
            if (event.pointerType === "touch") return;
            // A new mouse inspection resumes scrubbing after a pinned click.
            // Other collection views retain their normal pin-over-hover precedence.
            if (selection.pinnedId !== null) selection.clear();
            const candle = candles[index];
            selection.inspect(candle ? candleId(candle) : null);
          }}
          onPointerUp={(event) => {
            if (draggingPointer.current !== event.pointerId) return;
            selectAt(
              pointerIndex(event.clientX, event.currentTarget.getBoundingClientRect()),
              true,
            );
            draggingPointer.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={(event) => {
            if (draggingPointer.current !== event.pointerId) return;
            draggingPointer.current = null;
            selection.clear();
          }}
          onLostPointerCapture={() => {
            draggingPointer.current = null;
          }}
          onPointerLeave={() => {
            if (draggingPointer.current === null) selection.inspect(null);
          }}
          onBlur={() => selection.focus(null)}
          onClick={(event) =>
            selectAt(pointerIndex(event.clientX, event.currentTarget.getBoundingClientRect()), true)
          }
        />
        <div
          {...stylex.props(styles.labels)}
          style={{
            fontFamily: tokens.fontUi,
            fontSize: 11,
            color: colors.text,
          }}
          aria-hidden="true"
        >
          {[0, 1, 2, 3].map((index) => (
            <span
              key={index}
              style={{
                position: "absolute",
                right: 0,
                top: `${12.5 + index * 20}%`,
                transform: "translateY(-50%)",
                background: theme === "dark" ? "#1c1a21" : "#fffef9",
                paddingInline: 4,
              }}
            >
              {Math.round(
                geometry.max - ((geometry.max - geometry.min) * index) / 3,
              ).toLocaleString("en-US")}
            </span>
          ))}
          {selection.selectedId
            ? (() => {
                const selected = candles.find(
                  (candle) => `candle:${candle.time}` === selection.selectedId,
                );
                const selectedGeometry = geometry.candles.find(
                  (candle) => candle.id === selection.selectedId,
                );
                return selected && selectedGeometry ? (
                  <FollowY
                    position={(1 - selectedGeometry.close) / 2}
                    world={world}
                    scheduler={scheduler}
                    immediate={reduced || keyboardInspection}
                  >
                    <span
                      data-market-crosshair-value=""
                      style={{
                        position: "absolute",
                        right: 0,
                        top: 0,
                        transform: "translateY(-50%)",
                        background: colors.line,
                        color: theme === "dark" ? "#111014" : "#fffef9",
                        paddingInline: 4,
                        fontFamily: tokens.fontMono,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      ${selected.close.split(".")[0]!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.
                      {(selected.close.split(".")[1] ?? "").padEnd(2, "0")}
                    </span>
                  </FollowY>
                ) : null;
              })()
            : null}
          <span style={{ position: "absolute", left: 0, bottom: 0 }}>Volume (BTC)</span>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontFamily: tokens.fontUi,
          fontSize: 11,
          color: colors.text,
        }}
      >
        <time>{formatTime(candles[0]?.time)}</time>
        <time>{formatTime(candles.at(-1)?.time)}</time>
      </div>
    </>
  );
}

export const Plot = component({
  traits: [],
  collections: { candles: Candles },
  inputs: {
    candles: marketInputs.candles,
    currentPrice: marketInputs.currentPrice,
    theme: marketInputs.theme,
    scheduler: marketInputs.scheduler,
  },
  render(props: MarketSeriesProps, view) {
    return <MarketSeriesPlot {...props} selection={view.candles} />;
  },
});

export const Readout = component({
  traits: [],
  collections: { candles: Candles },
  inputs: { candles: marketInputs.candles },
  render({ candles }: CandleInput, view) {
    const selected = candles.find((candle) => candleId(candle) === view.candles.selectedId);
    return <MarketCandleReadout candle={selected ?? candles.at(-1)} selected={!!selected} />;
  },
});

export const CandleRow = component({
  traits: [Inspectable, Selectable, HighlightTarget, TargetPresentation],
  render({ candle }: { candle: MarketCandle }, { bind, read }) {
    const selected = read(TargetPresentation)?.selected ?? false;
    const { onPointerOver, onPointerOut, ...buttonBind } = bind;
    return (
      <tr
        onPointerOver={onPointerOver}
        onPointerOut={onPointerOut}
        data-candle-row={candleId(candle)}
        data-selected={selected}
        style={{
          background: selected
            ? `color-mix(in srgb, ${tokens.colorViolet} 10%, transparent)`
            : undefined,
        }}
      >
        <th scope="row" {...stylex.props(dataTableStyles.cell, dataTableStyles.rowLabel)}>
          <button
            type="button"
            {...buttonBind}
            aria-label={`Inspect candle ${new Date(candle.time * 1000).toISOString()}`}
            style={{
              font: "inherit",
              color: "inherit",
              background: "transparent",
              border: 0,
              padding: 0,
              textAlign: "left",
            }}
          >
            {formatTime(candle.time)}
          </button>
        </th>
        <td {...stylex.props(dataTableStyles.cell)}>{candle.open}</td>
        <td {...stylex.props(dataTableStyles.cell)}>{candle.high}</td>
        <td {...stylex.props(dataTableStyles.cell)}>{candle.low}</td>
        <td {...stylex.props(dataTableStyles.cell)}>{candle.close}</td>
        <td {...stylex.props(dataTableStyles.cell)}>{candle.volume}</td>
        <td aria-hidden="true" data-table-actions="" {...stylex.props(dataTableStyles.cell)} />
      </tr>
    );
  },
});

export const CandleTable = component({
  traits: [],
  components: { Row: CandleRow },
  inputs: { candles: marketInputs.candles },
  render(
    { candles, ariaLabel = "Market price series" }: CandleInput & { ariaLabel?: string },
    view,
  ) {
    const { Row } = view;
    return (
      <DataTableDisclosure label="View candle data">
        <div>
          <table {...stylex.props(dataTableStyles.table)}>
            <caption {...stylex.props(dataTableStyles.caption)}>{ariaLabel}</caption>
            <DataTableHeader>
              <th
                scope="col"
                {...stylex.props(
                  dataTableStyles.cell,
                  dataTableStyles.header,
                  dataTableStyles.rowLabel,
                )}
              >
                Time
              </th>
              <th scope="col" {...stylex.props(dataTableStyles.cell, dataTableStyles.header)}>
                Open
              </th>
              <th scope="col" {...stylex.props(dataTableStyles.cell, dataTableStyles.header)}>
                High
              </th>
              <th scope="col" {...stylex.props(dataTableStyles.cell, dataTableStyles.header)}>
                Low
              </th>
              <th scope="col" {...stylex.props(dataTableStyles.cell, dataTableStyles.header)}>
                Close
              </th>
              <th scope="col" {...stylex.props(dataTableStyles.cell, dataTableStyles.header)}>
                Volume
              </th>
            </DataTableHeader>
            <tbody>
              {candles.map((candle) => (
                <Row key={candle.time} id={candleId(candle)} candle={candle} />
              ))}
            </tbody>
          </table>
        </div>
      </DataTableDisclosure>
    );
  },
});

export const Market = compose({
  components: { Plot, Readout, Table: CandleTable },
  render(_props, { Plot: BoundPlot, Readout: BoundReadout, Table }) {
    return (
      <>
        <BoundPlot />
        <BoundReadout />
        <Table />
      </>
    );
  },
});

export function MarketSeries(props: MarketSeriesProps) {
  return (
    <Market
      candles={props.candles}
      currentPrice={props.currentPrice}
      theme={props.theme}
      scheduler={props.scheduler}
    >
      <Market.Plot
        ariaLabel={props.ariaLabel}
        className={props.className}
        reducedMotion={props.reducedMotion}
      />
      <Market.Readout />
      <Market.Table ariaLabel={props.ariaLabel} />
    </Market>
  );
}

function formatTime(seconds: number | undefined) {
  return seconds === undefined
    ? ""
    : new Date(seconds * 1000).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}
