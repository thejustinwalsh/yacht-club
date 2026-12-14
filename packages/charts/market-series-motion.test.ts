import assert from "node:assert/strict";
import test from "node:test";
import { marketSeriesMotion } from "./market-series-motion.ts";
test("reveal is monotonic, finite and does not run with reduced motion", () => {
  const start = marketSeriesMotion(100, 100, 1300, true, false);
  const middle = marketSeriesMotion(700, 100, 1300, true, false);
  assert.ok(start[0] < -0.92);
  assert.ok(middle[0] > start[0] && middle[0] < 2);
  assert.ok(middle[2] > 0);
  assert.deepEqual(
    marketSeriesMotion(1300, 100, 1300, true, false),
    [2, 2, 0, 0.16],
  );
  assert.deepEqual(
    marketSeriesMotion(700, 100, 1300, true, true),
    [2, 2, 0, 0.16],
  );
});
test("updates illuminate without hiding or distorting the observed price path", () => {
  for (const time of [100, 400, 700, 1000]) {
    const frame = marketSeriesMotion(time, 100, 1100, false, false);
    assert.equal(frame[0], 2);
    assert.ok(frame[2] >= 0 && frame[2] <= 1);
  }
});
