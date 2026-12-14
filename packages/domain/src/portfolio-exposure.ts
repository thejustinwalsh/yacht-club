import { moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";

const MAX_ROWS = 4096;

export type PortfolioExposureUnavailableReason =
  | "missing-price"
  | "stale-price"
  | "currency-mismatch";

export interface PortfolioExposureRow {
  readonly lotId: string;
  readonly assetId: string;
  readonly currency: string;
  readonly value: MoneyDto | null;
  readonly unavailableReason: PortfolioExposureUnavailableReason | null;
}

export interface PortfolioExposureInput {
  readonly currency: string;
  readonly rows: readonly PortfolioExposureRow[];
}

export interface PortfolioExposure {
  readonly currency: string;
  readonly totalPricedValue: MoneyDto | null;
  readonly positions: readonly {
    readonly assetId: string;
    readonly lotIds: readonly string[];
    readonly value: MoneyDto;
    readonly shareBps: number | null;
  }[];
  readonly unavailableLots: readonly {
    readonly lotId: string;
    readonly assetId: string;
    readonly reason: PortfolioExposureUnavailableReason;
  }[];
  readonly otherCurrencyLotCount: number;
}

export interface PortfolioExposureGroup {
  readonly id: string;
  readonly label: string;
  readonly assetIds: readonly string[];
  readonly lotIds: readonly string[];
  readonly value: MoneyDto;
  readonly shareBps: number | null;
}

/** Projects priced lots into exact, single-currency asset exposure. */
export function calculatePortfolioExposure(input: PortfolioExposureInput): PortfolioExposure {
  assertCurrency(input.currency, "currency");
  if (!Array.isArray(input.rows) || input.rows.length > MAX_ROWS) {
    throw new RangeError(`Portfolio exposure accepts at most ${MAX_ROWS} rows.`);
  }

  const seenLots = new Set<string>();
  const assets = new Map<string, { minor: bigint; lotIds: string[] }>();
  const unavailableLots: PortfolioExposure["unavailableLots"][number][] = [];
  let otherCurrencyLotCount = 0;
  let knownCount = 0;
  let total = 0n;

  for (const row of input.rows) {
    if (!row || !nonEmpty(row.lotId) || !nonEmpty(row.assetId)) {
      throw new TypeError("Each lot requires non-empty lotId and assetId values.");
    }
    assertCurrency(row.currency, `lot ${row.lotId} currency`);
    if (seenLots.has(row.lotId)) throw new TypeError(`Duplicate lot ID: ${row.lotId}.`);
    seenLots.add(row.lotId);

    if (row.value === null) {
      if (!isReason(row.unavailableReason)) {
        throw new TypeError(`Lot ${row.lotId} requires an unavailable reason.`);
      }
      if (row.currency === input.currency) {
        unavailableLots.push({
          lotId: row.lotId,
          assetId: row.assetId,
          reason: row.unavailableReason,
        });
      } else {
        otherCurrencyLotCount += 1;
      }
      continue;
    }

    if (row.unavailableReason !== null) {
      throw new TypeError(`Priced lot ${row.lotId} cannot have an unavailable reason.`);
    }
    const money = moneyFromDto(row.value);
    if (money.currency !== row.currency) {
      throw new TypeError(`Lot ${row.lotId} value currency must match its row currency.`);
    }
    if (money.minor < 0n) throw new RangeError(`Lot ${row.lotId} value cannot be negative.`);

    if (row.currency !== input.currency) {
      otherCurrencyLotCount += 1;
      continue;
    }
    knownCount += 1;
    total += money.minor;
    const position = assets.get(row.assetId) ?? { minor: 0n, lotIds: [] };
    position.minor += money.minor;
    position.lotIds.push(row.lotId);
    assets.set(row.assetId, position);
  }

  const ordered = [...assets.entries()].sort(([assetIdA, a], [assetIdB, b]) =>
    a.minor === b.minor ? assetIdA.localeCompare(assetIdB) : a.minor > b.minor ? -1 : 1,
  );
  const shares = total > 0n ? allocateShares(ordered, total) : null;
  return {
    currency: input.currency,
    totalPricedValue:
      knownCount === 0 ? null : moneyToDto({ currency: input.currency, minor: total }),
    positions: ordered.map(([assetId, position], index) => ({
      assetId,
      lotIds: position.lotIds,
      value: moneyToDto({ currency: input.currency, minor: position.minor }),
      shareBps: shares?.[index] ?? null,
    })),
    unavailableLots,
    otherCurrencyLotCount,
  };
}

/** Bounds chart/legend slices while preserving the exact priced subtotal. */
export function createPortfolioExposureGroups(
  snapshot: PortfolioExposure,
  maxGroups = 6,
): readonly PortfolioExposureGroup[] {
  if (!Number.isInteger(maxGroups) || maxGroups < 2 || maxGroups > 12) {
    throw new RangeError("maxGroups must be an integer from 2 through 12.");
  }
  if (snapshot.positions.length <= maxGroups) {
    return snapshot.positions.map((position) => ({
      id: `asset:${position.assetId}`,
      label: position.assetId,
      assetIds: [position.assetId],
      lotIds: [...position.lotIds],
      value: { ...position.value },
      shareBps: position.shareBps,
    }));
  }

  const visible = snapshot.positions.slice(0, maxGroups - 1);
  const remaining = snapshot.positions.slice(maxGroups - 1);
  const valueMinor = remaining.reduce(
    (sum, position) => sum + moneyFromDto(position.value).minor,
    0n,
  );
  const shareBps = remaining.every((position) => position.shareBps !== null)
    ? remaining.reduce((sum, position) => sum + (position.shareBps ?? 0), 0)
    : null;
  return [
    ...visible.map((position) => ({
      id: `asset:${position.assetId}`,
      label: position.assetId,
      assetIds: [position.assetId],
      lotIds: [...position.lotIds],
      value: { ...position.value },
      shareBps: position.shareBps,
    })),
    {
      id: "other",
      label: "Other holdings",
      assetIds: remaining.flatMap((position) => [position.assetId]),
      lotIds: remaining.flatMap((position) => [...position.lotIds]),
      value: moneyToDto({ currency: snapshot.currency, minor: valueMinor }),
      shareBps,
    },
  ];
}

function allocateShares(
  positions: readonly (readonly [string, { readonly minor: bigint }])[],
  total: bigint,
): number[] {
  const allocations = positions.map(([assetId, position], index) => {
    const numerator = position.minor * 10_000n;
    return {
      assetId,
      index,
      share: Number(numerator / total),
      remainder: numerator % total,
    };
  });
  let left = 10_000 - allocations.reduce((sum, item) => sum + item.share, 0);
  const remainderOrder = [...allocations].sort((a, b) =>
    a.remainder === b.remainder
      ? a.assetId.localeCompare(b.assetId)
      : a.remainder > b.remainder
        ? -1
        : 1,
  );
  for (let index = 0; index < left; index += 1) remainderOrder[index].share += 1;
  return allocations.map((item) => item.share);
}

function assertCurrency(value: string, label: string): void {
  if (typeof value !== "string" || !/^[A-Z]{3}$/.test(value)) {
    throw new TypeError(`${label} must be a three-letter uppercase currency code.`);
  }
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isReason(value: unknown): value is PortfolioExposureUnavailableReason {
  return value === "missing-price" || value === "stale-price" || value === "currency-mismatch";
}
