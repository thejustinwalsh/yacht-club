export type AllocationFlowInput = Readonly<{
  id: string;
  label?: string;
  minor: string;
  color: string;
}>;

export type AllocationFlowBreakdown = Readonly<{
  parentId: string;
  children: readonly AllocationFlowInput[];
}>;

export type CubicRibbon = Readonly<{
  id: string;
  /** The root allocation whose destination band feeds this child ribbon. */
  parentId?: string;
  color: string;
  opacity: number;
  top: readonly [number, number, number, number, number, number, number, number];
  bottom: readonly [number, number, number, number, number, number, number, number];
}>;

export type AllocationFlowGeometry = Readonly<{
  ribbons: readonly CubicRibbon[];
  /** End caps share the ribbons' projected boundaries, never independent DOM geometry. */
  nodes: readonly Readonly<{
    id: string;
    allocationId: string | null;
    left: number;
    right: number;
    top: number;
    bottom: number;
    color: string | null;
    opacity: number;
  }>[];
  vertices: Float32Array;
  vertexCount: number;
}>;

const SOURCE_X = -0.88;
const BRANCH_X = 0.08;
const DESTINATION_X = 0.88;
const SOURCE_TOP = 0.28;
const SOURCE_SPAN = 0.56;
const DESTINATION_TOP = 0.82;
const DESTINATION_SPAN = 1.64;
const SEGMENTS = 28;

function parseMinor(minor: string, allowZero = false): bigint | null {
  if (!/^[0-9]+$/.test(minor)) return null;
  try {
    const value = BigInt(minor);
    return value > 0n || (allowZero && value === 0n) ? value : null;
  } catch {
    return null;
  }
}

function minorRatio(minor: string, totalMinor: string): number {
  const amount = parseMinor(minor);
  const total = parseMinor(totalMinor);
  if (amount === null || total === null) return 0;
  // Only a bounded ratio reaches presentation geometry; monetary values remain
  // exact BigInts even when they are far beyond Number's integer range.
  return Number((amount * 1_000_000_000_000n) / total) / 1_000_000_000_000;
}

function cubic(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  t: number,
): readonly [number, number] {
  const inverse = 1 - t;
  const firstX = startX + (endX - startX) * 0.34;
  const secondX = startX + (endX - startX) * 0.68;
  const firstY = startY + (endY - startY) * 0.08;
  const secondY = startY + (endY - startY) * 0.92;
  return [
    inverse ** 3 * startX +
      3 * inverse ** 2 * t * firstX +
      3 * inverse * t ** 2 * secondX +
      t ** 3 * endX,
    inverse ** 3 * startY +
      3 * inverse ** 2 * t * firstY +
      3 * inverse * t ** 2 * secondY +
      t ** 3 * endY,
  ];
}

function colorToRgba(color: string, alpha: number): readonly [number, number, number, number] {
  const hex = color.trim().replace("#", "");
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    return [
      Number.parseInt(hex.slice(0, 2), 16) / 255,
      Number.parseInt(hex.slice(2, 4), 16) / 255,
      Number.parseInt(hex.slice(4, 6), 16) / 255,
      alpha,
    ];
  }
  return [0.7, 0.6, 1, alpha];
}

function makeRibbon(
  id: string,
  color: string,
  opacity: number,
  startX: number,
  startTop: number,
  startBottom: number,
  endX: number,
  endTop: number,
  endBottom: number,
  parentId?: string,
): CubicRibbon {
  const top: CubicRibbon["top"] = [
    startX,
    startTop,
    startX + (endX - startX) * 0.34,
    startTop + (endTop - startTop) * 0.08,
    startX + (endX - startX) * 0.68,
    startTop + (endTop - startTop) * 0.92,
    endX,
    endTop,
  ];
  const bottom: CubicRibbon["bottom"] = [
    startX,
    startBottom,
    startX + (endX - startX) * 0.34,
    startBottom + (endBottom - startBottom) * 0.08,
    startX + (endX - startX) * 0.68,
    startBottom + (endBottom - startBottom) * 0.92,
    endX,
    endBottom,
  ];
  return { id, ...(parentId ? { parentId } : {}), color, opacity, top, bottom };
}

