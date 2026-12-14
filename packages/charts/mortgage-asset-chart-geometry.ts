import type { MortgageAssetConvergenceSnapshot } from "../domain/src/mortgage-asset-convergence";

export type MortgageAssetChartPoint = Readonly<{
  date: string;
  x: number;
  mortgageY: number;
  assetsY: number | null;
}>;
export type MortgageAssetChartSegment = Readonly<{
  from: Readonly<{ x: number; y: number }>;
  to: Readonly<{ x: number; y: number }>;
  dateFrom: string;
  dateTo: string;
}>;
export type MortgageAssetChartGeometry = Readonly<{
  points: readonly MortgageAssetChartPoint[];
  mortgage: readonly MortgageAssetChartSegment[];
  assets: readonly MortgageAssetChartSegment[];
  maximumMinor: string;
  strokeWidth: number;
  strokePixels: number;
}>;

const LEFT = -0.9;
const RIGHT = 0.9;
const BOTTOM = -0.84;
const TOP = 0.84;
const RATIO_SCALE = 1_000_000n;

function ratio(value: bigint, maximum: bigint): number {
  if (maximum <= 0n || value < 0n) return 0;
  return Number((value * RATIO_SCALE) / maximum) / Number(RATIO_SCALE);
}

function day(value: string): number {
  const result = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(result)) throw new RangeError("Chart dates must be calendar dates.");
  return result / 86_400_000;
}

/** Renderer-neutral, calendar-spaced geometry. Unknown asset samples are gaps. */
export function createMortgageAssetChartGeometry(
  snapshot: MortgageAssetConvergenceSnapshot,
  viewport: Readonly<{ width: number; height: number }> = { width: 1000, height: 240 },
): MortgageAssetChartGeometry {
  const samples = snapshot.samples;
  const dates = samples.map((sample) => day(sample.date));
  const start = dates[0] ?? 0;
  const span = Math.max(0, (dates.at(-1) ?? start) - start);
  let maximum = 0n;
  for (const sample of samples) {
    maximum =
      maximum > BigInt(sample.mortgagePrincipal.minor)
        ? maximum
        : BigInt(sample.mortgagePrincipal.minor);
    if (sample.afterTaxAssets !== null) {
      const value = BigInt(sample.afterTaxAssets.minor);
      maximum = maximum > value ? maximum : value;
    }
  }
  const points = samples.map((sample, index) => {
    const x = span === 0 ? 0 : dates[index]! - start;
    const progress = span === 0 ? 0.5 : x / span;
    const normalizedX = LEFT + (RIGHT - LEFT) * Math.min(1, Math.max(0, progress));
    return {
      date: sample.date,
      x: normalizedX,
      mortgageY: BOTTOM + (TOP - BOTTOM) * ratio(BigInt(sample.mortgagePrincipal.minor), maximum),
      assetsY:
        sample.afterTaxAssets === null
          ? null
          : BOTTOM + (TOP - BOTTOM) * ratio(BigInt(sample.afterTaxAssets!.minor), maximum),
    };
  });
  const segments = (kind: "mortgage" | "assets") => {
    const result: MortgageAssetChartSegment[] = [];
    for (let index = 1; index < points.length; index += 1) {
      const from = points[index - 1]!;
      const to = points[index]!;
      const fromY = kind === "mortgage" ? from.mortgageY : from.assetsY;
      const toY = kind === "mortgage" ? to.mortgageY : to.assetsY;
      if (fromY === null || toY === null) continue;
      result.push({
        from: { x: from.x, y: fromY },
        to: { x: to.x, y: toY },
        dateFrom: from.date,
        dateTo: to.date,
      });
    }
    return result;
  };
  return Object.freeze({
    points: Object.freeze(points),
    mortgage: Object.freeze(segments("mortgage")),
    assets: Object.freeze(segments("assets")),
    maximumMinor: maximum.toString(),
    strokeWidth: 3 / Math.max(1, viewport.height),
    strokePixels: 1.5,
  });
}
