/**
 * Declarative layout inputs for a stable wide-screen composition. Geometry is
 * computed at snapshot boundaries only; CSS still owns the rendered grid and
 * semantic DOM order. Mobile deliberately bypasses packing.
 */
export type LayoutProfileName = "desktop" | "tablet" | "mobile";

export type LayoutFootprint = Readonly<{
  id: string;
  minColumns: number;
  preferredColumns: number;
  rows: number;
}>;

export type LayoutPlacement = Readonly<{
  id: string;
  column: number;
  row: number;
  columns: number;
  rows: number;
}>;

export type LayoutProfile = Readonly<{
  name: LayoutProfileName;
  columns: number;
  packing: "max-rects" | "stream";
  touchFirst: boolean;
  allowedPlacementAreas: readonly string[];
  masks: readonly string[];
}>;

export const layoutProfiles: Readonly<Record<LayoutProfileName, LayoutProfile>> = {
  desktop: {
    name: "desktop",
    columns: 12,
    packing: "max-rects",
    touchFirst: false,
    allowedPlacementAreas: ["overview", "supporting"],
    masks: ["hero-adjacency", "dominant-chart"],
  },
  tablet: {
    name: "tablet",
    columns: 6,
    packing: "max-rects",
    touchFirst: true,
    allowedPlacementAreas: ["overview", "supporting", "split-view"],
    masks: ["hero-adjacency", "dominant-chart", "touch-safe-actions"],
  },
  mobile: {
    name: "mobile",
    columns: 1,
    packing: "stream",
    touchFirst: true,
    allowedPlacementAreas: ["stream"],
    masks: ["single-full-width"],
  },
};

export function resolveLayoutProfile(input: { inlineSize: number }): LayoutProfile {
  if (input.inlineSize <= 640) return layoutProfiles.mobile;
  if (input.inlineSize <= 896) return layoutProfiles.tablet;
  return layoutProfiles.desktop;
}

type FreeRect = { column: number; row: number; columns: number; rows: number };

/**
 * Deterministic, no-rotation MaxRects packing. Items retain their supplied
 * order so visual placement follows the semantic DOM reading order. Callers
 * run this only at a composition snapshot boundary, never per animation frame.
 */
