import assert from "node:assert/strict";
import test from "node:test";
import { projectReserveProgress } from "./reserve-progress-geometry.ts";

const money = (minor: string, currency = "USD") => ({ minor, currency });

test("keeps exact reported amounts while projecting a finite presentation ratio", () => {
  const projection = projectReserveProgress({
    target: money("10000"),
    balance: money("2500"),
  });
  assert.equal(projection.state, "ready");
  assert.equal(projection.balanceMinor, "2500");
  assert.equal(projection.targetMinor, "10000");
  assert.equal(projection.remainingMinor, "7500");
  assert.equal(projection.ratio, 0.25);
  assert.deepEqual(projection.segments, [
    { kind: "covered", start: 0, end: 0.25 },
    { kind: "remaining", start: 0.25, end: 1 },
  ]);
});

test("caps the chart at full coverage but retains the actual larger balance", () => {
  const projection = projectReserveProgress({
    target: money("10000"),
    balance: money("2500000000000000000000000000000000000000"),
  });
  assert.equal(projection.state, "ready");
  assert.equal(projection.ratio, 1);
  assert.equal(projection.balanceMinor, "2500000000000000000000000000000000000000");
  assert.deepEqual(projection.segments, [{ kind: "covered", start: 0, end: 1 }]);
});

test("distinguishes unknown values from a reported zero balance", () => {
  const unknown = projectReserveProgress({ target: money("10000"), balance: null });
  const zero = projectReserveProgress({ target: money("10000"), balance: money("0") });
  assert.equal(unknown.state, "unknown");
  assert.equal(unknown.ratio, null);
  assert.equal(unknown.balanceMinor, null);
  assert.deepEqual(unknown.segments, []);
  assert.equal(zero.state, "ready");
  assert.equal(zero.ratio, 0);
  assert.equal(zero.balanceMinor, "0");
  assert.equal(zero.remainingMinor, "10000");
});

test("unknown target and zero target stay neutral instead of implying full coverage", () => {
  const unknown = projectReserveProgress({ target: null, balance: money("0") });
  const zeroTarget = projectReserveProgress({ target: money("0"), balance: money("1200") });
  assert.equal(unknown.state, "unknown");
  assert.equal(unknown.ratio, null);
  assert.deepEqual(unknown.segments, []);
  assert.equal(zeroTarget.state, "zero-target");
  assert.equal(zeroTarget.ratio, null);
  assert.deepEqual(zeroTarget.segments, []);
});

test("rejects unlike currencies and malformed money before projecting", () => {
  assert.throws(
    () => projectReserveProgress({ target: money("10000"), balance: money("5000", "CAD") }),
    /Expected currency USD, received CAD/,
  );
  assert.throws(
    () => projectReserveProgress({ target: money("01"), balance: money("0") }),
    /canonical base-10 integer/,
  );
  assert.throws(
    () => projectReserveProgress({ target: money("-1"), balance: null }),
    /non-negative/,
  );
});
