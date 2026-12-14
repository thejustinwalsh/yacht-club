import type {
  PatchPlanningContext,
  PatchPlanningDecisionResult,
  PatchPlanningElevationResult,
  PatchPlanningGrant,
  PatchPlanningResource,
} from "../../packages/agent/patch-planning-contract";

export const patchPlanningChangedEvent = "yacht:patch-planning-changed";

const pendingProposalIds = new Map<string, string>();

export function announcePatchPlanningChange(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(patchPlanningChangedEvent));
}

async function request(action: string, fields: Record<string, unknown> = {}) {
  const response = await fetch("/api/assistant/planning", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ action, ...fields }),
  });
  const value = await response.json();
  if (!response.ok)
    throw new Error(
      typeof value?.error === "string" ? value.error : "This plan could not be saved.",
    );
  return value;
}
export async function loadPatchPlanningContext(
  conversationId?: string,
): Promise<PatchPlanningContext> {
  const context: PatchPlanningContext = await request(
    "context",
    conversationId ? { conversationId } : {},
  );
  const current = context.pendingProposals
    .map((proposal) => proposal.id)
    .sort()
    .join("\n");
  const previous = pendingProposalIds.get(context.householdId);
  pendingProposalIds.set(context.householdId, current);
  if (previous !== current && (previous !== undefined || current.length > 0))
    announcePatchPlanningChange();
  return context;
}

export async function loadPatchPlanningReviewCount(): Promise<number> {
  const result: Readonly<{ count: number }> = await request("review-count");
  if (!Number.isSafeInteger(result.count) || result.count < 0)
    throw new Error("The plan request count is unavailable.");
  return result.count;
}
export async function decidePatchProposal(
  context: PatchPlanningContext,
  proposalId: string,
  decision: "apply" | "reject",
): Promise<PatchPlanningDecisionResult> {
  const proposal = context.pendingProposals.find((p) => p.id === proposalId);
  if (!proposal) throw new Error("This proposal is no longer awaiting review.");
  const result: PatchPlanningDecisionResult = await request(decision, {
    input: {
      requestId: crypto.randomUUID(),
      proposalId,
      expectedSourceRevisions: proposal.sourceRevisions,
    },
  });
  announcePatchPlanningChange();
  return result;
}
export function grantPatchPlanningEdits(
  conversationId: string,
  resources: readonly PatchPlanningResource[],
): Promise<PatchPlanningElevationResult> {
  return request("elevate", {
    conversationId,
    input: { requestId: crypto.randomUUID(), resources },
  });
}
export function revokePatchPlanningEdits(
  conversationId: string,
  grantId: string,
): Promise<PatchPlanningGrant> {
  return request("revoke", { conversationId, grantId });
}
