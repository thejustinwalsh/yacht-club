export type PatchPlacementRect = Readonly<{
  top: number;
  right: number;
  bottom: number;
  left: number;
}>;

export type PatchPlacementViewport = Readonly<{
  top: number;
  left: number;
  width: number;
  height: number;
}>;

export type PatchHandlePlacementInput = Readonly<{
  viewport: PatchPlacementViewport;
  handleWidth: number;
  handleHeight: number;
  desiredTop: number;
  topInset?: number;
  bottomInset?: number;
  gap?: number;
  obstacles: readonly PatchPlacementRect[];
}>;

/** Finds the nearest clear vertical slot for a right-edge handle. */
export function findPatchHandleTop({
  viewport,
  handleWidth,
  handleHeight,
  desiredTop,
  topInset = 0,
  bottomInset = 0,
  gap = 8,
  obstacles,
}: PatchHandlePlacementInput): number | null {
  if (
    viewport.width < handleWidth ||
    viewport.height < handleHeight + topInset + bottomInset + gap * 2
  )
    return null;

  const minTop = viewport.top + topInset + gap;
  const maxTop = viewport.top + viewport.height - bottomInset - gap - handleHeight;
  const handleLeft = viewport.left + viewport.width - handleWidth;
  const handleRight = viewport.left + viewport.width;
  const candidateSet = new Set<number>([minTop, maxTop, clamp(desiredTop, minTop, maxTop)]);
  const horizontalObstacles: PatchPlacementRect[] = [];

  for (const obstacle of obstacles) {
    if (obstacle.left >= handleRight || obstacle.right <= handleLeft) continue;
    horizontalObstacles.push(obstacle);
    candidateSet.add(clamp(obstacle.top - gap - handleHeight, minTop, maxTop));
    candidateSet.add(clamp(obstacle.bottom + gap, minTop, maxTop));
  }

  const candidates = [...candidateSet]
    .filter((top) =>
      horizontalObstacles.every(
        (obstacle) => top + handleHeight <= obstacle.top - gap || top >= obstacle.bottom + gap,
      ),
    )
    .sort(
      (left, right) => Math.abs(left - desiredTop) - Math.abs(right - desiredTop) || left - right,
    );

  return candidates[0] ?? null;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
