import { strict as assert } from "node:assert";
import test from "node:test";
import {
  hasPatchChat,
  hasPatchQuestionPrompts,
  isPatchDrawerHandleVisible,
  isPatchDrawerOpen,
  isPatchDrawerTransitioning,
  reducePatchDrawer,
  type PatchDrawerState,
} from "./patch-drawer.ts";

const dispatch = (state: PatchDrawerState, ...events: Parameters<typeof reducePatchDrawer>[1][]) =>
  events.reduce(reducePatchDrawer, state);

test("summon completes as an available Patch after the drawer choreography", () => {
  const state = dispatch("home", "summon", "phase-complete", "phase-complete");

  assert.equal(state, "available");
  assert.equal(isPatchDrawerHandleVisible(state), true);
  assert.equal(isPatchDrawerOpen(state), false);
  assert.equal(isPatchDrawerTransitioning(state), false);
  assert.equal(hasPatchQuestionPrompts(state), true);
  assert.equal(hasPatchChat(state), false);
});

test("tapping Patch opens chat directly and closing restores suggestions", () => {
  assert.equal(dispatch("available", "toggle-patch"), "chat");
  assert.equal(dispatch("companion", "toggle-patch"), "chat");
  assert.equal(dispatch("emerging", "toggle-patch", "phase-complete"), "chat");
  assert.equal(dispatch("available", "open-chat"), "chat");
  assert.equal(dispatch("companion", "open-chat"), "chat");
  assert.equal(dispatch("chat", "toggle-patch"), "available");
  assert.equal(dispatch("available", "toggle-patch", "toggle-patch"), "available");
  assert.equal(hasPatchChat("chat"), true);
  assert.equal(hasPatchQuestionPrompts("companion"), false);
});

test("idle returns any out state once the caller's inactivity guards have cleared", () => {
  assert.equal(dispatch("available", "idle"), "returning");
  assert.equal(dispatch("companion", "idle"), "returning");
  assert.equal(dispatch("chat", "idle"), "returning");
  assert.equal(dispatch("opening", "idle"), "opening");
  assert.equal(dispatch("returning", "idle"), "returning");
});

test("send-home completes through returning and closing while its handle remains visible", () => {
  const returning = dispatch("chat", "send-home");
  assert.equal(returning, "returning");
  assert.equal(isPatchDrawerOpen(returning), true);
  assert.equal(isPatchDrawerTransitioning(returning), true);

  const closing = dispatch(returning, "phase-complete");
  assert.equal(closing, "closing");
  assert.equal(isPatchDrawerHandleVisible(closing), true);
  assert.equal(isPatchDrawerOpen(closing), false);

  const home = dispatch(closing, "phase-complete");
  assert.equal(home, "home");
  assert.equal(isPatchDrawerHandleVisible(home), true);
});

test("summon and send-home safely reverse interrupted choreography", () => {
  assert.equal(dispatch("opening", "send-home"), "returning");
  assert.equal(dispatch("emerging", "send-home"), "returning");
  assert.equal(dispatch("returning", "summon"), "opening");
  assert.equal(dispatch("closing", "summon"), "opening");
});

test("events that are not eligible for the current phase are inert", () => {
  assert.equal(dispatch("home", "phase-complete"), "home");
  assert.equal(dispatch("home", "open-chat"), "home");
  assert.equal(dispatch("available", "phase-complete"), "available");
  assert.equal(dispatch("returning", "send-home"), "returning");
  assert.equal(dispatch("closing", "open-chat"), "closing");
});
