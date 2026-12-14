import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStorage } from "../storage/index.ts";
import {
  createDurableWorkflowRuntime,
  enqueueSimpleFinSync,
} from "./durable-workflows.ts";
import { createSimpleFinSyncWorkflow } from "./simplefin-workflow.ts";

test("uses the existing application SQLite file and projects enqueue input", async () => {
  const dir = await mkdtemp(join(tmpdir(), "yc-shared-"));
  const path = join(dir, "app.db");
  const store = openStorage({ path });
  store.createHousehold({ id: "household-1", name: "Synthetic" });
  store.close();
  let calls = 0;
  const workflow = createSimpleFinSyncWorkflow(async ({ runId }) => {
    calls++;
    return { runId, state: "completed" };
  });
  const runtime = createDurableWorkflowRuntime({
    databasePath: path,
    workflows: [workflow],
  });
  await runtime.start();
  const handle = await enqueueSimpleFinSync(
    runtime,
    workflow,
    {
      householdId: "household-1",
      connectionId: "conn-1",
      runId: "run-1",
      secret: "ignored",
    } as never,
    { idempotencyKey: "simplefin:household-1:conn-1:day" },
  );
  await handle.result();
  await runtime.stop();
  const reopened = openStorage({ path });
  assert.ok(reopened.getHousehold("household-1"));
  reopened.close();
  assert.equal(calls, 1);
  await rm(dir, { recursive: true, force: true });
});

test("rejects invalid opaque identifiers before persistence", async () => {
  const dir = await mkdtemp(join(tmpdir(), "yc-input-"));
  const path = join(dir, "workflow.db");
  const workflow = createSimpleFinSyncWorkflow(async ({ runId }) => ({
    runId,
    state: "completed",
  }));
  const runtime = createDurableWorkflowRuntime({
    databasePath: path,
    workflows: [workflow],
  });
  assert.throws(
    () =>
      enqueueSimpleFinSync(
        runtime,
        workflow,
        { householdId: "h\nsecret", connectionId: "c", runId: "r" },
        { idempotencyKey: "x" },
      ),
    /Household/,
  );
  await runtime.stop();
  await rm(dir, { recursive: true, force: true });
});

test("future scheduled run survives reopen and persists no extra input or raw failure", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = await mkdtemp(join(tmpdir(), "yc-restart-"));
  const path = join(dir, "app.db");
  const app = openStorage({ path });
  app.createHousehold({ id: "h", name: "Synthetic" });
  app.close();
  let calls = 0;
  const workflow = createSimpleFinSyncWorkflow(async () => {
    calls++;
    throw new Error("synthetic-secret-provider-payload");
  });
  let runtime = createDurableWorkflowRuntime({
    databasePath: path,
    workflows: [workflow],
  });
  const input = {
    householdId: "h",
    connectionId: "c",
    runId: "r",
    privateExtra: "synthetic-secret-input",
  };
  try {
    const first = await enqueueSimpleFinSync(runtime, workflow, input, {
      idempotencyKey: "restart-test",
      availableAt: new Date(Date.now() + 60000),
    });
    assert.equal(await runtime.worker.tick(), 0);
    await runtime.stop();
    runtime = createDurableWorkflowRuntime({
      databasePath: path,
      workflows: [workflow],
    });
    assert.equal(await runtime.worker.tick(), 0);
    const db = new DatabaseSync(path);
    try {
      const row = db
        .prepare("SELECT input, status FROM workflow_runs WHERE id = ?")
        .get(first.workflowRun.id)!;
      assert.equal(row.status, "pending");
      assert.deepEqual(JSON.parse(String(row.input)), {
        householdId: "h",
        connectionId: "c",
        runId: "r",
      });
      // Move only test scheduling time forward without waiting a real minute.
      db.prepare("UPDATE workflow_runs SET available_at = ? WHERE id = ?").run(
        new Date(Date.now() - 1000).toISOString(),
        first.workflowRun.id,
      );
      const recovered = await enqueueSimpleFinSync(runtime, workflow, input, {
        idempotencyKey: "restart-test",
      });
      assert.equal(recovered.workflowRun.id, first.workflowRun.id);
      await runtime.worker.tick();
      await assert.rejects(() => recovered.result(), /SimpleFIN sync failed/);
      assert.equal(calls, 1);
      const persisted = JSON.stringify([
        db.prepare("SELECT input, output, error FROM workflow_runs").all(),
        db.prepare("SELECT output, error FROM step_attempts").all(),
      ]);
      assert.ok(!persisted.includes("synthetic-secret"));
    } finally {
      db.close();
    }
  } finally {
    await runtime.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
