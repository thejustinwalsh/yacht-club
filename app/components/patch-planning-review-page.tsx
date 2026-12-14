"use client";
import { useEffect, useState } from "react";
import { HouseholdShell } from "./household-shell";
import { ReviewNavigation } from "./review-navigation";
import { PlanningReviewQueue } from "./patch-planning-controls";
import { loadPatchPlanningContext, decidePatchProposal } from "./patch-planning-client";
import type { PatchPlanningContext } from "../../packages/agent/patch-planning-contract";
export function PatchPlanningReviewPage() {
  const [context, setContext] = useState<PatchPlanningContext | null>(null);
  const [error, setError] = useState<string>();
  async function reload() {
    try {
      setError(undefined);
      setContext(await loadPatchPlanningContext());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Plan requests could not be loaded.");
    }
  }
  useEffect(() => {
    let active = true;
    loadPatchPlanningContext().then(
      (value) => {
        if (active) setContext(value);
      },
      () => {
        if (active) setError("Plan requests could not be loaded.");
      },
    );
    return () => {
      active = false;
    };
  }, []);
  return (
    <HouseholdShell title="Plan requests">
      <ReviewNavigation current="planning" />
      {context ? (
        <PlanningReviewQueue
          context={context}
          error={error}
          onReload={() => void reload()}
          onDecision={async (id, decision) => {
            const result = await decidePatchProposal(context, id, decision);
            await reload();
            return result;
          }}
        />
      ) : (
        <p role="status">{error ?? "Loading requests…"}</p>
      )}
    </HouseholdShell>
  );
}
