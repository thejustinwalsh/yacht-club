import type { FixedRateMortgageProjection } from "../domain/src/mortgage-projection";

export type MortgagePayoffSeriesId = "baseline" | "accelerated";
export type MortgagePayoffPoint = Readonly<{ x: number; y: number }>;
export type MortgagePayoffSegment = Readonly<{
  from: MortgagePayoffPoint;
  to: MortgagePayoffPoint;
  /** False segments are the deliberate gaps in the projected dashed line. */
  drawn: boolean;
}>;

export type MortgagePayoffSeries = Readonly<{
  id: MortgagePayoffSeriesId;
  points: readonly MortgagePayoffPoint[];
  segments: readonly MortgagePayoffSegment[];
  months: number;
}>;

export type MortgagePayoffGeometry = Readonly<{
  maxMonths: number;
  openingPrincipalMinor: string;
  series: Readonly<Record<MortgagePayoffSeriesId, MortgagePayoffSeries>>;
}>;

export type MortgagePayoffViewport = Readonly<{
  width: number;
  height: number;
}>;

const LEFT = -0.9;
const RIGHT = 0.9;
const BOTTOM = -0.86;
const TOP = 0.86;
const RATIO_SCALE = 1_000_000n;
const DASH_LENGTH_PX = 14;
const GAP_LENGTH_PX = 10;

function ratio(minor: string, denominator: bigint): number {
  try {
    const value = BigInt(minor);
    if (denominator <= 0n || value < 0n) return 0;
    // Only this bounded ratio is converted to Number. Financial amounts remain
    // exact strings/bigints in the domain and never pass through a float.
    return Number((value * RATIO_SCALE) / denominator) / Number(RATIO_SCALE);
  } catch {
    return 0;
  }
}

function openingPrincipal(projection: FixedRateMortgageProjection): bigint {
  const value = projection.rows[0]?.openingPrincipal.minor;
  if (value === undefined) return 0n;
  try {
    const parsed = BigInt(value);
    return parsed > 0n ? parsed : 0n;
  } catch {
    return 0n;
  }
}

function point(
  index: number,
  months: number,
  closingPrincipal: string,
  denominator: bigint,
): MortgagePayoffPoint {
  const progress = months === 0 ? 0 : index / months;
  const x = LEFT + (RIGHT - LEFT) * Math.min(1, Math.max(0, progress));
  const y =
    BOTTOM +
    (TOP - BOTTOM) *
      Math.min(1, Math.max(0, ratio(closingPrincipal, denominator)));
  return {
    x: Number.isFinite(x) ? x : LEFT,
    y: Number.isFinite(y) ? y : BOTTOM,
  };
}

function makeSeries(
  id: MortgagePayoffSeriesId,
  projection: FixedRateMortgageProjection,
  denominator: bigint,
  maxMonths: number,
  viewport: MortgagePayoffViewport,
): MortgagePayoffSeries {
  const rows = projection.rows;
  const points = [
    point(0, maxMonths, rows[0]?.openingPrincipal.minor ?? "0", denominator),
    ...rows.map((row, index) =>
      point(index + 1, maxMonths, row.closingPrincipal.minor, denominator),
    ),
  ];
  const segments: MortgagePayoffSegment[] = [];
  let drawn = true;
  let remaining = DASH_LENGTH_PX;
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index]!;
    const to = points[index + 1]!;
    // The SVG/WebGPU viewBox spans -1..1, so one normalized unit occupies
    // half the viewport in either axis. Keep dash lengths in screen pixels.
    const dx = (to.x - from.x) * (viewport.width / 2);
    const dy = (to.y - from.y) * (viewport.height / 2);
    const length = Math.hypot(dx, dy);
    if (length <= 0) continue;
    let consumed = 0;
    while (consumed < length) {
      const step = Math.min(remaining, length - consumed);
      const start = consumed / length;
      const end = (consumed + step) / length;
      const pieceFrom = {
        x: from.x + (to.x - from.x) * start,
        y: from.y + (to.y - from.y) * start,
      };
      const pieceTo = {
        x: from.x + (to.x - from.x) * end,
        y: from.y + (to.y - from.y) * end,
      };
      segments.push({
        from: pieceFrom,
        to: pieceTo,
        drawn,
      });
      consumed += step;
      remaining -= step;
      if (remaining <= 0.0001) {
        drawn = !drawn;
        remaining = drawn ? DASH_LENGTH_PX : GAP_LENGTH_PX;
      }
    }
  }
  return Object.freeze({
    id,
    points: Object.freeze(points),
    segments: Object.freeze(segments),
    months: rows.length,
  });
}

/**
 * Creates common-index, normalized payoff geometry for two fixed-rate schedules.
 * The schedules may finish at different months; their x coordinates still use
 * the shared maximum horizon so the comparison is truthful.
 */
export function createMortgagePayoffGeometry(
  baseline: FixedRateMortgageProjection,
  accelerated: FixedRateMortgageProjection,
  viewport: MortgagePayoffViewport = { width: 1000, height: 1000 },
): MortgagePayoffGeometry {
  if (baseline.rows.length > 1200 || accelerated.rows.length > 1200)
    throw new RangeError("Mortgage chart supports at most 1200 payments.");
  const baselineOpening = openingPrincipal(baseline);
  const acceleratedOpening = openingPrincipal(accelerated);
  if (baselineOpening !== acceleratedOpening)
    throw new RangeError(
      "Both mortgage paths must start from the same principal.",
    );
  const denominator =
    baselineOpening > acceleratedOpening ? baselineOpening : acceleratedOpening;
  const maxMonths = Math.max(baseline.rows.length, accelerated.rows.length);
  return Object.freeze({
    maxMonths,
    openingPrincipalMinor: denominator.toString(),
    series: Object.freeze({
      baseline: makeSeries(
        "baseline",
        baseline,
        denominator,
        maxMonths,
        viewport,
      ),
      accelerated: makeSeries(
        "accelerated",
        accelerated,
        denominator,
        maxMonths,
        viewport,
      ),
    }),
  });
}

export const buildMortgagePayoffGeometry = createMortgagePayoffGeometry;
