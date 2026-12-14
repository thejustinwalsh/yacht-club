import assert from "node:assert/strict";
import test from "node:test";
import { createInferenceCapacity } from "./inference-capacity.ts";

test("limits overlapping leases and allows a slot after release", () => {
  const capacity = createInferenceCapacity(2);
  const first = capacity.acquire();
  const second = capacity.acquire();

  assert.equal(typeof first, "function");
  assert.equal(typeof second, "function");
  assert.equal(capacity.acquire(), null);

  first?.();
  const third = capacity.acquire();
  assert.equal(typeof third, "function");

  second?.();
  third?.();
  assert.equal(typeof capacity.acquire(), "function");
});

test("release is idempotent", () => {
  const capacity = createInferenceCapacity(1);
  const release = capacity.acquire();
  assert.equal(typeof release, "function");

  release?.();
  release?.();
  assert.equal(typeof capacity.acquire(), "function");
  assert.equal(capacity.acquire(), null);
});

test("rejects invalid limits", () => {
  for (const limit of [0, -1, 1.5, 33, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => createInferenceCapacity(limit),
      (error: unknown) => error instanceof RangeError,
    );
  }
  assert.equal(typeof createInferenceCapacity(1).acquire(), "function");
  assert.equal(typeof createInferenceCapacity(32).acquire(), "function");
});

test("defaults to the single-session endpoint limit", () => {
  const capacity = createInferenceCapacity();
  const release = capacity.acquire();
  assert.equal(typeof release, "function");
  assert.equal(capacity.acquire(), null);
  release?.();
  assert.equal(typeof capacity.acquire(), "function");
});
