import { strict as assert } from "node:assert";
import test from "node:test";
import { createWorld } from "koota";
import { createDemandScheduler } from "./demand-scheduler.ts";
import { createFollow, Follow } from "./follow.ts";

function setup() {
  let time = 0;
  let id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const scheduler = createDemandScheduler({
    requestFrame(callback) {
      frames.set(++id, callback);
      return id;
    },
    cancelFrame(handle) {
      frames.delete(handle);
    },
  });
  const world = createWorld();
  const written: number[] = [];
  const follow = createFollow(world, scheduler, (value) => written.push(value), {
    now: () => time,
  });
  return {
    follow,
    written,
    frames,
    world,
    frame(at: number) {
      time = at;
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((callback) => callback(time));
    },
    close() {
      follow.dispose();
      scheduler.dispose();
      world.destroy();
    },
  };
}

test("first position is immediate; follow eases without overshoot and stops at the exact target", () => {
  const s = setup();
  s.follow.to(0.2);
  assert.deepEqual(s.written, [0.2]);
  assert.equal(s.frames.size, 0);
  s.follow.to(0.8);
  assert.equal(s.follow.entity.get(Follow)?.target, 0.8);
  assert.equal(s.written.at(-1), 0.2);
  s.frame(16);
  assert.ok(s.written.at(-1)! > 0.2 && s.written.at(-1)! < 0.8);
  for (let t = 32; t <= 400; t += 16) s.frame(t);
  assert.equal(s.written.at(-1), 0.8);
  assert.equal(s.frames.size, 0);
  s.close();
});

test("retargets from displayed position without restarting at an obsolete destination", () => {
  const s = setup();
  s.follow.to(0);
  s.follow.to(1);
  s.frame(16);
  const before = s.written.at(-1)!;
  s.follow.to(0);
  assert.equal(s.written.at(-1), before);
  s.frame(32);
  assert.ok(s.written.at(-1)! > 0 && s.written.at(-1)! < before);
  s.close();
});

test("ease follows elapsed time rather than refresh rate", () => {
  const slow = setup();
  const fast = setup();
  for (const s of [slow, fast]) {
    s.follow.to(0);
    s.follow.to(1);
  }
  slow.frame(32);
  fast.frame(8);
  fast.frame(16);
  fast.frame(24);
  fast.frame(32);
  assert.ok(Math.abs(slow.written.at(-1)! - fast.written.at(-1)!) < 1e-12);
  slow.close();
  fast.close();
});

test("hidden and reduced-motion targets snap; disposal cancels demand and releases traits", () => {
  const s = setup();
  s.follow.to(0);
  s.follow.to(1);
  s.follow.setVisible(false);
  assert.equal(s.frames.size, 0);
  s.follow.to(0.4);
  s.follow.setVisible(true);
  assert.equal(s.written.at(-1), 0.4);
  s.frame(16);
  assert.equal(s.frames.size, 0);
  s.follow.to(0.9, true);
  assert.equal(s.written.at(-1), 0.9);
  s.follow.to(0.2);
  s.follow.dispose();
  assert.equal(s.frames.size, 0);
  assert.equal(s.world.query(Follow).length, 0);
  s.close();
});

test("parent-world-first teardown and invalid coordinates are harmless", () => {
  const s = setup();
  s.follow.to(Number.NaN);
  assert.equal(s.written.length, 0);
  s.follow.to(0);
  s.follow.to(1);
  s.world.destroy();
  s.frame(16);
  s.follow.to(0.5);
  s.follow.setVisible(false);
  s.follow.dispose();
  assert.equal(s.frames.size, 0);
});
