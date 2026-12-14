"use client";

import { useMemo, useRef, type CSSProperties } from "react";
import type { DemandScheduler } from "../behaviors/demand-scheduler.ts";
import type { SaleGoalCoverageDto } from "../domain/src/sale-goal-coverage.ts";
import { lowerPath, type PathCommand, type PathPoint } from "./vector-path.ts";
import type { SlugVectorPath } from "./slug-vector-renderer.ts";
import { useSlugSurface } from "./use-slug-surface.ts";
import {
  hitTestFundingWaterfall,
  projectFundingWaterfall,
  type FundingWaterfallProjection,
  type FundingWaterfallStageId,
} from "./funding-waterfall-geometry.ts";

export type FundingWaterfallProps = Readonly<{
  coverage: SaleGoalCoverageDto;
  theme: "light" | "dark";
  scheduler: DemandScheduler | null;
  selectedId: string | null;
  onInspect: (id: string | null) => void;
  onActivate: (id: string) => void;
  ariaLabel: string;
}>;

type FundingPalette = Readonly<Record<FundingWaterfallStageId | "connector" | "rim", string>>;

const palette = {
  light: {
    proceeds: "#665D6B",
    reserve: "#E96532",
    goal: "#8D6CE8",
    remainder: "#B3BE28",
    connector: "#827987",
    rim: "#FFFFFF",
  },
  dark: {
    proceeds: "#B7AEBB",
    reserve: "#FF784F",
    goal: "#B49AFF",
    remainder: "#D4DF36",
    connector: "#8B8292",
    rim: "#FFFFFF",
  },
} as const;

const styles: Readonly<Record<"root" | "canvas" | "svg", CSSProperties>> = {
  root: {
    position: "relative",
    width: "100%",
    height: "clamp(120px, 28vw, 144px)",
    maxHeight: 144,
    minHeight: 120,
    overflow: "hidden",
    touchAction: "pan-y",
  },
  canvas: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
  },
  svg: {
    display: "block",
    width: "100%",
    height: "100%",
    overflow: "visible",
  },
};

function roundedRect(x: number, y: number, width: number, height: number): PathCommand[] {
  const right = x + width;
  const bottom = y + height;
  const radius = Math.min(0.018, width * 0.22, height / 2);
  if (radius <= 0) return [];
  return [
    { type: "M", to: [x + radius, y] },
    { type: "L", to: [right - radius, y] },
    { type: "Q", control: [right, y], to: [right, y + radius] },
    { type: "L", to: [right, bottom - radius] },
    { type: "Q", control: [right, bottom], to: [right - radius, bottom] },
    { type: "L", to: [x + radius, bottom] },
    { type: "Q", control: [x, bottom], to: [x, bottom - radius] },
    { type: "L", to: [x, y + radius] },
    { type: "Q", control: [x, y], to: [x + radius, y] },
    { type: "Z" },
  ];
}

function rgba(hex: string, alpha: number): readonly [number, number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
    alpha,
  ];
}

function lowered(commands: readonly PathCommand[], transform: (point: PathPoint) => PathPoint) {
  return lowerPath(
    commands.map((command): PathCommand => {
      if (command.type === "M" || command.type === "L")
        return { ...command, to: transform(command.to) };
      if (command.type === "Q")
        return { ...command, control: transform(command.control), to: transform(command.to) };
      if (command.type === "C")
        return {
          ...command,
          control1: transform(command.control1),
          control2: transform(command.control2),
          to: transform(command.to),
        };
      return command;
    }),
    { cubicTolerance: 0.0001 },
  );
}

function svgPath(commands: readonly PathCommand[]): string {
  return commands
    .map((command) => {
      if (command.type === "M" || command.type === "L")
        return `${command.type}${command.to[0]},${command.to[1]}`;
      if (command.type === "Q")
        return `Q${command.control[0]},${command.control[1]} ${command.to[0]},${command.to[1]}`;
      if (command.type === "C")
        return `C${command.control1[0]},${command.control1[1]} ${command.control2[0]},${command.control2[1]} ${command.to[0]},${command.to[1]}`;
      return "Z";
    })
    .join(" ");
}

function stageCommands(projection: FundingWaterfallProjection, id: FundingWaterfallStageId) {
  const stage = projection.stages.find((item) => item.id === id);
  return stage ? roundedRect(stage.x, stage.y, stage.width, stage.height) : [];
}

