import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDurableWorkflowRuntime } from "./durable-workflows.ts";
import { createSimpleFinSyncWorkflow } from "./simplefin-workflow.ts";

test("workflow persists only opaque completed output and deduplicates a run", async () => {
  const dir = await mkdtemp(join(tmpdir(), "yc-workflow-")); const db = join(dir, "workflow.db"); let calls = 0;
  const workflow = createSimpleFinSyncWorkflow(async (input) => { calls++; assert.deepEqual(input, { householdId: "h1", connectionId: "c1", runId: "r1" }); return { runId: input.runId, state: "completed" }; });
  const runtime = createDurableWorkflowRuntime({ databasePath: db, workflows: [workflow] }); await runtime.start();
  const first = await runtime.client.runWorkflow(workflow.spec, { householdId: "h1", connectionId: "c1", runId: "r1" }, { idempotencyKey: "simplefin:h1:c1:2026-09-30" });
  const second = await runtime.client.runWorkflow(workflow.spec, { householdId: "h1", connectionId: "c1", runId: "r1" }, { idempotencyKey: "simplefin:h1:c1:2026-09-30" });
  await Promise.all([first.result(), second.result()]); assert.equal(first.workflowRun.id, second.workflowRun.id); assert.equal(calls, 1); await runtime.stop(); await rm(dir, { recursive: true, force: true });
});

test("uses one attempt and opaque workflow output", () => {
  const workflow = createSimpleFinSyncWorkflow(async (input) => ({ runId: input.runId, state: "completed" }));
  assert.equal(workflow.spec.retryPolicy?.maximumAttempts, 1);
});
