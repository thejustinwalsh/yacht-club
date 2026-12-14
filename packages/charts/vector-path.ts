/**
 * Renderer-neutral path lowering for analytic quadratic coverage.
 *
 * The quadratic control-point form matches the input consumed by Glyph Slug's
 * curve evaluator: p0, p1, p2. This module deliberately does not encode Slug
 * bands, references, or texture records; those remain renderer resources.
 */

export type PathPoint = readonly [number, number];

export type MoveTo = Readonly<{ type: "M"; to: PathPoint }>;
export type LineTo = Readonly<{ type: "L"; to: PathPoint }>;
export type QuadraticTo = Readonly<{ type: "Q"; control: PathPoint; to: PathPoint }>;
export type CubicTo = Readonly<{
  type: "C";
  control1: PathPoint;
  control2: PathPoint;
  to: PathPoint;
}>;
export type ClosePath = Readonly<{ type: "Z" }>;

/** SVG-like path commands; parsing SVG `d` strings belongs to a separate adapter. */
export type PathCommand = MoveTo | LineTo | QuadraticTo | CubicTo | ClosePath;

/** A constant-width CSS-pixel stroke in a normalized -1..1 plot. */
export function screenSpaceLine(
  from: PathPoint,
  to: PathPoint,
  halfWidth: number,
  viewport: Readonly<{ width: number; height: number }>,
): readonly PathCommand[] {
  const width = Math.max(1, viewport.width);
  const height = Math.max(1, viewport.height);
  const dx = ((to[0] - from[0]) * width) / 2;
  const dy = ((to[1] - from[1]) * height) / 2;
  const length = Math.hypot(dx, dy);
  if (length === 0 || halfWidth <= 0) return [];
  const nx = ((-dy / length) * halfWidth * 2) / width;
  const ny = ((dx / length) * halfWidth * 2) / height;
  return [
    { type: "M", to: [from[0] - nx, from[1] - ny] },
    { type: "L", to: [to[0] - nx, to[1] - ny] },
    { type: "L", to: [to[0] + nx, to[1] + ny] },
    { type: "L", to: [from[0] + nx, from[1] + ny] },
    { type: "Z" },
  ];
}

/** One Slug-compatible analytic quadratic curve. */
export type QuadraticCurve = Readonly<{
  p0: PathPoint;
  p1: PathPoint;
  p2: PathPoint;
}>;

/** A contiguous curve range from one path contour. */
export type PathContour = Readonly<{
  curveStart: number;
  curveCount: number;
  closed: boolean;
}>;

export type CurveBounds = Readonly<{
  min: PathPoint;
  max: PathPoint;
}>;

export type LoweredPath = Readonly<{
  curves: readonly QuadraticCurve[];
  contours: readonly PathContour[];
  /** Exact extrema bounds over the emitted quadratic curves, or null when empty. */
  bounds: CurveBounds | null;
  /** Largest conservative cubic-to-quadratic error bound among emitted cubic pieces. */
  maxCubicErrorBound: number;
}>;

export type LowerPathOptions = Readonly<{
  /** Maximum allowed cubic-to-quadratic deviation in the input coordinate system. */
  cubicTolerance?: number;
  /** Hard cap on recursive De Casteljau subdivision for one cubic segment. */
  maxCubicDepth?: number;
}>;

const defaultCubicTolerance = 0.01;
const defaultMaxCubicDepth = 12;

/**
 * Lowers SVG-like path commands into analytic quadratics without choosing a GPU
 * resource layout. A cubic is split until its degree-reduction control-polygon
 * bound is within `cubicTolerance`, so every emitted piece meets that bound.
 */
