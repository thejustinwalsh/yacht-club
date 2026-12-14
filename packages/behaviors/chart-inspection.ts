import { trait, type World } from "koota";

export type ChartInspectionSource = "pointer" | "touch" | "keyboard" | "none";
export type InspectionLine = Readonly<{
  id: string;
  points: readonly Readonly<{ x: number; y: number }>[];
}>;
export type InspectionHit = Readonly<{
  seriesId: string;
  index: number;
  x: number;
  y: number;
}>;
export const ChartInspectionScope = trait({ id: "" });
export const ChartInspectionGeometry = trait({
  lines: (): readonly InspectionLine[] => [],
});
export const ChartInspectionViewport = trait({ width: 0, height: 0, maxDistance: 32 });

/** Project in screen pixels so steep and shallow segments have the same hit radius.
 * Snap to an exact recorded sample, keeping the marker, date and money consistent. */
export function projectChartLines(
  lines: readonly InspectionLine[],
  x: number,
  y: number,
  viewport: { width: number; height: number; maxDistance: number },
) {
  let best: { distance: number; hit: InspectionHit; tangent: { x: number; y: number } } | undefined;
  for (const line of lines) {
    for (let i = line.points.length > 1 ? 1 : 0; i < line.points.length; i++) {
      const a = line.points[Math.max(0, i - 1)]!;
      const b = line.points[i]!;
      const dx = (b.x - a.x) * viewport.width;
      const dy = (b.y - a.y) * viewport.height;
      const px = (x - a.x) * viewport.width;
      const py = (y - a.y) * viewport.height;
      const length = dx * dx + dy * dy;
      const t = length ? clamp((px * dx + py * dy) / length) : 0;
      const distance = Math.hypot(px - t * dx, py - t * dy);
      const index = t < 0.5 ? Math.max(0, i - 1) : i;
      const point = line.points[index]!;
      // The displayed date and amount belong to this recorded sample. Do not
      // show a remote sample merely because its connecting segment is nearby.
      const sampleDistance = Math.hypot(
        (x - point.x) * viewport.width,
        (y - point.y) * viewport.height,
      );
      if (sampleDistance > viewport.maxDistance) continue;
      if (!best || distance < best.distance)
        best = {
          distance,
          hit: { seriesId: line.id, index, ...point },
          tangent: length
            ? { x: dx / Math.sqrt(length), y: dy / Math.sqrt(length) }
            : { x: 1, y: 0 },
        };
    }
  }
  if (!best || best.distance > viewport.maxDistance) return { hits: [], nearest: undefined };
  return {
    hits: intersectChartLines(lines, best.hit.x, best.hit.y).hits,
    nearest: best.hit,
    tangent: best.tangent,
  };
}

export const ChartInspectionPointer = trait({
  x: 0,
  y: 0,
  source: (): ChartInspectionSource => "none",
});
export const ChartInspection = trait({
  active: false,
  index: 0,
  normalizedX: 0,
  normalizedY: 0,
  tangentX: 1,
  tangentY: 0,
  seriesId: "",
  hits: (): readonly InspectionHit[] => [],
  source: (): ChartInspectionSource => "none",
  revision: 0,
});

const clamp = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
/** Intersect a vertical pointer ray with each ordered polyline. Geometry is normalized
 * plot space, including chart insets. Indices refer to exact domain samples. */
export function intersectChartLines(
  lines: readonly InspectionLine[],
  x: number,
  y: number,
): { hits: readonly InspectionHit[]; nearest: InspectionHit | undefined } {
  const hits: InspectionHit[] = [];
  for (const line of lines) {
    if (!line.points.length) continue;
    const first = line.points[0]!;
    const last = line.points[line.points.length - 1]!;
    // A finished series does not reappear at its opening value beyond its endpoint.
    if (x > last.x + 0.000001 || x < first.x - 0.000001) continue;
    let right = line.points.findIndex((point) => point.x >= x);
    if (right < 0) right = line.points.length - 1;
    const left = Math.max(0, right - 1);
    const a = line.points[left]!;
    const b = line.points[right]!;
    const t = b.x === a.x ? 0 : clamp((x - a.x) / (b.x - a.x));
    hits.push({
      seriesId: line.id,
      index: t < 0.5 ? left : right,
      x,
      y: a.y + (b.y - a.y) * t,
    });
  }
  return {
    hits,
    nearest: hits.reduce<InspectionHit | undefined>(
      (best, hit) => (!best || Math.abs(hit.y - y) < Math.abs(best.y - y) ? hit : best),
      undefined,
    ),
  };
}

