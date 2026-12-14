import assert from "node:assert/strict";
import test from "node:test";
import { createWorld } from "koota";
import {
  AllocationExpansionState,
  createAllocationExpansionScope,
} from "./allocation-expansion.ts";

test("allocation expansion is scoped in Koota and clears stale parents on source changes", () => {
  const world = createWorld({ traits: [] });
  const scope = createAllocationExpansionScope("paycheck", world);
  let notifications = 0;
  scope.subscribe(() => notifications++);
  scope.setSource("revision-1", ["commitments", "budget"]);
  assert.equal(scope.expand("commitments"), true);
  assert.equal(scope.getSnapshot().parentId, "commitments");
  assert.equal(scope.expand("unknown"), false);
  assert.equal(scope.setSource("revision-1", ["commitments", "budget"]), false);
  assert.equal(scope.setSource("revision-2", ["budget"]), true);
  assert.equal(scope.getSnapshot().parentId, null);
  assert.equal(world.query(AllocationExpansionState).length, 1);
  assert.equal(notifications, 3);
  scope.dispose();
  assert.equal(world.query(AllocationExpansionState).length, 0);
  world.destroy();
});
