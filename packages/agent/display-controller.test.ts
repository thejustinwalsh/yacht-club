import { strict as assert } from "node:assert";
import test from "node:test";
import {
  createDisplayController,
  parseDisplayCommand,
  type DisplayControllerClock,
  type PresentationPermissionContext,
} from "./display-controller.ts";

class TestClock {
  nowMs = 100;
  private next = 1;
  private tasks = new Map<number, { at: number; callback: () => void }>();
  readonly clock: DisplayControllerClock = {
    now: () => this.nowMs,
    setTimeout: (callback, delayMs) => {
      const handle = this.next++;
      this.tasks.set(handle, { at: this.nowMs + delayMs, callback });
      return handle;
    },
    clearTimeout: (handle) => this.tasks.delete(handle as number),
  };
  advance(ms: number) {
    this.nowMs += ms;
    for (const [handle, task] of [...this.tasks]) {
      if (task.at <= this.nowMs) {
        this.tasks.delete(handle);
        task.callback();
      }
    }
  }
}

const context: PresentationPermissionContext = {
  mode: "demo",
  sessionId: "session-a",
  conversationId: "conversation-a",
  viewId: "overview",
  viewVersion: "period-1",
};

const command = (overrides: Record<string, unknown> = {}) => ({
  type: "highlight",
  commandId: "guide-1",
  conversationId: context.conversationId,
  viewId: context.viewId,
  viewVersion: context.viewVersion,
  target: "allocations",
  durationMs: 600,
  ...overrides,
});

test("only allowlisted semantic presentation commands pass runtime validation", () => {
  assert.ok(parseDisplayCommand(command()));
  assert.equal(parseDisplayCommand(command({ target: "#approve-transfer" })), null);
  assert.equal(parseDisplayCommand(command({ selector: "button" })), null);
  assert.equal(parseDisplayCommand(command({ durationMs: 99_999 })), null);
  assert.equal(parseDisplayCommand(command({ type: "write-record" })), null);
});

test("commands bind to the current conversation and view version", () => {
  const time = new TestClock();
  const controller = createDisplayController(context, time.clock);
  assert.deepEqual(controller.dispatch(command({ viewVersion: "old" })), { accepted: false, code: "stale-command" });
  assert.equal(controller.dispatch(command()).accepted, true);
  assert.equal(controller.getSnapshot().highlight?.target, "allocations");

  controller.setContext({ ...context, viewVersion: "period-2" });
  assert.equal(controller.getSnapshot().highlight, null);
  assert.equal(controller.getSnapshot().cancellation?.reason, "navigation");
  controller.dispose();
});

test("expiry, stop, and logout clear all local presentation layers", () => {
  const time = new TestClock();
  const controller = createDisplayController(context, time.clock);
  let publications = 0;
  controller.subscribe(() => publications++);
  controller.dispatch(command());
  controller.dispatch(command({ type: "patch", commandId: "patch-1", intent: "explain", target: "allocations" }));
  assert.equal(controller.getSnapshot().patch?.intent, "explain");
  time.advance(600);
  assert.equal(controller.getSnapshot().highlight, null);
  assert.equal(controller.getSnapshot().patch, null);
  assert.equal(controller.getSnapshot().cancellation?.reason, "expired");

  controller.dispatch(command());
  controller.cancel("stop");
  assert.equal(controller.getSnapshot().highlight, null);
  assert.equal(controller.getSnapshot().cancellation?.reason, "stop");
  controller.setContext(null);
  assert.equal(controller.getSnapshot().context, null);
  assert.ok(publications >= 5);
  controller.dispose();
});