export function createChartInspectionScope(scopeId: string, world: World) {
  if (!scopeId) throw new Error("A chart inspection scope needs a stable non-empty ID.");
  const entity = world.spawn(
    ChartInspectionScope({ id: scopeId }),
    ChartInspectionGeometry,
    ChartInspectionViewport,
    ChartInspectionPointer,
    ChartInspection,
  );
  const listeners = new Set<() => void>();
  const positions = new Set<() => void>();
  let disposed = false;
  // The provider can destroy its world before React cleans up child effects.
  // Never dereference an entity after that shared world has been released.
  const isLive = () => !disposed && world.isInitialized && entity.isAlive();
  let snapshot = { ...entity.get(ChartInspection)!, scopeId };
  const project = (active: boolean) => {
    if (!isLive()) return;
    const pointer = entity.get(ChartInspectionPointer)!;
    const lines = entity.get(ChartInspectionGeometry)!.lines;
    const viewport = entity.get(ChartInspectionViewport)!;
    const projected: {
      hits: readonly InspectionHit[];
      nearest: InspectionHit | undefined;
      tangent?: { x: number; y: number };
    } =
      viewport.width > 0
        ? projectChartLines(lines, pointer.x, pointer.y, {
            ...viewport,
            maxDistance: pointer.source === "keyboard" ? Infinity : viewport.maxDistance,
          })
        : intersectChartLines(lines, pointer.x, pointer.y);
    const { hits, nearest } = projected;
    const tangent = projected.tangent;
    const next = {
      active: active && !!nearest,
      index: nearest?.index ?? 0,
      normalizedX: viewport.width > 0 ? (nearest?.x ?? pointer.x) : pointer.x,
      normalizedY: viewport.width > 0 ? (nearest?.y ?? pointer.y) : pointer.y,
      tangentX: tangent?.x ?? 1,
      tangentY: tangent?.y ?? 0,
      seriesId: nearest?.seriesId ?? "",
      hits,
      source: pointer.source,
      revision: snapshot.revision + 1,
    };
    entity.set(ChartInspection, next);
    // Pointer motion updates the presentation subscriber without a React render.
    const changed =
      snapshot.active !== next.active ||
      snapshot.source !== next.source ||
      snapshot.seriesId !== next.seriesId ||
      snapshot.hits.map((h) => `${h.seriesId}:${h.index}`).join() !==
        hits.map((h) => `${h.seriesId}:${h.index}`).join();
    if (changed) {
      snapshot = { ...next, scopeId };
      for (const fn of listeners) fn();
    }
    for (const fn of positions) fn();
  };
  return {
    world,
    getSnapshot: () => snapshot,
    getPosition: () => (isLive() ? entity.get(ChartInspection) : null),
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    subscribePosition(fn: () => void) {
      positions.add(fn);
      return () => {
        positions.delete(fn);
      };
    },
    setViewport(width: number, height: number, maxDistance = 32) {
      if (!isLive()) return;
      entity.set(ChartInspectionViewport, { width, height, maxDistance });
      project(snapshot.active);
    },
    setGeometry(lines: readonly InspectionLine[]) {
      if (!isLive()) return;
      entity.set(ChartInspectionGeometry, { lines });
      project(snapshot.active);
    },
    inspect(x: number, y: number, source: Exclude<ChartInspectionSource, "none">) {
      if (!isLive()) return;
      entity.set(ChartInspectionPointer, { x: clamp(x), y: clamp(y), source });
      project(true);
    },
    clear() {
      if (!disposed) project(false);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      positions.clear();
      if (world.isInitialized && entity.isAlive()) entity.destroy();
    },
  };
}
export type ChartInspectionScopeHandle = ReturnType<typeof createChartInspectionScope>;
/** Place a measured popover along the line normal; flip at edges and connect
 * the nearest box boundary to the exact domain sample. All dimensions are CSS pixels. */
export function placeLinePopover(
  anchor: { x: number; y: number; tangentX: number; tangentY: number },
  plot: { width: number; height: number },
  box: { width: number; height: number },
  gap = 14,
) {
  const nx = anchor.tangentY;
  const ny = -anchor.tangentX;
  const halfW = box.width / 2,
    halfH = box.height / 2;
  // Rectangle support along the normal, not ray/box intersection distance:
  // the whole box must clear the tangent, including its downhill corner.
  const radius = Math.abs(nx) * halfW + Math.abs(ny) * halfH;
  const candidates = [1, -1].map((side) => {
    const desiredX = anchor.x + nx * side * (radius + gap) - halfW;
    const desiredY = anchor.y + ny * side * (radius + gap) - halfH;
    const left = Math.max(4, Math.min(plot.width - box.width - 4, desiredX));
    const top = Math.max(4, Math.min(plot.height - box.height - 4, desiredY));
    // Aim toward the box center so the leader follows the normal until an
    // edge forces a shift. Intersect that ray with the box boundary.
    const cx = left + halfW;
    const cy = top + halfH;
    const dx = anchor.x - cx;
    const dy = anchor.y - cy;
    const scale = Math.min(
      Math.abs(dx) > 0.000001 ? halfW / Math.abs(dx) : Infinity,
      Math.abs(dy) > 0.000001 ? halfH / Math.abs(dy) : Infinity,
      1,
    );
    const endX = cx + dx * scale;
    const endY = cy + dy * scale;
    const distance = Math.hypot(endX - anchor.x, endY - anchor.y);
    return {
      left,
      top,
      endX,
      endY,
      penalty: Math.hypot(left - desiredX, top - desiredY) + (distance < gap / 2 ? 10000 : 0),
    };
  });
  return candidates[0]!.penalty <= candidates[1]!.penalty ? candidates[0]! : candidates[1]!;
}
