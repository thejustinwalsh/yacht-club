import assert from "node:assert/strict";
import test from "node:test";
import { createMarketSeriesGeometry } from "./market-series-geometry.ts";

const candles = Array.from({ length: 3 }, (_, index) => ({
  time: 1_700_000_000 + index * 60,
  open: String(100 + index),
  high: String(103 + index),
  low: String(99 + index),
  close: String(102 + index),
  volume: String(10 + index),
}));

test("market geometry keeps stable timestamp ids and includes current price", () => {
  const geometry = createMarketSeriesGeometry(candles, "104");
  assert.deepEqual(
    geometry.candles.map((candle) => candle.id),
    candles.map((candle) => `candle:${candle.time}`),
  );
  assert.equal(geometry.current, 104);
  assert.equal(geometry.max, 105);
  assert.ok(geometry.currentY > geometry.candles[0]!.low);
});

test("market geometry accepts the provider limit and rejects invalid bounds", () => {
  assert.equal(
    createMarketSeriesGeometry(
      Array.from({ length: 300 }, (_, index) => ({
        ...candles[0]!,
        time: index,
      })),
    ).candles.length,
    300,
  );
  assert.throws(() =>
    createMarketSeriesGeometry([{ ...candles[0]!, high: "98" }]),
  );
});