export function lowerPath(
  commands: readonly PathCommand[],
  options: LowerPathOptions = {},
): LoweredPath {
  const cubicTolerance = options.cubicTolerance ?? defaultCubicTolerance;
  const maxCubicDepth = options.maxCubicDepth ?? defaultMaxCubicDepth;
  assertPositiveFinite(cubicTolerance, "cubicTolerance");
  if (!Number.isSafeInteger(maxCubicDepth) || maxCubicDepth < 0 || maxCubicDepth > 32) {
    throw new RangeError("maxCubicDepth must be a safe integer from 0 through 32.");
  }

  const curves: QuadraticCurve[] = [];
  const contours: PathContour[] = [];
  let current: PathPoint | undefined;
  let contourStart: PathPoint | undefined;
  let contourCurveStart = 0;
  let contourClosed = false;
  let maxCubicErrorBound = 0;

  const finishContour = () => {
    if (contourStart === undefined) return;
    const curveCount = curves.length - contourCurveStart;
    if (curveCount > 0) {
      contours.push(
        Object.freeze({ curveStart: contourCurveStart, curveCount, closed: contourClosed }),
      );
    }
    contourStart = undefined;
    current = undefined;
    contourClosed = false;
  };

  const requireCurrent = (command: PathCommand): PathPoint => {
    if (current === undefined)
      throw new TypeError(`${command.type} requires an active contour started by M.`);
    return current;
  };

  for (const command of commands) {
    switch (command.type) {
      case "M": {
        finishContour();
        current = copyPoint(command.to, "M.to");
        contourStart = current;
        contourCurveStart = curves.length;
        break;
      }
      case "L": {
        const from = requireCurrent(command);
        const to = copyPoint(command.to, "L.to");
        curves.push(makeLineQuadratic(from, to));
        current = to;
        break;
      }
      case "Q": {
        const from = requireCurrent(command);
        const control = copyPoint(command.control, "Q.control");
        const to = copyPoint(command.to, "Q.to");
        curves.push(makeQuadratic(from, control, to));
        current = to;
        break;
      }
      case "C": {
        const from = requireCurrent(command);
        const control1 = copyPoint(command.control1, "C.control1");
        const control2 = copyPoint(command.control2, "C.control2");
        const to = copyPoint(command.to, "C.to");
        const lowered = lowerCubic(from, control1, control2, to, cubicTolerance, maxCubicDepth);
        curves.push(...lowered.curves);
        maxCubicErrorBound = Math.max(maxCubicErrorBound, lowered.maxErrorBound);
        current = to;
        break;
      }
      case "Z": {
        const from = requireCurrent(command);
        if (contourStart === undefined)
          throw new TypeError("Z requires an active contour started by M.");
        if (!samePoint(from, contourStart)) curves.push(makeLineQuadratic(from, contourStart));
        contourClosed = true;
        finishContour();
        break;
      }
      default: {
        const exhaustive: never = command;
        throw new TypeError(`Unsupported path command: ${String(exhaustive)}`);
      }
    }
  }
  finishContour();

  const immutableCurves = Object.freeze([...curves]);
  return Object.freeze({
    curves: immutableCurves,
    contours: Object.freeze([...contours]),
    bounds: curveBounds(immutableCurves),
    maxCubicErrorBound,
  });
}

function lowerCubic(
  p0: PathPoint,
  p1: PathPoint,
  p2: PathPoint,
  p3: PathPoint,
  tolerance: number,
  maxDepth: number,
): Readonly<{ curves: readonly QuadraticCurve[]; maxErrorBound: number }> {
  const curves: QuadraticCurve[] = [];
  let maxErrorBound = 0;

  const visit = (
    start: PathPoint,
    control1: PathPoint,
    control2: PathPoint,
    end: PathPoint,
    depth: number,
  ) => {
    const quadraticControl = quadraticControlForCubic(start, control1, control2, end);
    const errorBound = cubicReductionErrorBound(start, control1, control2, end, quadraticControl);
    if (errorBound <= tolerance) {
      curves.push(makeQuadratic(start, quadraticControl, end));
      maxErrorBound = Math.max(maxErrorBound, errorBound);
      return;
    }
    if (depth >= maxDepth) {
      throw new RangeError(
        `Cubic cannot meet cubicTolerance ${tolerance} within maxCubicDepth ${maxDepth}.`,
      );
    }
    const split = splitCubic(start, control1, control2, end);
    visit(split.left.p0, split.left.p1, split.left.p2, split.left.p3, depth + 1);
    visit(split.right.p0, split.right.p1, split.right.p2, split.right.p3, depth + 1);
  };

  visit(p0, p1, p2, p3, 0);
  return Object.freeze({ curves: Object.freeze(curves), maxErrorBound });
}

/** Degree reduction matching endpoints and the cubic midpoint. */
function quadraticControlForCubic(
  p0: PathPoint,
  p1: PathPoint,
  p2: PathPoint,
  p3: PathPoint,
): PathPoint {
  return point(
    (-p0[0] + 3 * p1[0] + 3 * p2[0] - p3[0]) / 4,
    (-p0[1] + 3 * p1[1] + 3 * p2[1] - p3[1]) / 4,
  );
}

