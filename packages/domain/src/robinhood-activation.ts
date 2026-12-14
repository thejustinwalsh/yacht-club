import { moneyFromDto, type MoneyDto } from "./money.ts";
import {
  projectRemainingInvestmentLots,
  type InvestmentSaleAllocationDto,
} from "./investment-dispositions.ts";
import type { FixedQuantityDto, InvestmentLotDto } from "./investment-rules.ts";
import {
  ROBINHOOD_ACTIVITY_MAX_BYTES,
  type RobinhoodActivityPreview,
  type RobinhoodActivityRow,
} from "./robinhood-activity.ts";

const MAX_ITEMS = 10_000;
const MAX_CONTEXT_ITEMS = 100_000;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

export interface RobinhoodActivationReview {
  readonly householdId: string;
  readonly reportId: string;
  readonly requestId: string;
  readonly assetMappings: readonly { readonly instrument: string; readonly assetId: string }[];
  readonly ignoredRows: readonly number[];
  readonly matchedRows?: readonly {
    readonly row: number;
    readonly reportId: string;
    readonly sourceRow: number;
  }[];
  readonly distinctRows?: readonly number[];
  readonly sales: readonly {
    readonly row: number;
    readonly allocations: readonly ReviewAllocation[];
  }[];
  readonly confirmAcquisitionBasis: true;
}

export interface RobinhoodActivationContext {
  readonly events: readonly {
    readonly reportId: string;
    readonly row: number;
    readonly activity: RobinhoodActivityRow;
    readonly assetId: string | null;
  }[];
  readonly lots: readonly InvestmentLotDto[];
  readonly allocations: readonly InvestmentSaleAllocationDto[];
}

type ReviewAllocation =
  | {
      readonly purchaseRow: number;
      readonly quantity: FixedQuantityDto;
      readonly allocatedCostBasis: MoneyDto;
    }
  | {
      readonly existingLotId: string;
      readonly quantity: FixedQuantityDto;
      readonly allocatedCostBasis: MoneyDto;
    };

export interface RobinhoodActivationResult {
  readonly lots: readonly InvestmentLotDto[];
  readonly allocations: readonly InvestmentSaleAllocationDto[];
}

export class InvalidRobinhoodActivationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidRobinhoodActivationError";
  }
}

/** Strict parser for the bounded, explicit human review required to activate an import. */
export function parseRobinhoodActivationReview(value: unknown): RobinhoodActivationReview {
  const root = record(value, "review");
  keysWithOptional(
    root,
    [
      "householdId",
      "reportId",
      "requestId",
      "assetMappings",
      "ignoredRows",
      "sales",
      "confirmAcquisitionBasis",
    ],
    ["matchedRows", "distinctRows"],
    "review",
  );
  if (root.confirmAcquisitionBasis !== true)
    fail("Acquisition basis must be explicitly confirmed.");
  const assetMappings = array(root.assetMappings, "assetMappings").map((entry, i) => {
    const item = record(entry, `assetMappings[${i}]`);
    keys(item, ["instrument", "assetId"], `assetMappings[${i}]`);
    return {
      instrument: text(item.instrument, `assetMappings[${i}].instrument`, 256),
      assetId: identifier(item.assetId, `assetMappings[${i}].assetId`),
    };
  });
  const ignoredRows = array(root.ignoredRows, "ignoredRows").map((row, i) =>
    positiveRow(row, `ignoredRows[${i}]`),
  );
  const matchedRows = !Object.hasOwn(root, "matchedRows")
    ? undefined
    : array(root.matchedRows, "matchedRows").map((entry, i) => {
        const item = record(entry, `matchedRows[${i}]`);
        keys(item, ["row", "reportId", "sourceRow"], `matchedRows[${i}]`);
        return {
          row: positiveRow(item.row, `matchedRows[${i}].row`),
          reportId: identifier(item.reportId, `matchedRows[${i}].reportId`),
          sourceRow: positiveRow(item.sourceRow, `matchedRows[${i}].sourceRow`),
        };
      });
  const distinctRows = !Object.hasOwn(root, "distinctRows")
    ? undefined
    : array(root.distinctRows, "distinctRows").map((row, i) =>
        positiveRow(row, `distinctRows[${i}]`),
      );
  const sales = array(root.sales, "sales").map((entry, i) => {
    const item = record(entry, `sales[${i}]`);
    keys(item, ["row", "allocations"], `sales[${i}]`);
    const allocations = array(item.allocations, `sales[${i}].allocations`).map((allocation, j) => {
      const part = record(allocation, `sales[${i}].allocations[${j}]`);
      const targetKeys = Object.hasOwn(part, "purchaseRow")
        ? ["purchaseRow", "quantity", "allocatedCostBasis"]
        : ["existingLotId", "quantity", "allocatedCostBasis"];
      keys(part, targetKeys, `sales[${i}].allocations[${j}]`);
      const target = Object.hasOwn(part, "purchaseRow")
        ? { purchaseRow: positiveRow(part.purchaseRow, "purchaseRow") }
        : { existingLotId: identifier(part.existingLotId, "existingLotId") };
      return {
        ...target,
        quantity: quantity(part.quantity),
        allocatedCostBasis: money(part.allocatedCostBasis),
      };
    });
    return { row: positiveRow(item.row, `sales[${i}].row`), allocations };
  });
  const totalAllocations = sales.reduce((sum, sale) => sum + sale.allocations.length, 0);
  if (totalAllocations > MAX_ITEMS) fail("Total sale allocations exceed the 10,000 item limit.");
  unique(
    assetMappings.map((item) => item.instrument),
    "Instrument mappings must be unique.",
  );
  unique(ignoredRows, "Ignored rows must be unique.");
  if (matchedRows) {
    unique(
      matchedRows.map((item) => item.row),
      "Matched source rows must be unique.",
    );
    unique(
      matchedRows.map((item) => `${item.reportId}\u0000${item.sourceRow}`),
      "A prior source event can only be matched once.",
    );
  }
  if (distinctRows) unique(distinctRows, "Distinct source rows must be unique.");
  unique(
    sales.map((sale) => sale.row),
    "Sale reviews must be unique.",
  );
  return {
    householdId: identifier(root.householdId, "householdId"),
    reportId: identifier(root.reportId, "reportId"),
    requestId: identifier(root.requestId, "requestId"),
    assetMappings,
    ignoredRows,
    sales,
    confirmAcquisitionBasis: true,
    ...(matchedRows === undefined ? {} : { matchedRows }),
    ...(distinctRows === undefined ? {} : { distinctRows }),
  };
}

