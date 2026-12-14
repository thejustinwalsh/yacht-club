"use client";
import { useEffect, useRef } from "react";
import * as stylex from "@stylexjs/stylex";
import type { DemandScheduler } from "../behaviors/demand-scheduler";
import { formatMoneyValue } from "../ui/money-input";
import { tokens } from "../ui/tokens.stylex";
import { lowerPath } from "./vector-path";
import type { SlugVectorPath } from "./slug-vector-renderer";
import { useSlugSurface } from "./use-slug-surface";
import { createSpendingRhythmGeometry } from "./spending-rhythm-geometry";

type Days = Parameters<typeof createSpendingRhythmGeometry>[0];
const s = stylex.create({
  root: { display: "grid", gap: tokens.space2, minWidth: 0 },
  plot: { position: "relative", height: 190, minWidth: 0, touchAction: "pan-y" },
  grid: {
    position: "absolute",
    inset: "9% 3% 5%",
    borderBottom: `1px solid ${tokens.colorBorder}`,
    backgroundImage: `linear-gradient(to top, ${tokens.colorBorder} 1px, transparent 1px)`,
    backgroundSize: "100% 50%",
    opacity: 0.5,
    pointerEvents: "none",
  },
  layer: { position: "absolute", inset: 0, width: "100%", height: "100%" },
  axis: {
    display: "flex",
    justifyContent: "space-between",
    gap: tokens.space3,
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.625rem",
  },
});

