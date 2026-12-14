/** Renderer-neutral retained scene input for Slug-backed vector marks. */
export type Vector2 = readonly [number, number];
export type VectorRgba = readonly [number, number, number, number];
/** SVG-compatible 2D affine matrix: [a, b, c, d, tx, ty]. */
export type VectorTransform = readonly [number, number, number, number, number, number];

export type VectorSolidPaint = Readonly<{ kind: "solid"; color: VectorRgba }>;
export type VectorLinearGradientPaint = Readonly<{
  kind: "linear-gradient";
  start: Vector2;
  end: Vector2;
  stops: readonly Readonly<{ offset: number; color: VectorRgba }>[];
}>;
export type VectorRadialGradientPaint = Readonly<{
  kind: "radial-gradient";
  center: Vector2;
  radius: number;
  stops: readonly Readonly<{ offset: number; color: VectorRgba }>[];
}>;
export type VectorPaint = VectorSolidPaint | VectorLinearGradientPaint | VectorRadialGradientPaint;

/**
 * References Slug resources supplied by a future SVG lowering step. Curve data
 * may change without rebuilding bands; any deformation that changes band
 * membership, crossings, or references must change `bandRevision`.
 */
export type SlugGeometryBinding = Readonly<{
  resourceId: string;
  curveRevision: number;
  bandRevision: number;
}>;

export type VectorScenePath = Readonly<{
  /** Stable through paint, transform, and geometry updates. Never use an array index. */
  id: string;
  geometry: SlugGeometryBinding;
  paint: VectorPaint;
  transform: VectorTransform;
}>;

export type VectorSceneDirty = Readonly<{
  geometryIds: readonly string[];
  /** Rebuild Slug band/reference resources before the next draw for these paths. */
  bandRebuildIds: readonly string[];
  paintIds: readonly string[];
  transformIds: readonly string[];
  removedIds: readonly string[];
  orderChanged: boolean;
}>;

export type VectorSceneSnapshot = Readonly<{
  revision: number;
  paths: readonly VectorScenePath[];
  dirty: VectorSceneDirty;
}>;

/** Minimal Koota trait payload; this package intentionally does not own a World. */
export type VectorScenePresentation = Readonly<{
  revision: number;
  dirty: VectorSceneDirty;
}>;

export type VectorScene = Readonly<{
  getSnapshot(): VectorSceneSnapshot;
  replace(paths: readonly VectorScenePath[]): VectorSceneSnapshot;
}>;

const cleanDirty: VectorSceneDirty = Object.freeze({
  geometryIds: Object.freeze([]),
  bandRebuildIds: Object.freeze([]),
  paintIds: Object.freeze([]),
  transformIds: Object.freeze([]),
  removedIds: Object.freeze([]),
  orderChanged: false,
});

function finite(value: number, label: string) {
  if (!Number.isFinite(value)) throw new TypeError(`${label} must be finite.`);
}

function tuple(values: readonly number[], length: number, label: string) {
  if (values.length !== length) throw new TypeError(`${label} must have ${length} values.`);
  for (const value of values) finite(value, label);
}

function copyColor(color: VectorRgba): VectorRgba {
  tuple(color, 4, "Color");
  for (const channel of color) {
    if (channel < 0 || channel > 1) throw new RangeError("Color channels must be in the 0..1 range.");
  }
  return Object.freeze([...color]) as VectorRgba;
}

function copyStops(stops: readonly Readonly<{ offset: number; color: VectorRgba }>[]) {
  if (stops.length < 2) throw new TypeError("Gradients need at least two stops.");
  let previous = -1;
  return Object.freeze(stops.map((stop) => {
    finite(stop.offset, "Gradient stop offset");
    if (stop.offset < 0 || stop.offset > 1 || stop.offset < previous) {
      throw new RangeError("Gradient stops must be ordered in the 0..1 range.");
    }
    previous = stop.offset;
    return Object.freeze({ offset: stop.offset, color: copyColor(stop.color) });
  }));
}

function copyPoint(point: Vector2, label: string): Vector2 {
  tuple(point, 2, label);
  return Object.freeze([...point]) as Vector2;
}

function copyPaint(paint: VectorPaint): VectorPaint {
  if (paint.kind === "solid") return Object.freeze({ kind: paint.kind, color: copyColor(paint.color) });
  if (paint.kind === "linear-gradient") {
    return Object.freeze({
      kind: paint.kind,
      start: copyPoint(paint.start, "Gradient start"),
      end: copyPoint(paint.end, "Gradient end"),
      stops: copyStops(paint.stops),
    });
  }
  finite(paint.radius, "Gradient radius");
  if (paint.radius <= 0) throw new RangeError("Gradient radius must be positive.");
  return Object.freeze({
    kind: paint.kind,
    center: copyPoint(paint.center, "Gradient center"),
    radius: paint.radius,
    stops: copyStops(paint.stops),
  });
}

