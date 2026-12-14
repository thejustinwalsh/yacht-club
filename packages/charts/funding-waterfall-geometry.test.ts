import { strict as assert } from "node:assert";
import test from "node:test";
import type { SaleGoalCoverageDto } from "../domain/src/sale-goal-coverage.ts";
import { hitTestFundingWaterfall, projectFundingWaterfall } from "./funding-waterfall-geometry.ts";

function coverage(
  proceeds: string | null,
  reserve: string | null,
  goal: string | null,
  remainder: string | null,
): SaleGoalCoverageDto {
  const money = (minor: string | null) =>
    minor === null ? null : { minor, currency: "USD" as const };
  return {
    currency: "USD",
    goalTarget: { minor: "5000", currency: "USD" },
    alreadyAllocatedToGoal: { minor: "0", currency: "USD" },
    protectedReserveShortfall: { minor: "2000", currency: "USD" },
    proposedNetProceeds: money(proceeds),
    goalShortfall: { minor: "5000", currency: "USD" },
    allocatedToReserve: money(reserve),
    allocatedToGoal: money(goal),
    remainder: money(remainder),
    remainingGoalShortfall: { minor: "0", currency: "USD" },
    remainingReserveShortfall: { minor: "0", currency: "USD" },
    goalCovered: true,
  };
}

test("projects a conserving proposal into the four waterfall boundaries", () => {
  const projection = projectFundingWaterfall(coverage("100", "20", "50", "30"));
  assert.equal(projection.state, "ready");
  assert.deepEqual(
    projection.stages.map((stage) => stage.id),
    ["proceeds", "reserve", "goal", "remainder"],
  );
  assert.equal(projection.stages[0].amountMinor, 100n);
  assert.equal(projection.stages[1].amountMinor, 20n);
  assert.equal(projection.stages[2].amountMinor, 50n);
  assert.equal(projection.stages[3].amountMinor, 30n);
  assert.ok(Math.abs(projection.stages[1].y - projection.stages[0].y) < 1e-12);
  assert.ok(
    Math.abs(projection.stages[2].y - (projection.stages[1].y + projection.stages[1].height)) <
      1e-12,
  );
  assert.equal(projection.connectors[0].amountMinor, 100n);
  assert.equal(projection.connectors[1].amountMinor, 80n);
  assert.equal(projection.connectors[2].amountMinor, 30n);
});

test("keeps huge minor-unit amounts exact and bounds only the geometry ratio", () => {
  const proceeds = "900719925474099312345678901234567890";
  const reserve = "200000000000000000000000000000000000";
  const goal = "500000000000000000000000000000000000";
  const remainder = "200719925474099312345678901234567890";
  const projection = projectFundingWaterfall(coverage(proceeds, reserve, goal, remainder));
  assert.equal(projection.state, "ready");
  assert.equal(projection.maximumMinor, BigInt(proceeds));
  assert.equal(projection.stages[2].amountMinor, BigInt(goal));
  assert.ok(projection.stages.every((stage) => Number.isFinite(stage.y + stage.height)));
  assert.ok(projection.stages.every((stage) => stage.y >= 0 && stage.y + stage.height <= 1));
});

test("zero proposals stay valid and produce no invented visible amount", () => {
  const projection = projectFundingWaterfall(coverage("0", "0", "0", "0"));
  assert.equal(projection.state, "ready");
  assert.ok(projection.stages.every((stage) => stage.height === 0));
  assert.equal(hitTestFundingWaterfall(projection, 0.105, 0.5), null);
});

test("unknown allocations stay unknown instead of becoming zero-height bars", () => {
  const projection = projectFundingWaterfall(coverage(null, null, null, null));
  assert.equal(projection.state, "unknown");
  assert.equal(projection.stages.length, 0);
  assert.equal(projection.maximumMinor, null);
  assert.equal(hitTestFundingWaterfall(projection, 0.1, 0.5), null);
});

test("rejects currency mismatches and non-conserving allocations", () => {
  const currencyMismatch: SaleGoalCoverageDto = {
    ...coverage("100", "20", "50", "30"),
    allocatedToGoal: { minor: "50", currency: "CAD" },
  };
  assert.equal(projectFundingWaterfall(currencyMismatch).reason, "currency-mismatch");
  assert.equal(projectFundingWaterfall(coverage("100", "20", "49", "30")).reason, "not-conserved");
});

test("hit testing selects only the projected filled column bounds", () => {
  const projection = projectFundingWaterfall(coverage("100", "20", "50", "30"));
  const proceeds = projection.stages[0];
  const reserve = projection.stages[1];
  assert.equal(
    hitTestFundingWaterfall(
      projection,
      proceeds.x + proceeds.width / 2,
      proceeds.y + proceeds.height / 2,
    ),
    "proceeds",
  );
  assert.equal(
    hitTestFundingWaterfall(
      projection,
      reserve.x + reserve.width / 2,
      reserve.y + reserve.height / 2,
    ),
    "reserve",
  );
  assert.equal(hitTestFundingWaterfall(projection, 0.5, 0.5), null);
  assert.equal(hitTestFundingWaterfall(projection, -1, 0.5), null);
});
