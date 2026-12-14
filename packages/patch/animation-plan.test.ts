import assert from "node:assert/strict";
import test from "node:test";

import {
  choosePatchIdleBeat,
  choosePatchSpeechBeat,
  choosePatchWaitingBeat,
} from "./animation-plan.ts";

test("idle plan keeps playful tilt and settle occasional", () => {
  assert.deepEqual(choosePatchIdleBeat(0), { kind: "blink" });
  assert.deepEqual(choosePatchIdleBeat(0.48), { kind: "clip", clipName: "idle_ear_flick" });
  assert.deepEqual(choosePatchIdleBeat(0.7), { kind: "clip", clipName: "look_left" });
  assert.deepEqual(choosePatchIdleBeat(0.9), { kind: "clip", clipName: "settle" });
  assert.deepEqual(choosePatchIdleBeat(0.98), { kind: "clip", clipName: "playful_tilt" });
});

test("speech plan favors blinks over body clips", () => {
  assert.deepEqual(choosePatchSpeechBeat(0.4), { kind: "blink" });
  assert.deepEqual(choosePatchSpeechBeat(0.7), { kind: "clip", clipName: "attend" });
  assert.deepEqual(choosePatchSpeechBeat(0.85), { kind: "clip", clipName: "acknowledge" });
  assert.deepEqual(choosePatchSpeechBeat(0.98), { kind: "clip", clipName: "explain" });
});

test("beat planning clamps random samples to a valid bucket", () => {
  assert.deepEqual(choosePatchIdleBeat(-1), { kind: "blink" });
  assert.deepEqual(choosePatchSpeechBeat(1), { kind: "clip", clipName: "explain" });
});

test("waiting plan favors blinks and only uses restrained listening clips", () => {
  assert.deepEqual(choosePatchWaitingBeat(0.3), { kind: "blink" });
  assert.deepEqual(choosePatchWaitingBeat(0.65), { kind: "clip", clipName: "attend" });
  assert.deepEqual(choosePatchWaitingBeat(0.8), { kind: "clip", clipName: "look_left" });
  assert.deepEqual(choosePatchWaitingBeat(0.9), { kind: "clip", clipName: "look_right" });
  assert.deepEqual(choosePatchWaitingBeat(0.98), { kind: "clip", clipName: "idle_ear_flick" });
});
