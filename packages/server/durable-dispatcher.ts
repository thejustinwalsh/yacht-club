import type { StorageDatabase } from "../storage/index.ts";
import type { DurableWorkflowRuntime } from "./durable-workflows.ts";
import { enqueueSimpleFinSync } from "./durable-workflows.ts";
import type { createSimpleFinSyncWorkflow } from "./simplefin-workflow.ts";

/** A pump handles dispatch receipts only; the shared worker owns execution. */
export function createDurableDispatcher(
  options: Readonly<{
    storage: StorageDatabase;
    runtime: DurableWorkflowRuntime;
    simplefin: ReturnType<typeof createSimpleFinSyncWorkflow>;
    now?: () => number;
  }>,
) {
  const store = options.storage.durableDispatch(),
    now = options.now ?? Date.now;
  let pumping = false;
  return {
    async tick(): Promise<void> {
      if (pumping) return;
      pumping = true;
      try {
        const at = now();
        if (store.blockedUntil() > at) return;
        store.prepareDueSyncs(at);
        for (const job of store.dispatched()) {
          if (
            options.storage
              .providerSync()
              .getRun(job.householdId, job.connectionId, job.id)?.state ===
            "succeeded"
          ) {
            store.reconcile(job.id, job.generation, now());
            continue;
          }
          const run = await options.runtime.backend.getWorkflowRun({
            workflowRunId: job.engineRunId!,
          });
          // An absent engine row is recoverable through a new generation. Unfinished runs are left alone.
          if (
            !run ||
            ["succeeded", "completed", "failed", "canceled"].includes(
              run.status,
            )
          )
            store.reconcile(job.id, job.generation, now());
        }
        for (const job of store.pending(now())) {
          if (job.kind !== "simplefin-sync") continue;
          if (
            options.storage
              .providerSync()
              .getRun(job.householdId, job.connectionId, job.id)?.state ===
            "succeeded"
          ) {
            store.reconcile(job.id, job.generation, now());
            continue;
          }
          const handle = await enqueueSimpleFinSync(
            options.runtime,
            options.simplefin,
            {
              householdId: job.householdId,
              connectionId: job.connectionId,
              runId: job.id,
            },
            {
              idempotencyKey: `dispatch:${job.id}:${job.generation}`,
              availableAt: new Date(job.availableAt),
            },
          );
          // If this receipt is lost, re-enqueue with exactly this key. App completion remains permanent.
          store.recordDispatch(job.id, job.generation, handle.workflowRun.id);
        }
      } finally {
        pumping = false;
      }
    },
  };
}
