import type { UnitPriceDto } from "../domain/src/investment-rules";

export type ObservedPricePoint = Readonly<{
  id: string;
  observedAt: string;
  unitPrice: UnitPriceDto;
  receivedAt: string;
  delayed: boolean;
}>;

export type ObservedPricePlotPoint = Readonly<{
  observation: ObservedPricePoint;
  x: number;
  y: number;
  instant: number;
}>;

export type ObservedPriceGeometry = Readonly<{
  points: readonly ObservedPricePlotPoint[];
  segments: readonly (readonly ObservedPricePlotPoint[])[];
}>;

const RATIO_SCALE = 1_000_000n;
const MAX_PRICE_SCALE = 18;
const GAP_MILLISECONDS = 15 * 60 * 1000;

function decimalAtoms(
  price: UnitPriceDto,
  currency: string,
): Readonly<{ atoms: bigint; scale: number }> {
  if (
    price.currency !== currency ||
    !Number.isInteger(price.scale) ||
    price.scale < 0 ||
    price.scale > MAX_PRICE_SCALE ||
    !/^(?:0|[1-9]\d*)$/.test(price.minorAtoms)
  )
    throw new RangeError("Observed price is not valid for this currency.");
  return { atoms: BigInt(price.minorAtoms), scale: price.scale };
}

/** Builds display geometry while leaving the source observation values untouched. */
export function createObservedPriceGeometry(
  observations: readonly ObservedPricePoint[],
  currency: string,
): ObservedPriceGeometry {
  const ordered = observations
    .map((observation) => {
      const instant = Date.parse(observation.observedAt);
      if (!Number.isFinite(instant)) throw new RangeError("Observed price time is invalid.");
      return { observation, instant, price: decimalAtoms(observation.unitPrice, currency) };
    })
    .sort(
      (left, right) =>
        left.instant - right.instant || left.observation.id.localeCompare(right.observation.id),
    );
  if (ordered.length === 0) return Object.freeze({ points: [], segments: [] });

  const priceScale = Math.max(...ordered.map(({ price }) => price.scale));
  const exactPrices = ordered.map(
    ({ price }) => price.atoms * 10n ** BigInt(priceScale - price.scale),
  );
  const minimum = exactPrices.reduce((left, right) => (right < left ? right : left));
  const maximum = exactPrices.reduce((left, right) => (right > left ? right : left));
  const firstInstant = ordered[0]!.instant;
  const lastInstant = ordered.at(-1)!.instant;
  const span = lastInstant - firstInstant;
  const points = ordered.map(({ observation, instant }, index) => {
    const price = exactPrices[index]!;
    const x = span === 0 ? 0.5 : (instant - firstInstant) / span;
    const y =
      minimum === maximum
        ? 0.5
        : 0.12 +
          0.64 *
            (1 -
              Number(((price - minimum) * RATIO_SCALE) / (maximum - minimum)) /
                Number(RATIO_SCALE));
    return Object.freeze({ observation, instant, x: 0.06 + x * 0.88, y });
  });

  const segments: ObservedPricePlotPoint[][] = [];
  for (const point of points) {
    const previous = segments.at(-1)?.at(-1);
    if (!previous || point.instant - previous.instant > GAP_MILLISECONDS) segments.push([point]);
    else segments.at(-1)!.push(point);
  }
  return Object.freeze({
    points: Object.freeze(points),
    segments: Object.freeze(segments.map((segment) => Object.freeze(segment))),
  });
}
