import type { MarketCandle } from "./market-series-types";

export type MarketSeriesGeometry = Readonly<{
  candles: readonly Readonly<{
    id: string;
    time: number;
    x: number;
    open: number;
    high: number;
    low: number;
    close: number;
    bodyTop: number;
    bodyBottom: number;
    volume: number;
  }>[];
  min: number;
  max: number;
  current: number;
  currentY: number;
}>;

function decimal(value: string, label: string) {
  const number = Number(value);
  if (!Number.isFinite(number))
    throw new TypeError(`${label} must be a finite decimal string.`);
  return number;
}

export function createMarketSeriesGeometry(
  candles: readonly MarketCandle[],
  currentPrice = candles.at(-1)?.close ?? "0",
): MarketSeriesGeometry {
  if (candles.length > 300)
    throw new RangeError("Market series is limited to 300 candles.");
  const parsed = candles.map((candle, index) => {
    if (!Number.isFinite(candle.time))
      throw new TypeError(`Candle ${index} time must be finite.`);
    const open = decimal(candle.open, `Candle ${index} open`),
      high = decimal(candle.high, `Candle ${index} high`),
      low = decimal(candle.low, `Candle ${index} low`),
      close = decimal(candle.close, `Candle ${index} close`),
      volume = decimal(candle.volume, `Candle ${index} volume`);
    if (
      volume < 0 ||
      low > Math.min(open, close) ||
      high < Math.max(open, close)
    )
      throw new RangeError(`Candle ${index} has invalid bounds or volume.`);
    return {
      id: `candle:${candle.time}`,
      time: candle.time,
      open,
      high,
      low,
      close,
      volume,
    };
  });
  if (new Set(parsed.map((candle) => candle.time)).size !== parsed.length)
    throw new RangeError("Market candle timestamps must be unique.");
  const current = decimal(currentPrice, "Current price");
  let min = parsed.length
    ? Math.min(...parsed.map((c) => c.low), current)
    : current;
  let max = parsed.length
    ? Math.max(...parsed.map((c) => c.high), current)
    : current;
  if (min === max) {
    min -= 0.5;
    max += 0.5;
  }
  const span = max - min,
    maxVolume = Math.max(...parsed.map((c) => c.volume), 1);
  const scale = (value: number) => -0.45 + ((value - min) / span) * 1.2;
  const firstTime = parsed[0]?.time ?? 0;
  const lastTime = parsed.at(-1)?.time ?? firstTime;
  const timeSpan = lastTime - firstTime;
  return {
    min,
    max,
    current,
    currentY: scale(current),
    candles: parsed.map((c, index) => {
      const x =
          parsed.length < 2
            ? 0
            : timeSpan > 0
              ? -0.88 + ((c.time - firstTime) / timeSpan) * 1.76
              : -0.88 + (index / (parsed.length - 1)) * 1.76,
        open = scale(c.open),
        close = scale(c.close);
      return {
        id: c.id,
        time: c.time,
        x,
        open,
        high: scale(c.high),
        low: scale(c.low),
        close,
        bodyTop: Math.min(open, close),
        bodyBottom: Math.max(open, close),
        volume: c.volume / maxVolume,
      };
    }),
  };
}
