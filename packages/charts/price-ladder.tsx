"use client";
import type { DemandScheduler } from "../behaviors/demand-scheduler";
import { useSlugSurface } from "./use-slug-surface";
import { lowerPath, type PathCommand } from "./vector-path";
import type { SlugVectorPath } from "./slug-vector-renderer";
export interface PriceLadderMarker {
  readonly id: string;
  readonly position: number;
  readonly color: string;
}
export interface PriceLadderProps {
  readonly markers: readonly PriceLadderMarker[];
  readonly observedId: string;
  readonly selectedId: string | null;
  readonly theme: "light" | "dark";
  readonly scheduler: DemandScheduler | null;
  readonly ariaLabel: string;
}
const x = (position: number) => -0.86 + position * 1.72;
function rgba(hex: string, alpha: number): readonly [number, number, number, number] {
  if (!/^#[a-f0-9]{6}$/i.test(hex)) throw new Error("Price ladder needs a six-digit color.");
  return [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
    alpha,
  ];
}
function rect(a: number, b: number, h: number): readonly PathCommand[] {
  return [
    { type: "M", to: [a, -h] },
    { type: "L", to: [b, -h] },
    { type: "L", to: [b, h] },
    { type: "L", to: [a, h] },
    { type: "Z" },
  ];
}
function dot(cx: number, rx: number, ry: number): readonly PathCommand[] {
  return [
    { type: "M", to: [cx + rx, 0] },
    { type: "Q", control: [cx + rx, ry], to: [cx, ry] },
    { type: "Q", control: [cx - rx, ry], to: [cx - rx, 0] },
    { type: "Q", control: [cx - rx, -ry], to: [cx, -ry] },
    { type: "Q", control: [cx + rx, -ry], to: [cx + rx, 0] },
    { type: "Z" },
  ];
}
/** Renderer-only numeric positions; exact financial operands remain in the domain and DOM. */
export function PriceLadder({
  markers,
  observedId,
  selectedId,
  theme,
  scheduler,
  ariaLabel,
}: PriceLadderProps) {
  for (const marker of markers)
    if (!Number.isFinite(marker.position) || marker.position < 0 || marker.position > 1)
      throw new Error("Price marker must lie within its explicit domain.");
  if (markers.length > 32 || new Set(markers.map((m) => m.id)).size !== markers.length)
    throw new Error("Price ladder requires bounded unique markers.");
  const observed = markers.find((m) => m.id === observedId);
  const paint = (height: number, width: number): readonly SlugVectorPath[] => {
    const paths: SlugVectorPath[] = [];
    const add = (id: string, commands: readonly PathCommand[], color: string, alpha = 1) => {
      const path = lowerPath(commands);
      if (path.bounds)
        paths.push({
          id,
          curves: path.curves,
          bounds: path.bounds,
          startColor: rgba(color, alpha),
          endColor: rgba(color, alpha),
          gradient: [-1, 0, 1, 0],
        });
    };
    add("rail", rect(-0.86, 0.86, 2 / height), theme === "dark" ? "#55515f" : "#c2bec8");
    if (observed && observed.position > 0)
      add(
        "observed-rail",
        rect(-0.86, x(observed.position), 3 / height),
        theme === "dark" ? "#b49aff" : "#6435d7",
      );
    for (const marker of markers) {
      const active = selectedId === marker.id;
      add(
        `halo:${marker.id}`,
        dot(x(marker.position), 20 / width, 20 / height),
        marker.color,
        active ? 0.14 : 0.06,
      );
      if (active) {
        add(
          `halo:inner:${marker.id}`,
          dot(x(marker.position), 13 / width, 13 / height),
          marker.color,
          0.28,
        );
        add(
          `rail-glow:${marker.id}`,
          rect(x(marker.position) - 18 / width, x(marker.position) + 18 / width, 5 / height),
          marker.color,
          0.24,
        );
      }
      add(
        marker.id,
        dot(x(marker.position), 12 / width, 12 / height),
        marker.color,
        selectedId && !active ? 0.5 : 1,
      );
    }
    return paths;
  };
  const { canvasRef, webGpuReady, webGpuUnavailable } = useSlugSurface(paint, scheduler);
  return (
    <div
      role="img"
      aria-label={ariaLabel}
      data-price-ladder=""
      data-patch-protected="chart"
      data-renderer={webGpuReady ? "typegpu-slug" : "svg-fallback"}
      style={{ position: "relative", height: 80, width: "100%" }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-renderer="typegpu-slug"
        data-draw-count="0"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          visibility: webGpuReady ? "visible" : "hidden",
        }}
      />
      <svg
        viewBox="0 0 1000 80"
        preserveAspectRatio="none"
        aria-hidden="true"
        data-webgpu-fallback={webGpuUnavailable ? "unavailable" : "loading"}
        style={{
          display: webGpuReady ? "none" : "block",
          width: "100%",
          height: "100%",
        }}
      >
        <line
          x1="70"
          x2="930"
          y1="40"
          y2="40"
          stroke={theme === "dark" ? "#55515f" : "#c2bec8"}
          strokeWidth="2"
        />
        {observed ? (
          <line
            x1="70"
            x2={70 + observed.position * 860}
            y1="40"
            y2="40"
            stroke={theme === "dark" ? "#b49aff" : "#6435d7"}
            strokeWidth="3"
          />
        ) : null}
        {markers.map((marker) => {
          const markerX = 70 + marker.position * 860;
          const active = selectedId === marker.id;
          return (
            <g key={marker.id}>
              {active ? (
                <>
                  <line
                    x1={markerX - 18}
                    x2={markerX + 18}
                    y1="40"
                    y2="40"
                    stroke={marker.color}
                    strokeWidth="10"
                    opacity="0.24"
                  />
                  <circle cx={markerX} cy="40" r="14" fill={marker.color} opacity="0.14" />
                  <circle cx={markerX} cy="40" r="9" fill={marker.color} opacity="0.28" />
                </>
              ) : null}
              <line
                x1={markerX}
                x2={markerX}
                y1="33"
                y2="47"
                stroke={marker.color}
                strokeWidth="4"
                opacity={selectedId && !active ? 0.5 : 1}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