function makeSlugPaths(
  projection: FundingWaterfallProjection,
  colors: FundingPalette,
  selectedId: string | null,
): readonly SlugVectorPath[] {
  if (projection.state !== "ready") return [];
  const paths: SlugVectorPath[] = [];
  const toSlug = ([x, y]: PathPoint): PathPoint => [x * 2 - 1, 1 - y * 2];

  for (const [index, connector] of projection.connectors.entries()) {
    const commands = roundedRect(
      connector.fromX,
      connector.y - 0.0025,
      connector.toX - connector.fromX,
      0.005,
    );
    const loweredPath = lowered(commands, toSlug);
    if (!loweredPath.bounds) continue;
    const color = rgba(colors.connector, 0.5);
    paths.push({
      id: `funding-waterfall:connector:${index}`,
      curves: loweredPath.curves,
      bounds: loweredPath.bounds,
      startColor: color,
      endColor: color,
      gradient: [-1, 0, 1, 0],
      motionWeight: 0,
    });
  }

  for (const stage of projection.stages) {
    const commands = stageCommands(projection, stage.id);
    const loweredPath = lowered(commands, toSlug);
    if (!loweredPath.bounds) continue;
    const color = rgba(colors[stage.id], selectedId && selectedId !== stage.id ? 0.4 : 0.92);
    paths.push({
      id: `funding-waterfall:${stage.id}`,
      curves: loweredPath.curves,
      bounds: loweredPath.bounds,
      startColor: color,
      endColor: color,
      gradient: [-1, 0, 1, 0],
      motionWeight: selectedId === stage.id ? 2 : 0,
    });
    if (selectedId === stage.id) {
      const inset = 0.004;
      const rimCommands = roundedRect(
        stage.x + inset,
        stage.y + inset,
        stage.width - inset * 2,
        Math.min(0.012, stage.height / 3),
      );
      const rim = lowered(rimCommands, toSlug);
      if (rim.bounds)
        paths.push({
          id: `funding-waterfall:rim:${stage.id}`,
          curves: rim.curves,
          bounds: rim.bounds,
          startColor: rgba(colors.rim, 0.28),
          endColor: rgba(colors.rim, 0.28),
          gradient: [-1, 0, 1, 0],
          motionWeight: 2,
        });
    }
  }
  return paths;
}

/** Four-stage exact proposal view. Labels and amounts remain in the DOM caller. */
export function FundingWaterfall({
  coverage,
  theme,
  scheduler,
  selectedId,
  onInspect,
  onActivate,
  ariaLabel,
}: FundingWaterfallProps) {
  const projection = useMemo(() => projectFundingWaterfall(coverage), [coverage]);
  const colors = palette[theme];
  const plotRef = useRef<HTMLDivElement | null>(null);
  const inspected = useRef<string | null>(null);
  const pathCache = useRef<{ key: string; paths: readonly SlugVectorPath[] } | null>(null);
  const { canvasRef, webGpuReady, webGpuUnavailable } = useSlugSurface(
    () => {
      const key = `${theme}:${selectedId ?? ""}:${projection.state}:${projection.stages.map((stage) => `${stage.id}:${stage.y}:${stage.height}`).join("|")}`;
      if (!pathCache.current || pathCache.current.key !== key)
        pathCache.current = { key, paths: makeSlugPaths(projection, colors, selectedId) };
      return pathCache.current.paths;
    },
    scheduler,
    {
      selection: () => {
        const selected = projection.stages.find((stage) => stage.id === selectedId);
        return [
          selected ? (selected.x + selected.width / 2) * 2 - 1 : 0,
          0.2,
          selected ? 0.24 : 0,
          theme === "light" ? 1 : 0,
        ];
      },
    },
  );

  const hitAt = (clientX: number, clientY: number) => {
    const bounds = plotRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null;
    return hitTestFundingWaterfall(
      projection,
      (clientX - bounds.left) / bounds.width,
      (clientY - bounds.top) / bounds.height,
    );
  };
  const inspect = (id: string | null) => {
    if (inspected.current === id) return;
    inspected.current = id;
    onInspect(id);
  };

  return (
    <div
      ref={plotRef}
      role="img"
      aria-label={ariaLabel}
      data-funding-waterfall=""
      onPointerMove={(event) => {
        if (event.pointerType !== "touch") inspect(hitAt(event.clientX, event.clientY));
      }}
      onPointerLeave={() => inspect(null)}
      onClick={(event) => {
        const id = hitAt(event.clientX, event.clientY);
        if (id) onActivate(id);
      }}
      data-funding-waterfall-state={projection.state}
      data-selected-stage={selectedId ?? ""}
      data-patch-protected="chart"
      data-renderer={webGpuReady ? "typegpu-slug" : "svg-fallback"}
      style={styles.root}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-renderer="typegpu-slug"
        data-draw-count="0"
        style={{ ...styles.canvas, visibility: webGpuReady ? "visible" : "hidden" }}
      />
      <svg
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        aria-hidden="true"
        data-path-count={
          projection.state === "ready"
            ? projection.stages.filter((stage) => stage.amountMinor > 0n).length +
              projection.connectors.length
            : 0
        }
        data-webgpu-fallback={webGpuUnavailable ? "unavailable" : "loading"}
        style={{ ...styles.svg, display: webGpuReady ? "none" : "block" }}
      >
        {projection.state === "ready" && (
          <g aria-hidden="true">
            {projection.connectors.map((connector, index) => (
              <path
                key={`connector-${index}`}
                d={svgPath(
                  roundedRect(
                    connector.fromX,
                    connector.y - 0.0025,
                    connector.toX - connector.fromX,
                    0.005,
                  ),
                )}
                fill={colors.connector}
                opacity={0.5}
              />
            ))}
            {projection.stages.map((stage) => {
              if (stage.amountMinor === 0n || stage.height <= 0) return null;
              const selected = selectedId === stage.id;
              const dimmed = selectedId !== null && !selected;
              const commands = stageCommands(projection, stage.id);
              return (
                <g key={stage.id} data-stage={stage.id}>
                  <path
                    d={svgPath(commands)}
                    fill={colors[stage.id]}
                    fillOpacity={dimmed ? 0.4 : 0.92}
                    stroke={selected ? colors.rim : "none"}
                    strokeOpacity={selected ? 0.3 : 0}
                    strokeWidth={selected ? 0.003 : 0}
                    data-stage-shape={stage.id}
                  />
                </g>
              );
            })}
          </g>
        )}
      </svg>
    </div>
  );
}
