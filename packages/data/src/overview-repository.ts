import {
  createMoney,
  createPayPeriodBudget,
  createSyntheticPayPeriodFixture,
  toPayPeriodOverviewDto,
  type PayPeriodOverviewDto,
} from "../../domain/src/index.ts";
import {
  type ReadSnapshotOptions,
  type ReadonlySnapshotRepository,
  type VersionedSnapshot,
  waitForAbortableMicrotask,
} from "./snapshot.ts";

/** Explicit provenance so no consuming surface can mistake this for account data. */
export interface SyntheticProvenance {
  readonly kind: "synthetic";
  readonly freshness: "not-observed";
  readonly label: "Synthetic Wave 1 fixtures";
}

export const syntheticProvenance: SyntheticProvenance = {
  kind: "synthetic",
  freshness: "not-observed",
  label: "Synthetic Wave 1 fixtures",
};

export interface OverviewSnapshotData {
  readonly payPeriods: readonly PayPeriodOverviewDto[];
}

export type OverviewSnapshot = VersionedSnapshot<
  OverviewSnapshotData,
  SyntheticProvenance
>;

export type OverviewSnapshotRepository = ReadonlySnapshotRepository<
  OverviewSnapshotData,
  SyntheticProvenance
>;

/**
 * Creates both independently invented pay periods used by the Wave 1 preview.
 * These values live in the data layer so UI code has no fixture construction.
 */
export function createSyntheticOverviewPeriods(): readonly PayPeriodOverviewDto[] {
  return [
    toPayPeriodOverviewDto(createSyntheticPayPeriodFixture()),
    toPayPeriodOverviewDto(
      createPayPeriodBudget({
        period: { startsOn: "2026-01-19", endsOn: "2026-02-01" },
        availableFunds: createMoney("USD", 420_000n),
        allocations: [
          {
            id: "reserved-obligations",
            label: "Reserved obligations",
            kind: "reserved",
            amount: createMoney("USD", 208_000n),
          },
          {
            id: "savings",
            label: "Savings",
            kind: "savings",
            amount: createMoney("USD", 52_000n),
          },
          {
            id: "flexible-spending",
            label: "Flexible spending",
            kind: "spendable",
            amount: createMoney("USD", 160_000n),
          },
        ],
      }),
    ),
  ];
}

/** Compatibility fixture export for Wave 1 consumers pending async migration. */
export const syntheticOverviewPeriods = createSyntheticOverviewPeriods();

/**
 * Creates an asynchronous, read-only repository backed only by the checked-in
 * domain fixture. It performs no authentication, persistence, network I/O, or
 * account access. A fresh DTO clone is returned for every read.
 */
export function createSyntheticOverviewRepository(): OverviewSnapshotRepository {
  const fixtures = createSyntheticOverviewPeriods();

  return {
    async readSnapshot(options?: ReadSnapshotOptions): Promise<OverviewSnapshot> {
      await waitForAbortableMicrotask(options?.signal);

      return {
        streamId: "synthetic-overview",
        version: 1,
        observedAt: null,
        provenance: { ...syntheticProvenance },
        data: { payPeriods: fixtures.map(clonePayPeriod) },
      };
    },
  };
}

function clonePayPeriod(period: PayPeriodOverviewDto): PayPeriodOverviewDto {
  return {
    period: { ...period.period },
    availableFunds: { ...period.availableFunds },
    reserved: { ...period.reserved },
    savings: { ...period.savings },
    safeToSpend: { ...period.safeToSpend },
    allocations: period.allocations.map((allocation) => ({
      ...allocation,
      amount: { ...allocation.amount },
    })),
  };
}