export function packMaxRects(
  footprints: readonly LayoutFootprint[],
  columns: number,
): readonly LayoutPlacement[] {
  if (!Number.isInteger(columns) || columns < 1)
    throw new Error("Layout columns must be positive.");
  const totalRows = footprints.reduce((sum, item) => {
    if (!Number.isInteger(item.rows) || item.rows < 1)
      throw new Error(`Layout item ${item.id} needs a positive integer row span.`);
    if (!Number.isInteger(item.minColumns) || item.minColumns < 1)
      throw new Error(`Layout item ${item.id} needs a positive integer minimum width.`);
    if (!Number.isInteger(item.preferredColumns) || item.preferredColumns < 1)
      throw new Error(`Layout item ${item.id} needs a positive integer preferred width.`);
    return sum + item.rows;
  }, 0);
  const free: FreeRect[] = [{ column: 0, row: 0, columns, rows: totalRows }];
  const placements: LayoutPlacement[] = [];

  for (const item of footprints) {
    const width = Math.min(columns, Math.max(item.minColumns, item.preferredColumns));
    const previous = placements.at(-1);
    const candidate = free
      .flatMap((rect) => orderedPositions(rect, previous))
      .filter(
        ({ rect, column, row }) =>
          width <= rect.column + rect.columns - column && item.rows <= rect.row + rect.rows - row,
      )
      .sort((a, b) => {
        // Prefer the earliest viable row and column first. Best-short-side
        // scoring alone can skip an open peer slot to save a few cells, which
        // creates visible holes and breaks the intended bento composition.
        const positionOrder = a.row - b.row || a.column - b.column;
        if (positionOrder) return positionOrder;
        const aColumns = a.rect.column + a.rect.columns - a.column - width;
        const bColumns = b.rect.column + b.rect.columns - b.column - width;
        const aRows = a.rect.row + a.rect.rows - a.row - item.rows;
        const bRows = b.rect.row + b.rect.rows - b.row - item.rows;
        const aShort = Math.min(aColumns, aRows);
        const bShort = Math.min(bColumns, bRows);
        const aLong = Math.max(aColumns, aRows);
        const bLong = Math.max(bColumns, bRows);
        return aShort - bShort || aLong - bLong || a.row - b.row || a.column - b.column;
      })[0];
    if (!candidate) throw new Error(`No placement area can fit layout item ${item.id}.`);
    placements.push({
      id: item.id,
      column: candidate.column,
      row: candidate.row,
      columns: width,
      rows: item.rows,
    });
    const right = candidate.column + width;
    const bottom = candidate.row + item.rows;
    const nextFree: FreeRect[] = [];
    for (const rect of free) {
      const intersects =
        candidate.column < rect.column + rect.columns &&
        right > rect.column &&
        candidate.row < rect.row + rect.rows &&
        bottom > rect.row;
      if (!intersects) {
        nextFree.push(rect);
        continue;
      }
      if (candidate.column > rect.column)
        nextFree.push({ ...rect, columns: candidate.column - rect.column });
      if (right < rect.column + rect.columns)
        nextFree.push({
          ...rect,
          column: right,
          columns: rect.column + rect.columns - right,
        });
      if (candidate.row > rect.row) nextFree.push({ ...rect, rows: candidate.row - rect.row });
      if (bottom < rect.row + rect.rows)
        nextFree.push({
          ...rect,
          row: bottom,
          rows: rect.row + rect.rows - bottom,
        });
    }
    // MaxRects keeps overlapping candidate rectangles; remove only rectangles
    // fully contained by another free region so every usable pocket remains.
    free.splice(
      0,
      free.length,
      ...nextFree.filter(
        (rect, index) =>
          !nextFree.some(
            (other, otherIndex) =>
              otherIndex !== index &&
              rect.column >= other.column &&
              rect.row >= other.row &&
              rect.column + rect.columns <= other.column + other.columns &&
              rect.row + rect.rows <= other.row + other.rows,
          ),
      ),
    );
  }
  return placements;
}

function orderedPositions(rect: FreeRect, previous?: LayoutPlacement) {
  if (!previous) return [{ rect, column: rect.column, row: rect.row }];
  const previousEnd = previous.column + previous.columns;
  const positions: Array<{ rect: FreeRect; column: number; row: number }> = [];
  if (rect.row > previous.row) positions.push({ rect, column: rect.column, row: rect.row });
  if (rect.row === previous.row)
    positions.push({ rect, column: Math.max(rect.column, previousEnd), row: rect.row });
  if (rect.row < previous.row && previous.row < rect.row + rect.rows)
    positions.push({ rect, column: Math.max(rect.column, previousEnd), row: previous.row });
  const nextRow = Math.max(rect.row, previous.row + 1);
  if (nextRow < rect.row + rect.rows) positions.push({ rect, column: rect.column, row: nextRow });
  return positions;
}

export type ResponsiveBentoFootprint = Readonly<{
  id: string;
  span: number;
  mediumSpan?: number;
  rows?: number;
}>;

/** Produces CSS grid coordinates for wide and tablet container-query profiles. */
export function packResponsiveBento(
  items: readonly ResponsiveBentoFootprint[],
): Readonly<Record<"desktop" | "tablet", readonly LayoutPlacement[]>> {
  const desktop = items.map((item) => ({
    id: item.id,
    minColumns: 1,
    preferredColumns: Math.min(12, item.span),
    rows: item.rows ?? 1,
  }));
  const tablet = items.map((item) => ({
    id: item.id,
    minColumns: 1,
    preferredColumns: Math.min(6, item.mediumSpan ?? tabletSpan(item.span)),
    rows: item.rows ?? 1,
  }));
  return {
    desktop: packMaxRects(desktop, 12),
    tablet: packMaxRects(tablet, 6),
  };
}

function tabletSpan(span: number) {
  if (span <= 3) return span;
  if (span <= 6) return 3;
  return 6;
}
