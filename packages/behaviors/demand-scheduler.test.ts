import { strict as assert } from "node:assert";
import test from "node:test";
import {
  createDemandScheduler,
  type AnimationFrameClock,
} from "./demand-scheduler.ts";

class TestFrames {
  private nextHandle = 1;
  readonly callbacks = new Map<number, FrameRequestCallback>();
  cancelled = 0;

  readonly clock: AnimationFrameClock = {
    requestFrame: (callback) => {
      const handle = this.nextHandle++;
      this.callbacks.set(handle, callback);
      return handle;
    },
    cancelFrame: (handle) => {
      this.cancelled += Number(this.callbacks.delete(handle));
    },
  };

  flush(time = 100) {
    const queued = [...this.callbacks.values()];
    this.callbacks.clear();
    for (const callback of queued) callback(time);
  }
}

test("coalesces synchronous invalidations and has no idle loop after settling", () => {
  const frames = new TestFrames();
  const scheduler = createDemandScheduler(frames.clock);
  const draws: number[] = [];
  const surface = scheduler.register({
    draw: (version) => draws.push(version),
  });

  surface.invalidate(1);
  surface.invalidate(2);
  surface.invalidate(3);
  assert.equal(frames.callbacks.size, 1);

  frames.flush();
  assert.deepEqual(draws, [3]);
  assert.equal(frames.callbacks.size, 0);
  assert.equal(scheduler.getDebugSnapshot().scheduled, false);
  scheduler.dispose();
});

test("hidden surfaces retain the newest version without a draw and wake once visible", () => {
  const frames = new TestFrames();
  const scheduler = createDemandScheduler(frames.clock);
  const draws: number[] = [];
  const surface = scheduler.register({
    draw: (version) => draws.push(version),
  });

  surface.setVisible(false);
  surface.invalidate(4);
  surface.invalidate(9);
  assert.equal(frames.callbacks.size, 0);
  assert.deepEqual(draws, []);

  surface.setVisible(true);
  assert.equal(frames.callbacks.size, 1);
  frames.flush();
  assert.deepEqual(draws, [9]);
  scheduler.dispose();
});

test("suspend/resume renders only the latest version and teardown cancels pending work", () => {
  const frames = new TestFrames();
  const scheduler = createDemandScheduler(frames.clock);
  const draws: number[] = [];
  const surface = scheduler.register({
    draw: (version) => draws.push(version),
  });

  scheduler.suspend();
  surface.invalidate(2);
  surface.invalidate(8);
  assert.equal(frames.callbacks.size, 0);
  scheduler.resume();
  frames.flush();
  assert.deepEqual(draws, [8]);

  surface.invalidate(10);
  assert.equal(frames.callbacks.size, 1);
  surface.dispose();
  assert.equal(frames.callbacks.size, 0);
  assert.equal(frames.cancelled, 1);
  scheduler.dispose();
});

test("independent surfaces draw together but only when each has demand", () => {
  const frames = new TestFrames();
  const scheduler = createDemandScheduler(frames.clock);
  const first: number[] = [];
  const second: number[] = [];
  const a = scheduler.register({ draw: (version) => first.push(version) });
  const b = scheduler.register({ draw: (version) => second.push(version) });

  a.invalidate(1);
  b.invalidate(5);
  frames.flush();
  assert.deepEqual(first, [1]);
  assert.deepEqual(second, [5]);

  a.invalidate(6);
  frames.flush();
  assert.deepEqual(first, [1, 6]);
  assert.deepEqual(second, [5]);
  scheduler.dispose();
});

test("a re-entrant invalidation of the same version draws once more and then settles", () => {
  const frames = new TestFrames();
  const scheduler = createDemandScheduler(frames.clock);
  const draws: number[] = [];
  let surface!: ReturnType<typeof scheduler.register>;
  surface = scheduler.register({
    draw: (version) => {
      draws.push(version);
      if (draws.length === 1) surface.invalidate(version);
    },
  });

  surface.invalidate(4);
  frames.flush();
  assert.deepEqual(draws, [4]);
  assert.equal(frames.callbacks.size, 1);

  frames.flush();
  assert.deepEqual(draws, [4, 4]);
  assert.equal(frames.callbacks.size, 0);
  scheduler.dispose();
});

test("a throwing surface reports its error, does not loop, and does not block peers", () => {
  const frames = new TestFrames();
  const failures: unknown[] = [];
  const scheduler = createDemandScheduler(frames.clock, {
    onDrawError: (error) => failures.push(error),
  });
  const peerDraws: number[] = [];
  let broken!: ReturnType<typeof scheduler.register>;
  broken = scheduler.register({
    draw: () => {
      broken.invalidate(1);
      throw new Error("WebGPU device lost");
    },
  });
  const peer = scheduler.register({ draw: (version) => peerDraws.push(version) });

  broken.invalidate(1);
  peer.invalidate(2);
  frames.flush();

  assert.equal(failures.length, 1);
  assert.deepEqual(peerDraws, [2]);
  assert.equal(frames.callbacks.size, 0);

  peer.invalidate(3);
  frames.flush();
  assert.deepEqual(peerDraws, [2, 3]);
  scheduler.dispose();
});

test("three independently visible surfaces retain latest work through visibility changes", () => {
  const frames = new TestFrames();
  const scheduler = createDemandScheduler(frames.clock);
  const first: number[] = [];
  const second: number[] = [];
  const third: number[] = [];
  const a = scheduler.register({ draw: (version) => first.push(version) });
  const b = scheduler.register({ draw: (version) => second.push(version) });
  const c = scheduler.register({ draw: (version) => third.push(version) });

  a.setVisible(false);
  b.setVisible(false);
  c.setVisible(false);
  a.invalidate(1);
  b.invalidate(2);
  c.invalidate(3);
  assert.equal(frames.callbacks.size, 0);

  a.setVisible(true);
  frames.flush();
  assert.deepEqual(first, [1]);
  assert.deepEqual(second, []);
  assert.deepEqual(third, []);

  b.setVisible(true);
  frames.flush();
  c.setVisible(true);
  frames.flush();
  assert.deepEqual(second, [2]);
  assert.deepEqual(third, [3]);

  a.invalidate(4);
  b.invalidate(5);
  c.invalidate(6);
  assert.equal(frames.callbacks.size, 1);
  frames.flush();
  assert.deepEqual(first, [1, 4]);
  assert.deepEqual(second, [2, 5]);
  assert.deepEqual(third, [3, 6]);

  b.dispose();
  assert.equal(scheduler.getDebugSnapshot().surfaceCount, 2);
  scheduler.dispose();
});