/** Stable semantic key that ignores CSV headers, column order, and raw cell formatting. */
export function robinhoodActivityKey(row: RobinhoodActivityRow): string {
  return JSON.stringify([
    row.activityOn,
    row.processOn,
    row.settleOn,
    row.instrument.trim(),
    row.description.trim(),
    row.code.trim().toUpperCase(),
    row.kind,
    row.quantity === null ? null : canonicalDecimal(row.quantity),
    row.price === null ? null : canonicalDecimal(row.price),
    row.amount === null ? null : [row.amount.currency, BigInt(row.amount.minor).toString()],
  ]);
}

/** Builds new immutable facts after explicit reconciliation; it never matches lots automatically. */
export function buildRobinhoodActivation(input: {
  readonly reportId: string;
  readonly preview: RobinhoodActivityPreview;
  readonly review: RobinhoodActivationReview;
  readonly context?: RobinhoodActivationContext;
}): RobinhoodActivationResult {
  try {
    const reportId = identifier(input.reportId, "reportId");
    if (
      !input.preview ||
      !Array.isArray(input.preview.rows) ||
      !Array.isArray(input.preview.issues)
    )
      fail("Activity preview is invalid.");
    const { preview } = input;
    const review = parseRobinhoodActivationReview(input.review);
    const context = input.context;
    if (review.reportId !== reportId || review.confirmAcquisitionBasis !== true)
      fail("Review does not confirm this report and acquisition basis.");
    if (
      preview.rows.length > MAX_ITEMS ||
      preview.issues.length > MAX_ITEMS ||
      !Number.isSafeInteger(preview.rowCount) ||
      preview.rowCount < 0 ||
      preview.rowCount > MAX_ITEMS
    )
      fail("Activity preview exceeds supported bounds.");
    if (
      context &&
      (!Array.isArray(context.events) ||
        context.events.length > MAX_ITEMS ||
        !Array.isArray(context.lots) ||
        context.lots.length > MAX_CONTEXT_ITEMS ||
        !Array.isArray(context.allocations) ||
        context.allocations.length > MAX_CONTEXT_ITEMS)
    )
      fail("Committed activity context exceeds supported bounds.");
    const priorLots = context?.lots ?? [];
    const priorAllocations = context?.allocations ?? [];
    projectRemainingInvestmentLots({ lots: priorLots, allocations: priorAllocations });
    const priorEvents = new Map<string, RobinhoodActivationContext["events"][number]>();
    const eventsByKey = new Map<string, RobinhoodActivationContext["events"][number][]>();
    for (const event of context?.events ?? []) {
      if (!event || !event.activity || event.activity.row !== event.row)
        fail("Committed event context is malformed.");
      identifier(event.reportId, "context reportId");
      positiveRow(event.row, "context source row");
      if (event.assetId !== null) identifier(event.assetId, "context assetId");
      const eventId = sourceEventId(event.reportId, event.row);
      if (priorEvents.has(eventId)) fail("Committed event identities must be unique.");
      if (
        (event.activity.kind === "buy" || event.activity.kind === "sell") &&
        event.assetId === null
      )
        fail("Committed Buy and Sell events require an asset mapping.");
      priorEvents.set(eventId, event);
      const key = robinhoodActivityKey(event.activity);
      eventsByKey.set(key, [...(eventsByKey.get(key) ?? []), event]);
    }
    const rows = new Map<number, RobinhoodActivityRow>();
    for (const row of preview.rows) {
      if (!row) fail("Activity preview contains an invalid source row.");
      positiveRow(row.row, "source row");
      if (rows.has(row.row)) fail("Activity preview contains an invalid or duplicate source row.");
      rows.set(row.row, row);
    }
    const ignored = new Set(review.ignoredRows);
    const matchedByRow = new Map((review.matchedRows ?? []).map((match) => [match.row, match]));
    const distinct = new Set(review.distinctRows ?? []);
    if ([...matchedByRow.keys()].some((row) => distinct.has(row) || ignored.has(row)))
      fail("A source row cannot be matched, distinct, and ignored at the same time.");
    const usedPriorEvents = new Set<string>();
    const matchedEventsByRow = new Map<number, RobinhoodActivationContext["events"][number]>();
    for (const row of rows.values()) {
      const key = robinhoodActivityKey(row);
      const candidates = eventsByKey.get(key) ?? [];
      const match = matchedByRow.get(row.row);
      if (candidates.length === 0) {
        if (match || distinct.has(row.row))
          fail("Match or distinct confirmation references a non-overlapping source row.");
        continue;
      }
      if (!match && !distinct.has(row.row))
        fail(
          "A source event matching committed activity must be matched or explicitly marked distinct.",
        );
      if (match) {
        const eventId = sourceEventId(match.reportId, match.sourceRow);
        const event = priorEvents.get(eventId);
        if (!event || event.reportId === reportId || robinhoodActivityKey(event.activity) !== key)
          fail("Matched source row must reference an exact committed event in another report.");
        if (usedPriorEvents.has(eventId))
          fail("A committed event can be matched only once per report.");
        usedPriorEvents.add(eventId);
        matchedEventsByRow.set(row.row, event);
      }
    }
    for (const row of matchedByRow.keys())
      if (!rows.has(row)) fail("A match references an unknown source row.");
    for (const row of distinct)
      if (!rows.has(row)) fail("A distinct confirmation references an unknown source row.");
    const reviewableUnknown = new Set<number>();
    for (const issue of preview.issues) {
      if (!issue) fail("Activity preview contains a malformed issue.");
      positiveRow(issue.row, "issue source row");
      const source = rows.get(issue.row);
      if (!source || source.kind !== "needs-review")
        fail("Malformed or structural source issues block activation.");
      reviewableUnknown.add(issue.row);
    }
    for (const row of rows.values())
      if (row.kind === "needs-review" && !reviewableUnknown.has(row.row))
        fail("Unrecognized activity is missing its source issue.");
    for (const row of ignored) {
      const source = rows.get(row);
      if (
        !source ||
        source.kind !== "needs-review" ||
        !reviewableUnknown.has(row) ||
        matchedEventsByRow.has(row)
      )
        fail("Only a present unknown-event row with a matching issue may be explicitly ignored.");
    }
    for (const row of reviewableUnknown)
      if (!ignored.has(row) && !matchedEventsByRow.has(row))
        fail("Every unknown event must be explicitly acknowledged as ignored.");
    const mapping = new Map(review.assetMappings.map((item) => [item.instrument, item.assetId]));
    const tradeRows = [...rows.values()].filter((row) => row.kind === "buy" || row.kind === "sell");
    for (const row of tradeRows) {
      if (!row.instrument.trim() || !mapping.has(row.instrument))
        fail("Every Buy and Sell row requires an explicit instrument mapping.");
    }
    for (const instrument of mapping.keys())
      if (!tradeRows.some((row) => row.instrument === instrument))
        fail("An asset mapping references an unknown instrument.");
    for (const row of tradeRows) {
      const matched = matchedEventsByRow.get(row.row);
      if (matched && matched.assetId !== mapping.get(row.instrument))
        fail("A matched financial event must retain its committed asset mapping.");
    }
    const buys = tradeRows.filter((row) => row.kind === "buy");
    const sells = tradeRows.filter((row) => row.kind === "sell");
    const newBuys = buys.filter((row) => !matchedEventsByRow.has(row.row));
    const hasCommittedState =
      priorEvents.size > 0 || priorLots.length > 0 || priorAllocations.length > 0;
    if (!newBuys.length && !hasCommittedState) fail("At least one Buy row is required.");
    const saleReviews = new Map(review.sales.map((sale) => [sale.row, sale]));
    const newSells = sells.filter((row) => !matchedEventsByRow.has(row.row));
    if (saleReviews.size !== newSells.length || newSells.some((row) => !saleReviews.has(row.row)))
      fail("Every Sell row must have exactly one explicit allocation review.");
    for (const sale of review.sales)
      if (!newSells.some((row) => row.row === sale.row))
        fail("A sale review references an unknown or non-Sell row.");
    const lots: InvestmentLotDto[] = newBuys.map((row) => {
      if (
        !row.quantity ||
        !row.amount ||
        BigInt(row.quantity.atoms) <= 0n ||
        BigInt(row.amount.minor) >= 0n
      )
        fail("Buy row must have a positive quantity and negative USD debit.");
      return {
        id: `${reportId}:row:${row.row}`,
        assetId: mapping.get(row.instrument)!,
        acquiredOn: row.activityOn,
        quantity: row.quantity,
        costBasis: { currency: row.amount.currency, minor: (-BigInt(row.amount.minor)).toString() },
      };
    });
    const lotById = new Map(priorLots.map((lot) => [lot.id, lot]));
    const lotIdByPurchaseRow = new Map<number, string>();
    for (const row of buys) {
      const matched = matchedEventsByRow.get(row.row);
      const lotId = matched
        ? `${matched.reportId}:row:${matched.row}`
        : `${reportId}:row:${row.row}`;
      const lot = matched ? lotById.get(lotId) : lots.find((item) => item.id === lotId);
      if (matched && (!lot || lot.assetId !== mapping.get(row.instrument)))
        fail("Matched Buy does not resolve to its committed acquisition lot.");
      lotIdByPurchaseRow.set(row.row, lotId);
    }
    const buyByRow = new Map(buys.map((row) => [row.row, row]));
    const allocations: InvestmentSaleAllocationDto[] = [];
    for (const saleRow of newSells) {
      if (!saleRow.quantity || BigInt(saleRow.quantity.atoms) <= 0n)
        fail("Sell row requires a positive exact quantity.");
      const sale = saleReviews.get(saleRow.row)!;
      if (!sale.allocations.length) fail("Every Sell row must be fully allocated.");
      const seenLots = new Set<string>();
      for (const part of sale.allocations) {
        let lotId: string;
        let acquiredOn: string;
        let assetId: string;
        let allocationTargetId: string;
        if ("purchaseRow" in part) {
          const buy = buyByRow.get(part.purchaseRow);
          lotId = lotIdByPurchaseRow.get(part.purchaseRow) ?? "";
          allocationTargetId = part.purchaseRow.toString();
          if (
            !buy ||
            !lotId ||
            buy.activityOn > saleRow.activityOn ||
            buy.instrument !== saleRow.instrument
          )
            fail("Sale allocation must reference an eligible earlier Buy of the same instrument.");
          acquiredOn = buy.activityOn;
          assetId = mapping.get(buy.instrument) ?? "";
        } else {
          lotId = part.existingLotId;
          allocationTargetId = part.existingLotId;
          const lot = lotById.get(lotId);
          if (!lot) fail("Sale allocation references an unknown committed lot.");
          acquiredOn = lot.acquiredOn;
          assetId = lot.assetId;
          if (acquiredOn > saleRow.activityOn) fail("Sale date precedes lot acquisition.");
        }
        if (!assetId || assetId !== mapping.get(saleRow.instrument))
          fail("Sale allocation must use the same mapped asset as the sale.");
        if (seenLots.has(lotId)) fail("A sale cannot allocate twice to the same lot.");
        seenLots.add(lotId);
        allocations.push({
          id: `${reportId}:sale:${saleRow.row}:lot:${allocationTargetId}`,
          lotId,
          soldOn: saleRow.activityOn,
          quantity: part.quantity,
          allocatedCostBasis: part.allocatedCostBasis,
        });
      }
      if (
        !equalQuantity(
          saleRow.quantity,
          sale.allocations.map((part) => part.quantity),
        )
      )
        fail("Sale allocations must exactly equal the Sell quantity.");
    }
    projectRemainingInvestmentLots({
      lots: [...priorLots, ...lots],
      allocations: [...priorAllocations, ...allocations],
    });
    return { lots, allocations };
  } catch (error) {
    if (error instanceof InvalidRobinhoodActivationError) throw error;
    fail("Activity preview or reviewed lot allocations are invalid.");
  }
}

