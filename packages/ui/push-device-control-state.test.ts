import assert from "node:assert/strict";
import { test } from "node:test";
import { isPushDeviceEnabled } from "./push-device-control-state.ts";

test("a stale server preference does not hide the enable action when local subscription is gone", () => {
  assert.equal(isPushDeviceEnabled(true, "ready"), false);
  assert.equal(isPushDeviceEnabled(true, "subscribed"), true);
  assert.equal(isPushDeviceEnabled(false, "subscribed"), false);
});
