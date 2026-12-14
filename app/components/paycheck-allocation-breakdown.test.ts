import assert from "node:assert/strict";
import test from "node:test";
import { buildPaycheckAllocationBreakdown } from "./paycheck-allocation-breakdown.ts";

const children = (amounts: readonly string[]) =>
  amounts.map((minor, index) => ({
    id: `child-${index}`,
    label: `Target ${index}`,
    minor,
    color: "#b49aff",
  }));

test("a breakdown requires an exact nonnegative partition", () => {
  assert.equal(buildPaycheckAllocationBreakdown("parent", "101", children(["50", "50"])), null);
  assert.equal(buildPaycheckAllocationBreakdown("parent", "100", children(["101", "-1"])), null);
  assert.equal(buildPaycheckAllocationBreakdown("parent", "100", children(["60", "40"]), 1), null);
  assert.equal(buildPaycheckAllocationBreakdown("parent", "0", children(["0"])), null);
});

test("a large branch ranks six visible rows and keeps Other as an exact sum with full children", () => {
  const branch = buildPaycheckAllocationBreakdown(
    "parent",
    "210",
    children(["60", "50", "40", "30", "20", "6", "4"]),
  );
  assert.ok(branch);
  assert.equal(branch.children.length, 6);
  assert.equal(branch.children[0]?.id, "child-0");
  assert.equal(branch.children[5]?.label, "Other");
  assert.equal(branch.children[5]?.minor, "10");
  assert.equal(branch.otherChildren.length, 2);
  assert.equal(
    branch.allChildren.reduce((sum, child) => sum + BigInt(child.minor), 0n),
    210n,
  );
});
