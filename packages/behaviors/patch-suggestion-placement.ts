import type { PatchPlacementRect, PatchPlacementViewport } from "./patch-handle-placement.ts";

export type PatchSuggestionPlacementInput = Readonly<{
  viewport: PatchPlacementViewport;
  width: number;
  height: number;
  desired: Readonly<{ left: number; top: number }>;
  topInset?: number;
  rightInset?: number;
  bottomInset?: number;
  leftInset?: number;
  gap?: number;
  obstacles: readonly PatchPlacementRect[];
}>;

export type PatchSuggestionPlacement = Readonly<{ left: number; top: number }>;

/** Finds the nearest safe rectangle for Patch's ranked suggestions. */
export function findPatchSuggestionPlacement({
  viewport,
  width,
  height,
  desired,
  topInset = 0,
  rightInset = 0,
  bottomInset = 0,
  leftInset = 0,
  gap = 12,
  obstacles,
}: PatchSuggestionPlacementInput): PatchSuggestionPlacement | null {
  const minLeft = viewport.left + leftInset + gap;
  const minTop = viewport.top + topInset + gap;
  const maxLeft = viewport.left + viewport.width - rightInset - gap - width;
  const maxTop = viewport.top + viewport.height - bottomInset - gap - height;
  if (maxLeft < minLeft || maxTop < minTop) return null;

  const clamp = (value: number, minimum: number, maximum: number) =>
    Math.min(maximum, Math.max(minimum, value));
  const x = (value: number) => clamp(value, minLeft, maxLeft);
  const y = (value: number) => clamp(value, minTop, maxTop);
  const candidates = new Map<string, PatchSuggestionPlacement>();
  const add = (left: number, top: number) => {
    const candidate = { left: x(left), top: y(top) };
    candidates.set(`${candidate.left}:${candidate.top}`, candidate);
  };
  const preferredLeft = x(desired.left);
  const preferredTop = y(desired.top);
  add(preferredLeft, preferredTop);
  add(minLeft, minTop);
  add(maxLeft, minTop);
  add(minLeft, maxTop);
  add(maxLeft, maxTop);

  const horizontalEdges = new Set<number>([minLeft, preferredLeft, maxLeft]);
  const verticalEdges = new Set<number>([minTop, preferredTop, maxTop]);
  for (const obstacle of obstacles) {
    horizontalEdges.add(x(obstacle.left - gap - width));
    horizontalEdges.add(x(obstacle.right + gap));
    verticalEdges.add(y(obstacle.top - gap - height));
    verticalEdges.add(y(obstacle.bottom + gap));
  }

  // Cross edges from different obstacles can form a clear pocket even when
  // neither the preferred coordinate nor a viewport corner reaches it.
  for (const left of horizontalEdges) for (const top of verticalEdges) add(left, top);

  const clear = (candidate: PatchSuggestionPlacement) =>
    obstacles.every(
      (obstacle) =>
        candidate.left + width + gap <= obstacle.left ||
        candidate.left >= obstacle.right + gap ||
        candidate.top + height + gap <= obstacle.top ||
        candidate.top >= obstacle.bottom + gap,
    );
  const ordered = [...candidates.values()].sort(
    (a, b) => distance(a, desired) - distance(b, desired) || a.top - b.top || a.left - b.left,
  );
  for (const candidate of ordered) if (clear(candidate)) return candidate;
  return null;
}

function distance(a: PatchSuggestionPlacement, b: PatchSuggestionPlacement): number {
  const x = a.left - b.left;
  const y = a.top - b.top;
  return x * x + y * y;
}
