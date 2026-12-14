export type PaycheckAllocationChild = Readonly<{
  id: string;
  label: string;
  minor: string;
  color: string;
  detail?: string;
  parentId?: string;
}>;

export type PaycheckAllocationBreakdown = Readonly<{
  parentId: string;
  children: readonly PaycheckAllocationChild[];
  allChildren: readonly PaycheckAllocationChild[];
  otherId: string | null;
  otherChildren: readonly PaycheckAllocationChild[];
}>;

/**
 * Validates an exact child partition and limits its visible legend to six rows.
 * “Other” is the exact sum of its original children; it never fills a difference.
 */
export function buildPaycheckAllocationBreakdown(
  parentId: string,
  parentMinor: string,
  children: readonly PaycheckAllocationChild[],
  visibleLimit = 6,
): PaycheckAllocationBreakdown | null {
  if (!parentId || !/^[1-9]\d*$/.test(parentMinor) || visibleLimit < 2) return null;
  const seen = new Set<string>();
  let sum = 0n;
  for (const child of children) {
    if (!child.id || seen.has(child.id) || !/^(0|[1-9]\d*)$/.test(child.minor)) return null;
    seen.add(child.id);
    sum += BigInt(child.minor);
  }
  if (children.length < 1 || sum !== BigInt(parentMinor)) return null;

  const ranked = [...children].sort((left, right) => {
    const amountOrder = BigInt(right.minor) - BigInt(left.minor);
    if (amountOrder !== 0n) return amountOrder > 0n ? 1 : -1;
    return left.label.localeCompare(right.label) || left.id.localeCompare(right.id);
  });
  if (ranked.length <= visibleLimit) {
    return {
      parentId,
      children: ranked.map((child) => ({ ...child, parentId })),
      allChildren: ranked,
      otherId: null,
      otherChildren: [],
    };
  }

  const kept = ranked.slice(0, visibleLimit - 1);
  const otherChildren = ranked.slice(visibleLimit - 1);
  const otherMinor = otherChildren.reduce((sumMinor, child) => sumMinor + BigInt(child.minor), 0n);
  if (otherMinor <= 0n) return null;
  const otherId = `allocation-other:${parentId}`;
  if (seen.has(otherId)) return null;
  const other: PaycheckAllocationChild = {
    id: otherId,
    label: "Other",
    minor: String(otherMinor),
    color: otherChildren[0]?.color ?? "#b49aff",
    detail: `${otherChildren.length} more allocations`,
    parentId,
  };
  return {
    parentId,
    children: [...kept.map((child) => ({ ...child, parentId })), other],
    allChildren: ranked,
    otherId,
    otherChildren,
  };
}