/** Exact values stay in the DOM; geometry alone is normalized for the GPU. */
export function SpendingRhythm({
  days,
  period,
  theme,
  selectedId,
  scheduler,
  onHover,
  onActivate,
  height = 190,
}: {
  days: Days;
  period: { startsOn: string; endsOn: string };
  theme: "light" | "dark";
  selectedId: string | null;
  scheduler: DemandScheduler | null;
  onHover: (id: string | null) => void;
  onActivate: (id: string) => void;
  height?: number;
}) {
  const geometry = createSpendingRhythmGeometry(days, period);
  const pulse = useRef(0);
  const reduced = useRef(false);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      reduced.current = media.matches;
      if (media.matches) pulse.current = 0;
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    pulse.current = reduced.current ? 0 : performance.now() + 380;
  }, [selectedId]);
  const bars = geometry.bars
    .flatMap((bar) => [
      {
        id: `${bar.date}:spend`,
        date: bar.date,
        x: bar.x,
        width: bar.width * 0.62,
        height: bar.spendingHeight * 0.62,
        color: theme === "dark" ? [0.7, 0.6, 1] : [0.39, 0.21, 0.84],
        kind: "bar" as const,
      },
      {
        id: `${bar.date}:refund`,
        date: bar.date,
        x: bar.x + bar.width * 0.68,
        width: bar.width * 0.3,
        height: bar.refundHeight * 0.62,
        color: theme === "dark" ? [0.85, 0.94, 0.14] : [0.44, 0.5, 0],
        kind: "bar" as const,
      },
    ])
    .filter((mark) => mark.height > 0);
  const heatCells = geometry.purchaseCells.map((cell) => ({
    id: cell.id,
    date: cell.date,
    x: cell.x,
    width: cell.width,
    height: 1,
    color: theme === "dark" ? [0.7, 0.6, 1] : [0.39, 0.21, 0.84],
    intensity: cell.intensity,
    kind: "heat" as const,
  }));
  const marks = [...bars, ...heatCells];
  const paths: SlugVectorPath[] = marks.map((mark) => {
    const x = -0.94 + mark.x * 1.88,
      width = mark.width * 1.88;
    const y = mark.kind === "heat" ? 0.32 : -0.9;
    const height = mark.kind === "heat" ? 0.29 : mark.height * 1.15;
    const path = lowerPath([
      { type: "M", to: [x, y] },
      { type: "L", to: [x + width, y] },
      { type: "L", to: [x + width, y + height] },
      { type: "L", to: [x, y + height] },
      { type: "Z" },
    ]);
    const alpha = selectedId && selectedId !== mark.date ? 0.3 : 1;
    const intensity = mark.kind === "heat" ? 0.24 + mark.intensity * 0.76 : 1;
    const [r, g, b] = mark.color;
    return {
      id: mark.id,
      curves: path.curves,
      bounds: path.bounds!,
      startColor: [r!, g!, b!, alpha * intensity * 0.55],
      endColor: [r!, g!, b!, alpha * intensity],
      gradient: [x, y, x, y + height],
      motionWeight: selectedId === mark.date ? 1 : 0,
    };
  });
  const selectedBar = geometry.bars.find((bar) => bar.date === selectedId);
  const { canvasRef, webGpuReady } = useSlugSurface(() => paths, scheduler, {
    isAnimating: () => !reduced.current && performance.now() < pulse.current,
    motion: (time) => [
      2,
      selectedBar ? -0.94 + (selectedBar.x + selectedBar.width / 2) * 1.88 : 0,
      reduced.current ? 0 : Math.max(0, (pulse.current - time) / 380) * 0.55,
      0.4,
    ],
  });
  function hit(clientX: number, element: HTMLElement) {
    const rect = element.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width - 0.03) / 0.94;
    return geometry.bars.reduce<(typeof geometry.bars)[number] | null>(
      (nearest, bar) =>
        !nearest ||
        Math.abs(bar.x + bar.width / 2 - x) < Math.abs(nearest.x + nearest.width / 2 - x)
          ? bar
          : nearest,
      null,
    )?.date;
  }
  return (
    <div
      {...stylex.props(s.root)}
      data-spending-rhythm=""
      data-patch-protected="chart"
      data-renderer={webGpuReady ? "typegpu-slug" : "svg-fallback"}
      data-selected-day={selectedId ?? ""}
    >
      <div {...stylex.props(s.axis)}>
        <span>
          {days[0]
            ? formatMoneyValue({
                currency: days[0].spending.currency,
                minor: geometry.maximumMinor,
              })
            : "0"}
        </span>
        <span>
          <span style={{ color: theme === "dark" ? "#B49AFF" : "#6435D7" }}>Purchases</span> ·{" "}
          <span style={{ color: theme === "dark" ? "#D9EF24" : "#718000" }}>Refunds</span>
        </span>
      </div>
      <div
        {...stylex.props(s.plot)}
        style={{ height }}
        role="img"
        aria-label="Recorded daily purchase intensity map above daily purchase and refund bars. Blank dates have no recorded purchases. Exact values follow in View data."
        onPointerMove={(event) => onHover(hit(event.clientX, event.currentTarget) ?? null)}
        onPointerLeave={() => onHover(null)}
        onClick={(event) => {
          const date = hit(event.clientX, event.currentTarget);
          if (date) onActivate(date);
        }}
      >
        <div {...stylex.props(s.grid)} aria-hidden="true" />
        <canvas
          ref={canvasRef}
          {...stylex.props(s.layer)}
          aria-hidden="true"
          style={{ visibility: webGpuReady ? "visible" : "hidden" }}
        />
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          {...stylex.props(s.layer)}
          aria-hidden="true"
          style={{ visibility: webGpuReady ? "hidden" : "visible" }}
        >
          {marks.map((mark) => (
            <rect
              key={mark.id}
              x={3 + mark.x * 94}
              width={mark.width * 94}
              y={mark.kind === "heat" ? 17 : 91 - mark.height * 55}
              height={mark.kind === "heat" ? 16 : mark.height * 55}
              fill={`rgb(${mark.color.map((c) => c * 255).join(" ")})`}
              opacity={
                (selectedId && selectedId !== mark.date ? 0.3 : 1) *
                (mark.kind === "heat" ? 0.24 + mark.intensity * 0.76 : 1)
              }
            />
          ))}
        </svg>
      </div>
      <div {...stylex.props(s.axis)}>
        <time dateTime={period.startsOn}>{period.startsOn}</time>
        <time dateTime={period.endsOn}>{period.endsOn}</time>
      </div>
    </div>
  );
}
