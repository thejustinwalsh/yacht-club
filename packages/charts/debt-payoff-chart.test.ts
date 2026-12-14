import test from "node:test";
import assert from "node:assert/strict";
import { createContinuousStrokeCommands } from "./stroke-geometry.ts";

test("continuous stroke emits one closed contour through every sample without segment seams", () => {
  const commands = createContinuousStrokeCommands(
    [
      { x: 0, y: 0.1 },
      { x: 0.45, y: 0.55 },
      { x: 1, y: 0.9 },
    ],
    { width: 320, height: 180 },
    2,
  );
  assert.equal(commands.filter((command) => command.type === "M").length, 1);
  assert.equal(commands.filter((command) => command.type === "Z").length, 1);
  assert.equal(commands.filter((command) => command.type === "L").length, 5);
  for (const command of commands) {
    if (command.type === "Z") continue;
    assert.ok(command.to.every(Number.isFinite));
  }
});

test("singleton and empty viewports remain finite and bounded", () => {
  const singleton = createContinuousStrokeCommands([{ x: 0.5, y: 0.5 }], {
    width: 100,
    height: 80,
  });
  assert.equal(singleton.filter((command) => command.type === "M").length, 1);
  assert.equal(singleton.filter((command) => command.type === "Z").length, 1);
  assert.ok(
    singleton.every((command) => command.type === "Z" || command.to.every(Number.isFinite)),
  );
  assert.deepEqual(
    createContinuousStrokeCommands([{ x: 0.5, y: 0.5 }], { width: 0, height: 80 }),
    [],
  );
});

test("top-down schedule points become upward GPU coordinates", () => {
  const commands = createContinuousStrokeCommands(
    [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    { width: 400, height: 200 },
  );
  const points = commands.flatMap((command) =>
    command.type === "M" || command.type === "L" ? [command.to] : [],
  );
  assert.ok(
    points.some(([x, y]) => x < 0.02 && y > 0.98),
    "Opening high balance is at the top of GPU clip space.",
  );
  assert.ok(
    points.some(([x, y]) => x > 0.98 && y < -0.98),
    "Paid-off endpoint is at the bottom of GPU clip space.",
  );
});
