import { defineWorkflow } from "openworkflow";
import type { DurableWorkflowRuntime } from "./durable-workflows.ts";

type DeliverySummary = Readonly<{
  claimed: number;
  succeeded: number;
  retried: number;
  disabled: number;
}>;

/** Permanent per-device receipts live in application storage, beyond engine dedup TTL. */
export function createPushDeliveryWorkflow(deliver: () => Promise<DeliverySummary>) {
  return defineWorkflow(
    { name: "push-delivery", version: "1", retryPolicy: { maximumAttempts: 1 } },
    async ({ step }) =>
      step.run({ name: "deliver-visible-hints", retryPolicy: { maximumAttempts: 1 } }, async () => {
        try {
          const result = await deliver();
          const summary = {
            claimed: result.claimed,
            succeeded: result.succeeded,
            retried: result.retried,
            disabled: result.disabled,
          };
          if (
            Object.values(summary).some(
              (value) => !Number.isSafeInteger(value) || value < 0 || value > 20,
            )
          )
            throw new Error();
          return summary;
        } catch {
          throw new Error("Push delivery attempt failed.");
        }
      }),
  );
}

/** Called by the existing container dispatcher, not a second timer or HTTP request. */
export function enqueuePushDelivery(
  runtime: DurableWorkflowRuntime,
  workflow: ReturnType<typeof createPushDeliveryWorkflow>,
  nowMs: number,
) {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new TypeError("Invalid push dispatch time.");
  // A crash before enqueue is repaired by the next tick. A crash after enqueue
  // reuses this slot key. The outbox fences/retries each delivery independently.
  return runtime.client.runWorkflow(workflow.spec, undefined, {
    idempotencyKey: `push-delivery:${Math.floor(nowMs / 60000)}`,
  });
}