function appendRibbonVertices(ribbon: CubicRibbon, vertices: number[]) {
  const rgba = colorToRgba(ribbon.color, ribbon.opacity);
  const startX = ribbon.top[0];
  const endX = ribbon.top[6];
  for (let segment = 0; segment < SEGMENTS; segment += 1) {
    const t0 = segment / SEGMENTS;
    const t1 = (segment + 1) / SEGMENTS;
    const top0 = cubic(startX, ribbon.top[1], endX, ribbon.top[7], t0);
    const bottom0 = cubic(startX, ribbon.bottom[1], endX, ribbon.bottom[7], t0);
    const top1 = cubic(startX, ribbon.top[1], endX, ribbon.top[7], t1);
    const bottom1 = cubic(startX, ribbon.bottom[1], endX, ribbon.bottom[7], t1);
    for (const point of [top0, bottom0, top1, top1, bottom0, bottom1]) {
      const progress = (point[0] - startX) / (endX - startX);
      vertices.push(
        point[0],
        point[1],
        0,
        0,
        rgba[0],
        rgba[1],
        rgba[2],
        rgba[3] * (0.36 + progress * 0.64),
      );
    }
  }
}

function validBreakdown(
  allocations: readonly AllocationFlowInput[],
  breakdown: AllocationFlowBreakdown,
): { parent: AllocationFlowInput; children: readonly AllocationFlowInput[] } | null {
  const parent = allocations.find((allocation) => allocation.id === breakdown.parentId);
  const parentMinor = parent ? parseMinor(parent.minor) : null;
  if (!parent || parentMinor === null || breakdown.children.length === 0) return null;

  const ids = new Set(allocations.map((allocation) => allocation.id));
  let sum = 0n;
  for (const child of breakdown.children) {
    const amount = parseMinor(child.minor, true);
    if (amount === null || ids.has(child.id)) return null;
    ids.add(child.id);
    sum += amount;
  }
  return sum === parentMinor ? { parent, children: breakdown.children } : null;
}

function selectionOpacity(
  id: string,
  parentId: string | undefined,
  selectedId: string | null,
  expandedParentId: string | null,
  selectedChild: boolean,
): number {
  if (!selectedId) return 0.92;
  if (id === selectedId) return 0.92;
  if (parentId === selectedId) return 0.92;
  if (id === expandedParentId && selectedChild) return 0.92;
  if (expandedParentId && selectedId !== expandedParentId && parentId === expandedParentId)
    return 0.34;
  return 0.2;
}

/**
 * Builds the paycheck ribbons and, when the supplied exact partition is valid,
 * continues one root's destination band through a bounded child branch.
 */