function copyPath(path: VectorScenePath): VectorScenePath {
  if (!path.id.trim()) throw new TypeError("Vector paths need a stable id.");
  if (!path.geometry.resourceId.trim()) throw new TypeError("Vector paths need a Slug resource id.");
  for (const [label, value] of [["curveRevision", path.geometry.curveRevision], ["bandRevision", path.geometry.bandRevision]] as const) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`Geometry ${label} must be a non-negative safe integer.`);
    }
  }
  tuple(path.transform, 6, "Vector transform");
  return Object.freeze({
    id: path.id,
    geometry: Object.freeze({ ...path.geometry }),
    paint: copyPaint(path.paint),
    transform: Object.freeze([...path.transform]) as VectorTransform,
  });
}

function sameValues(left: readonly number[], right: readonly number[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function samePaint(left: VectorPaint, right: VectorPaint): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "solid" && right.kind === "solid") return sameValues(left.color, right.color);
  if (left.kind === "linear-gradient" && right.kind === "linear-gradient") {
    return sameValues(left.start, right.start) && sameValues(left.end, right.end) && sameStops(left.stops, right.stops);
  }
  if (left.kind === "radial-gradient" && right.kind === "radial-gradient") {
    return sameValues(left.center, right.center) && left.radius === right.radius && sameStops(left.stops, right.stops);
  }
  return false;
}

function sameStops(left: readonly Readonly<{ offset: number; color: VectorRgba }>[], right: readonly Readonly<{ offset: number; color: VectorRgba }>[]) {
  return left.length === right.length && left.every((stop, index) => stop.offset === right[index]?.offset && sameValues(stop.color, right[index]!.color));
}

function freezeDirty(dirty: VectorSceneDirty): VectorSceneDirty {
  return Object.freeze({
    geometryIds: Object.freeze([...dirty.geometryIds]),
    bandRebuildIds: Object.freeze([...dirty.bandRebuildIds]),
    paintIds: Object.freeze([...dirty.paintIds]),
    transformIds: Object.freeze([...dirty.transformIds]),
    removedIds: Object.freeze([...dirty.removedIds]),
    orderChanged: dirty.orderChanged,
  });
}

/** Creates retained, ordered vector input; TypeGPU submission stays with the chart renderer. */
export function createVectorScene(initialPaths: readonly VectorScenePath[] = []): VectorScene {
  let snapshot = makeInitialSnapshot(initialPaths);
  return Object.freeze({
    getSnapshot: () => snapshot,
    replace(input) {
      const paths = normalizePaths(input);
      const currentById = new Map(snapshot.paths.map((path) => [path.id, path]));
      const nextById = new Map(paths.map((path) => [path.id, path]));
      const geometryIds: string[] = [];
      const bandRebuildIds: string[] = [];
      const paintIds: string[] = [];
      const transformIds: string[] = [];
      for (const path of paths) {
        const previous = currentById.get(path.id);
        if (!previous) {
          geometryIds.push(path.id);
          bandRebuildIds.push(path.id);
          paintIds.push(path.id);
          transformIds.push(path.id);
          continue;
        }
        if (
          previous.geometry.resourceId !== path.geometry.resourceId ||
          previous.geometry.curveRevision !== path.geometry.curveRevision ||
          previous.geometry.bandRevision !== path.geometry.bandRevision
        ) geometryIds.push(path.id);
        if (previous.geometry.resourceId !== path.geometry.resourceId || previous.geometry.bandRevision !== path.geometry.bandRevision) {
          bandRebuildIds.push(path.id);
        }
        if (!samePaint(previous.paint, path.paint)) paintIds.push(path.id);
        if (!sameValues(previous.transform, path.transform)) transformIds.push(path.id);
      }
      const removedIds = snapshot.paths.filter((path) => !nextById.has(path.id)).map((path) => path.id);
      const orderChanged = snapshot.paths.length !== paths.length || snapshot.paths.some((path, index) => path.id !== paths[index]?.id);
      if (!orderChanged && geometryIds.length === 0 && bandRebuildIds.length === 0 && paintIds.length === 0 && transformIds.length === 0) {
        return snapshot;
      }
      snapshot = Object.freeze({
        revision: snapshot.revision + 1,
        paths,
        dirty: freezeDirty({ geometryIds, bandRebuildIds, paintIds, transformIds, removedIds, orderChanged }),
      });
      return snapshot;
    },
  });
}

/** Put this value in a Koota presentation trait; a system owns the actual TypeGPU upload/draw. */
export function vectorScenePresentation(snapshot: VectorSceneSnapshot): VectorScenePresentation {
  return Object.freeze({ revision: snapshot.revision, dirty: snapshot.dirty });
}

function normalizePaths(paths: readonly VectorScenePath[]) {
  const ids = new Set<string>();
  const copied = paths.map((path) => {
    if (ids.has(path.id)) throw new TypeError(`Duplicate vector path id: ${path.id}`);
    ids.add(path.id);
    return copyPath(path);
  });
  return Object.freeze(copied);
}

function makeInitialSnapshot(paths: readonly VectorScenePath[]): VectorSceneSnapshot {
  const normalized = normalizePaths(paths);
  const ids = normalized.map((path) => path.id);
  return Object.freeze({
    revision: 0,
    paths: normalized,
    dirty: ids.length === 0
      ? cleanDirty
      : freezeDirty({ geometryIds: ids, bandRebuildIds: ids, paintIds: ids, transformIds: ids, removedIds: [], orderChanged: true }),
  });
}