/**
 * The difference between the source cubic and the degree-elevated quadratic is
 * a cubic whose endpoint controls are zero. Its convex hull bounds its distance
 * from zero, giving a conservative geometric error bound.
 */
function cubicReductionErrorBound(
  p0: PathPoint,
  p1: PathPoint,
  p2: PathPoint,
  p3: PathPoint,
  quadraticControl: PathPoint,
): number {
  const elevatedControl1 = point(
    (p0[0] + 2 * quadraticControl[0]) / 3,
    (p0[1] + 2 * quadraticControl[1]) / 3,
  );
  const elevatedControl2 = point(
    (2 * quadraticControl[0] + p3[0]) / 3,
    (2 * quadraticControl[1] + p3[1]) / 3,
  );
  return Math.max(distance(p1, elevatedControl1), distance(p2, elevatedControl2));
}

function splitCubic(p0: PathPoint, p1: PathPoint, p2: PathPoint, p3: PathPoint) {
  const p01 = midpoint(p0, p1);
  const p12 = midpoint(p1, p2);
  const p23 = midpoint(p2, p3);
  const p012 = midpoint(p01, p12);
  const p123 = midpoint(p12, p23);
  const middle = midpoint(p012, p123);
  return Object.freeze({
    left: Object.freeze({ p0, p1: p01, p2: p012, p3: middle }),
    right: Object.freeze({ p0: middle, p1: p123, p2: p23, p3 }),
  });
}

function makeLineQuadratic(p0: PathPoint, p2: PathPoint): QuadraticCurve {
  return makeQuadratic(p0, midpoint(p0, p2), p2);
}

function makeQuadratic(p0: PathPoint, p1: PathPoint, p2: PathPoint): QuadraticCurve {
  return Object.freeze({ p0, p1, p2 });
}

function curveBounds(curves: readonly QuadraticCurve[]): CurveBounds | null {
  if (curves.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const include = (value: PathPoint) => {
    minX = Math.min(minX, value[0]);
    minY = Math.min(minY, value[1]);
    maxX = Math.max(maxX, value[0]);
    maxY = Math.max(maxY, value[1]);
  };

  for (const curve of curves) {
    include(curve.p0);
    include(curve.p2);
    const xExtremum = quadraticExtremum(curve.p0[0], curve.p1[0], curve.p2[0]);
    const yExtremum = quadraticExtremum(curve.p0[1], curve.p1[1], curve.p2[1]);
    if (xExtremum !== undefined) include(evaluateQuadratic(curve, xExtremum));
    if (yExtremum !== undefined) include(evaluateQuadratic(curve, yExtremum));
  }
  return Object.freeze({ min: point(minX, minY), max: point(maxX, maxY) });
}

function quadraticExtremum(p0: number, p1: number, p2: number): number | undefined {
  const denominator = p0 - 2 * p1 + p2;
  if (denominator === 0) return undefined;
  const t = (p0 - p1) / denominator;
  return t > 0 && t < 1 ? t : undefined;
}

function evaluateQuadratic(curve: QuadraticCurve, t: number): PathPoint {
  const inverse = 1 - t;
  return point(
    inverse * inverse * curve.p0[0] + 2 * inverse * t * curve.p1[0] + t * t * curve.p2[0],
    inverse * inverse * curve.p0[1] + 2 * inverse * t * curve.p1[1] + t * t * curve.p2[1],
  );
}

function copyPoint(value: PathPoint, label: string): PathPoint {
  if (value.length !== 2 || !Number.isFinite(value[0]) || !Number.isFinite(value[1])) {
    throw new TypeError(`${label} must contain two finite coordinates.`);
  }
  return point(value[0], value[1]);
}

function assertPositiveFinite(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0)
    throw new RangeError(`${label} must be a positive finite number.`);
}

function point(x: number, y: number): PathPoint {
  return Object.freeze([x, y]) as PathPoint;
}

function midpoint(left: PathPoint, right: PathPoint): PathPoint {
  return point((left[0] + right[0]) / 2, (left[1] + right[1]) / 2);
}

function distance(left: PathPoint, right: PathPoint): number {
  return Math.hypot(left[0] - right[0], left[1] - right[1]);
}

function samePoint(left: PathPoint, right: PathPoint): boolean {
  return left[0] === right[0] && left[1] === right[1];
}