export function createAllocationFlowGeometry(
  allocations: readonly AllocationFlowInput[],
  totalMinor: string,
  selectedId: string | null,
  height: number,
  breakdown: AllocationFlowBreakdown | null = null,
): AllocationFlowGeometry {
  const valid = breakdown ? validBreakdown(allocations, breakdown) : null;
  const visible = allocations.filter((allocation) => minorRatio(allocation.minor, totalMinor) > 0);
  const destinationGap =
    visible.length > 1
      ? Math.min(
          (20 / Math.max(height, 1)) * 2,
          0.22,
          (DESTINATION_SPAN * 0.35) / (visible.length - 1),
        )
      : 0;
  const destinationAvailable = Math.max(
    0,
    DESTINATION_SPAN - destinationGap * (visible.length - 1),
  );
  const ratios = visible.map((allocation) => minorRatio(allocation.minor, totalMinor));
  let sourceCursor = SOURCE_TOP;
  let destinationCursor = DESTINATION_TOP;
  const ribbons: CubicRibbon[] = [];
  const vertices: number[] = [];
  const selectedChild = valid?.children.find((child) => child.id === selectedId);

  visible.forEach((allocation, index) => {
    const ratio = Math.min(1, ratios[index] ?? 0);
    const sourceHeight = SOURCE_SPAN * ratio;
    const destinationHeight = destinationAvailable * ratio;
    const expanded = valid?.parent.id === allocation.id;
    const rootRibbon = makeRibbon(
      allocation.id,
      allocation.color,
      valid
        ? selectionOpacity(
            allocation.id,
            undefined,
            selectedId,
            valid.parent.id,
            Boolean(selectedChild),
          )
        : selectedId && selectedId !== allocation.id
          ? 0.22
          : 0.92,
      SOURCE_X,
      sourceCursor,
      sourceCursor - sourceHeight,
      expanded ? BRANCH_X : DESTINATION_X,
      destinationCursor,
      destinationCursor - destinationHeight,
    );
    ribbons.push(rootRibbon);

    if (expanded && valid) {
      let childStartTop = destinationCursor;
      let childEndTop = destinationCursor;
      const children = valid.children.filter((child) => parseMinor(child.minor) !== null);
      const childGap =
        children.length > 1
          ? Math.min(12 / Math.max(height, 1), (destinationHeight * 0.25) / (children.length - 1))
          : 0;
      const childDestinationHeight = destinationHeight - childGap * (children.length - 1);
      const parentMinor = parseMinor(allocation.minor)!;
      for (const [childIndex, child] of children.entries()) {
        const childMinor = parseMinor(child.minor, true)!;
        if (childMinor === 0n) continue;
        const childRatio =
          Number((childMinor * 1_000_000_000_000n) / parentMinor) / 1_000_000_000_000;
        const childHeight = destinationHeight * childRatio;
        const childEndBottom =
          childIndex === children.length - 1
            ? destinationCursor - destinationHeight
            : childEndTop - childDestinationHeight * childRatio;
        const opacity = selectedId
          ? child.id === selectedId
            ? 0.96
            : selectedChild
              ? 0.34
              : selectedId === allocation.id
                ? 0.78
                : 0.2
          : 0.84;
        const childRibbon = makeRibbon(
          child.id,
          child.color,
          opacity,
          BRANCH_X,
          childStartTop,
          childStartTop - childHeight,
          DESTINATION_X,
          childEndTop,
          childEndBottom,
          allocation.id,
        );
        ribbons.push(childRibbon);
        childStartTop -= childHeight;
        childEndTop = childEndBottom - childGap;
      }
    }

    sourceCursor -= sourceHeight;
    destinationCursor -= destinationHeight + destinationGap;
  });

  for (const ribbon of ribbons) appendRibbonVertices(ribbon, vertices);

  return {
    ribbons,
    nodes: ribbons.length
      ? [
          {
            id: "allocation-source",
            allocationId: null,
            left: SOURCE_X - 0.06,
            right: SOURCE_X,
            top: SOURCE_TOP,
            bottom: sourceCursor,
            color: null,
            opacity: 0.95,
          },
          ...ribbons
            .filter((ribbon) => ribbon.top[6] === DESTINATION_X)
            .map((ribbon) => ({
              id: `allocation-destination:${ribbon.id}`,
              allocationId: ribbon.id,
              left: DESTINATION_X,
              right: DESTINATION_X + 0.06,
              top: ribbon.top[7],
              bottom: ribbon.bottom[7],
              color: ribbon.color,
              opacity: ribbon.opacity,
            })),
        ]
      : [],
    vertices: new Float32Array(vertices),
    vertexCount: vertices.length / 8,
  };
}

export function cubicPath(ribbon: CubicRibbon): string {
  const [sx, sy, c1x, c1y, c2x, c2y, ex, ey] = ribbon.top;
  const [, , b1x, b1y, b2x, b2y, bx, by] = ribbon.bottom;
  return `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${ex} ${ey} L ${bx} ${by} C ${b2x} ${b2y}, ${b1x} ${b1y}, ${ribbon.bottom[0]} ${ribbon.bottom[1]} Z`;
}