function equalQuantity(target: FixedQuantityDto, values: readonly FixedQuantityDto[]): boolean {
  const scale = Math.max(target.scale, ...values.map((item) => item.scale));
  const total = values.reduce(
    (sum, item) => sum + BigInt(item.atoms) * 10n ** BigInt(scale - item.scale),
    0n,
  );
  return total === BigInt(target.atoms) * 10n ** BigInt(scale - target.scale);
}
function canonicalDecimal(
  value: Readonly<{ atoms: string; scale: number }>,
): readonly [string, number] {
  if (
    !/^-?(?:0|[1-9]\d*)$/.test(value.atoms) ||
    !Number.isSafeInteger(value.scale) ||
    value.scale < 0 ||
    value.scale > 18
  )
    fail("Source decimal is outside domain bounds.");
  let atoms = BigInt(value.atoms);
  let scale = value.scale;
  while (scale > 0 && atoms % 10n === 0n) {
    atoms /= 10n;
    scale--;
  }
  return [atoms.toString(), scale];
}
function sourceEventId(reportId: string, row: number): string {
  return JSON.stringify([reportId, row]);
}
function quantity(value: unknown): FixedQuantityDto {
  const item = record(value, "quantity");
  keys(item, ["atoms", "scale"], "quantity");
  if (
    typeof item.atoms !== "string" ||
    item.atoms.length > 128 ||
    !/^(?:0|[1-9]\d*)$/.test(item.atoms) ||
    BigInt(item.atoms) <= 0n ||
    typeof item.scale !== "number" ||
    !Number.isSafeInteger(item.scale) ||
    item.scale < 0 ||
    item.scale > 18
  )
    fail("Quantity is outside domain bounds.");
  return { atoms: item.atoms, scale: item.scale };
}
function money(value: unknown): MoneyDto {
  const item = record(value, "money");
  keys(item, ["currency", "minor"], "money");
  if (
    typeof item.minor !== "string" ||
    item.minor.length > 30 ||
    !/^(?:0|[1-9]\d*)$/.test(item.minor) ||
    !item.currency ||
    typeof item.currency !== "string"
  )
    fail("Money is outside domain bounds.");
  const parsed = { currency: item.currency, minor: item.minor };
  moneyFromDto(parsed);
  return parsed;
}
function record(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) fail(`${label} must be an object.`);
  return value;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, expected: readonly string[], label: string): void {
  if (
    Object.keys(value).length !== expected.length ||
    Object.keys(value).some((key) => !expected.includes(key))
  )
    fail(`${label} has unknown or missing keys.`);
}
function keysWithOptional(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  label: string,
): void {
  if (
    required.some((key) => !Object.hasOwn(value, key)) ||
    Object.keys(value).some((key) => !required.includes(key) && !optional.includes(key))
  )
    fail(`${label} has unknown or missing keys.`);
}
function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || value.length > MAX_ITEMS) fail(`${label} must be a bounded array.`);
  return value;
}
function identifier(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length > 128 || !ID.test(value))
    fail(`${label} must be a bounded identifier.`);
  return value;
}
function text(value: unknown, label: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    fail(`${label} must be non-empty bounded text.`);
  return value;
}
function positiveRow(value: unknown, label: string): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > ROBINHOOD_ACTIVITY_MAX_BYTES + 1
  )
    fail(`${label} is outside physical CSV line bounds.`);
  return value;
}
function unique<T>(items: readonly T[], message: string): void {
  if (new Set(items).size !== items.length) fail(message);
}
function fail(message: string): never {
  throw new InvalidRobinhoodActivationError(message);
}
