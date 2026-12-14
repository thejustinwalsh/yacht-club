import type { SaleGoalCoverageDto } from "../domain/src/sale-goal-coverage.ts";
import type { MoneyDto } from "../domain/src/money.ts";

export type FundingWaterfallStageId = "proceeds" | "reserve" | "goal" | "remainder";

export type FundingWaterfallRect = Readonly<{
  id: FundingWaterfallStageId;
  /** Normalized 0..1 plot coordinates, with y measured from the top. */
  x: number;
  y: number;
  width: number;
  height: number;
  amountMinor: bigint;
}>;

export type FundingWaterfallConnector = Readonly<{
  /** Boundary amount that the connector represents. */
  amountMinor: bigint;
  fromX: number;
  toX: number;
  y: number;
}>;

export type FundingWaterfallProjection = Readonly<{
  state: "ready" | "unknown" | "invalid";
  reason?: "missing-allocation" | "invalid-money" | "currency-mismatch" | "not-conserved";
  currency: string;
  maximumMinor: bigint | null;
  stages: readonly FundingWaterfallRect[];
  connectors: readonly FundingWaterfallConnector[];
}>;

const COLUMN_WIDTH = 0.13;
const COLUMN_CENTERS = [0.105, 0.37, 0.63, 0.895] as const;
const PLOT_TOP = 0.08;
const PLOT_BOTTOM = 0.92;

type ReadAmount = Readonly<{ minor: bigint; currency: string }>;

function readAmount(candidate: MoneyDto | null): ReadAmount | null {
  if (candidate === null) return null;
  if (
    typeof candidate.minor !== "string" ||
    !/^(0|[1-9][0-9]*)$/.test(candidate.minor) ||
    typeof candidate.currency !== "string" ||
    !/^[A-Z]{3}$/.test(candidate.currency)
  )
    return null;
  try {
    return { minor: BigInt(candidate.minor), currency: candidate.currency };
  } catch {
    return null;
  }
}

function invalid(
  coverage: SaleGoalCoverageDto,
  reason: NonNullable<FundingWaterfallProjection["reason"]>,
): FundingWaterfallProjection {
  return {
    state: "invalid",
    reason,
    currency: typeof coverage?.currency === "string" ? coverage.currency : "",
    maximumMinor: null,
    stages: [],
    connectors: [],
  };
}

/**
 * Projects the exact proposal DTO into a normalized four-column waterfall.
 * BigInts remain exact until they have been reduced to bounded ratios in [0, 1].
 * This same projection drives SVG, Slug paths and pointer hit testing.
 */
export function projectFundingWaterfall(coverage: SaleGoalCoverageDto): FundingWaterfallProjection {
  if (!coverage || typeof coverage !== "object") return invalid(coverage, "invalid-money");

  const required = [
    coverage.proposedNetProceeds,
    coverage.allocatedToReserve,
    coverage.allocatedToGoal,
    coverage.remainder,
  ];
  if (required.some((value) => value === null)) {
    return {
      state: "unknown",
      currency: typeof coverage.currency === "string" ? coverage.currency : "",
      maximumMinor: null,
      stages: [],
      connectors: [],
    };
  }

  const [proceeds, reserve, goal, remainder] = required.map((value) =>
    value === null ? null : readAmount(value),
  );
  if (!proceeds || !reserve || !goal || !remainder) return invalid(coverage, "invalid-money");
  if (
    !/^[A-Z]{3}$/.test(coverage.currency) ||
    [proceeds, reserve, goal, remainder].some((amount) => amount.currency !== coverage.currency)
  )
    return invalid(coverage, "currency-mismatch");
  if ([proceeds, reserve, goal, remainder].some((amount) => amount.minor < 0n))
    return invalid(coverage, "invalid-money");
  if (proceeds.minor !== reserve.minor + goal.minor + remainder.minor)
    return invalid(coverage, "not-conserved");

  const max = proceeds.minor;
  const yAt = (amount: bigint) => {
    if (max === 0n) return PLOT_BOTTOM;
    const boundedRatio = Number((amount * 1_000_000_000_000n) / max) / 1_000_000_000_000;
    return PLOT_BOTTOM - Math.min(1, Math.max(0, boundedRatio)) * (PLOT_BOTTOM - PLOT_TOP);
  };
  const rectangle = (id: FundingWaterfallStageId, center: number, low: bigint, high: bigint) => {
    const yHigh = yAt(high);
    const yLow = yAt(low);
    return {
      id,
      x: center - COLUMN_WIDTH / 2,
      y: yHigh,
      width: COLUMN_WIDTH,
      height: Math.max(0, yLow - yHigh),
      amountMinor:
        id === "proceeds"
          ? proceeds.minor
          : id === "reserve"
            ? reserve.minor
            : id === "goal"
              ? goal.minor
              : remainder.minor,
    };
  };
  const afterReserve = proceeds.minor - reserve.minor;
  const stages = [
    rectangle("proceeds", COLUMN_CENTERS[0], 0n, proceeds.minor),
    rectangle("reserve", COLUMN_CENTERS[1], afterReserve, proceeds.minor),
    rectangle("goal", COLUMN_CENTERS[2], remainder.minor, afterReserve),
    rectangle("remainder", COLUMN_CENTERS[3], 0n, remainder.minor),
  ];
  const connectors = [
    {
      amountMinor: proceeds.minor,
      fromX: stages[0].x + stages[0].width,
      toX: stages[1].x,
      y: yAt(proceeds.minor),
    },
    {
      amountMinor: afterReserve,
      fromX: stages[1].x + stages[1].width,
      toX: stages[2].x,
      y: yAt(afterReserve),
    },
    {
      amountMinor: remainder.minor,
      fromX: stages[2].x + stages[2].width,
      toX: stages[3].x,
      y: yAt(remainder.minor),
    },
  ];

  return {
    state: "ready",
    currency: coverage.currency,
    maximumMinor: max,
    stages,
    connectors,
  };
}

/** Returns the stage under a normalized pointer, using the shared projection. */
export function hitTestFundingWaterfall(
  projection: FundingWaterfallProjection,
  x: number,
  y: number,
): FundingWaterfallStageId | null {
  if (projection.state !== "ready" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return (
    projection.stages.find(
      (stage) =>
        stage.amountMinor > 0n &&
        x >= stage.x &&
        x <= stage.x + stage.width &&
        y >= stage.y &&
        y <= stage.y + stage.height,
    )?.id ?? null
  );
}
