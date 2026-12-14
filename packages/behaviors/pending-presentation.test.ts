import assert from "node:assert/strict";
import test from "node:test";
import { createPendingPresentation } from "./pending-presentation.ts";

test("fast work stays invisible; overlapping work shares one delayed indicator and exit", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const store = createPendingPresentation();
  const endFast = store.begin();
  t.mock.timers.tick(4999);
  assert.equal(store.getSnapshot(), "waiting");
  endFast();
  t.mock.timers.tick(5000);
  assert.equal(store.getSnapshot(), "idle");
  const endFirst = store.begin();
  t.mock.timers.tick(3000);
  const endSecond = store.begin();
  endFirst();
  t.mock.timers.tick(2000);
  assert.equal(store.getSnapshot(), "visible");
  endSecond();
  assert.equal(store.getSnapshot(), "exiting");
  t.mock.timers.tick(180);
  assert.equal(store.getSnapshot(), "idle");
});

test("Strict Mode cleanup and a new request during fade cannot dismiss pending work", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const store = createPendingPresentation();
  const end = store.begin();
  end();
  end();
  const endNext = store.begin();
  t.mock.timers.tick(5000);
  assert.equal(store.getSnapshot(), "visible");
  endNext();
  const endFinal = store.begin();
  t.mock.timers.tick(180);
  assert.equal(store.getSnapshot(), "waiting");
  t.mock.timers.tick(4820);
  assert.equal(store.getSnapshot(), "visible");
  endFinal();
});
