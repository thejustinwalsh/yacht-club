import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  CHARGE_CATEGORY_JOBS_SCHEMA_SQL,
  ChargeCategoryJobStore,
} from "../storage/charge-category-jobs.ts";
import { createDurableWorkflowRuntime } from "./durable-workflows.ts";
import {
  chargeCategoryBatchIdempotencyKey,
  createChargeCategoryWorkflow,
  enqueueChargeCategoryBatch,
} from "./charge-category-workflow.ts";

test("runs through real OpenWorkflow and SQLite while persisting only opaque job IDs and bounded status", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yc-charge-classification-"));
  const databasePath = join(directory, "shared.sqlite");
  const database = new DatabaseSync(databasePath);
  database.exec(CHARGE_CATEGORY_JOBS_SCHEMA_SQL);
  const jobs = new ChargeCategoryJobStore(database);
  const first = jobs.enqueue({
    householdId: "household-1",
    sourceId: "ledger-source-1",
    sourceRevision: 1,
    ruleVersion: "rule-set-3",
    modelVersion: "local-model-v2",
  });
  const second = jobs.enqueue({
    householdId: "household-1",
    sourceId: "ledger-source-2",
    sourceRevision: 1,
    ruleVersion: "rule-set-3",
    modelVersion: "local-model-v2",
  });
  assert.equal(
    chargeCategoryBatchIdempotencyKey([first]),
    chargeCategoryBatchIdempotencyKey([first]),
  );
  assert.notEqual(
    chargeCategoryBatchIdempotencyKey([first]),
    chargeCategoryBatchIdempotencyKey([
      { ...first, dispatchGeneration: first.dispatchGeneration + 1 },
    ]),
  );
  let processorCalls = 0;
  const workflow = createChargeCategoryWorkflow({
    jobs,
    processBatch: async (claims, context) => {
      processorCalls++;
      assert.equal(claims.length, 2);
      for (const claim of claims) {
        const result = context.withCurrentLease(claim, () => ({ status: "saved" }));
        assert.deepEqual(result, { status: "saved" });
      }
      return claims.map((claim) => ({ jobId: claim.jobId, outcome: "categorized" as const }));
    },
  });
  const runtime = createDurableWorkflowRuntime({ databasePath, workflows: [workflow] });
  try {
    await runtime.start();
    const input = {
      householdId: "household-1",
      jobIds: [first.jobId, second.jobId],
      accidentalFinancialPayload: "synthetic-private-amount-DO_NOT_PERSIST",
    } as never;
    const firstRun = await enqueueChargeCategoryBatch(runtime, workflow, input, {
      idempotencyKey: "charge-category:batch:one",
    });
    const duplicateRun = await enqueueChargeCategoryBatch(runtime, workflow, input, {
      idempotencyKey: "charge-category:batch:one",
    });
    assert.equal(firstRun.workflowRun.id, duplicateRun.workflowRun.id);
    assert.deepEqual(await firstRun.result({ timeoutMs: 10_000 }), {
      claimed: 2,
      categorized: 2,
      review: 0,
      stale: 0,
      retried: 0,
      lostLease: 0,
    });
    assert.equal(processorCalls, 1);
    assert.equal(jobs.get(first.jobId)?.state, "completed");
    assert.equal(jobs.get(second.jobId)?.state, "completed");

    const workflowRows = database
      .prepare("SELECT input, output, error FROM workflow_runs")
      .all() as {
      input: string;
      output: string;
      error: string | null;
    }[];
    assert.equal(workflowRows.length, 1);
    const serialized = JSON.stringify(workflowRows);
    assert.equal(serialized.includes(first.jobId), true);
    assert.equal(serialized.includes("synthetic-private-amount-DO_NOT_PERSIST"), false);
    assert.equal(serialized.includes("ledger-source-1"), false);
    assert.equal(serialized.includes("ledger-source-2"), false);
    assert.equal(serialized.includes("local-model-v2"), false);
    assert.equal(workflowRows[0]?.error, null);
  } finally {
    await runtime.stop();
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("sanitizes processor failures and preserves retry progress without leaking error text", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yc-charge-failure-"));
  const databasePath = join(directory, "shared.sqlite");
  const database = new DatabaseSync(databasePath);
  database.exec(CHARGE_CATEGORY_JOBS_SCHEMA_SQL);
  const now = { value: 2_000_000 };
  const jobs = new ChargeCategoryJobStore(database, { now: () => now.value, baseRetryDelayMs: 10 });
  const job = jobs.enqueue({
    householdId: "household-1",
    sourceId: "source-2",
    sourceRevision: 1,
    ruleVersion: "rules-1",
    modelVersion: null,
  });
  const workflow = createChargeCategoryWorkflow({
    jobs,
    now: () => now.value,
    processBatch: async () => {
      throw new Error("synthetic merchant and amount payload must not persist");
    },
  });
  const runtime = createDurableWorkflowRuntime({ databasePath, workflows: [workflow] });
  try {
    await runtime.start();
    const run = await enqueueChargeCategoryBatch(
      runtime,
      workflow,
      {
        householdId: "household-1",
        jobIds: [job.jobId],
      },
      { idempotencyKey: "charge-category:batch:failure" },
    );
    assert.deepEqual(await run.result({ timeoutMs: 10_000 }), {
      claimed: 1,
      categorized: 0,
      review: 0,
      stale: 0,
      retried: 1,
      lostLease: 0,
    });
    assert.equal(jobs.get(job.jobId)?.state, "retry");
    assert.equal(jobs.get(job.jobId)?.failureCode, "unknown");
    const workflowRow = database
      .prepare("SELECT input, output, error FROM workflow_runs")
      .get() as {
      input: string;
      output: string;
      error: string | null;
    };
    const workflowData = JSON.stringify(workflowRow);
    assert.equal(workflowData.includes("merchant and amount"), false);
    assert.equal(workflowData.includes(job.jobId), true);
    assert.equal(workflowRow.output.includes("retried"), true);
  } finally {
    await runtime.stop();
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("recovers a queued durable run after runtime restart and preserves its job receipt", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yc-charge-replay-"));
  const databasePath = join(directory, "shared.sqlite");
  let database = new DatabaseSync(databasePath);
  database.exec(CHARGE_CATEGORY_JOBS_SCHEMA_SQL);
  const job = new ChargeCategoryJobStore(database).enqueue({
    householdId: "household-1",
    sourceId: "source-replay",
    sourceRevision: 1,
    ruleVersion: "rules-1",
    modelVersion: null,
  });
  let calls = 0;
  const makeWorkflow = () =>
    createChargeCategoryWorkflow({
      jobs: new ChargeCategoryJobStore(database),
      processBatch: async (claims, context) => {
        calls++;
        assert.equal(
          context.withCurrentLease(claims[0]!, () => true),
          true,
        );
        return claims.map((claim) => ({ jobId: claim.jobId, outcome: "categorized" as const }));
      },
    });
  let workflow = makeWorkflow();
  let runtime = createDurableWorkflowRuntime({ databasePath, workflows: [workflow] });
  try {
    const first = await enqueueChargeCategoryBatch(
      runtime,
      workflow,
      {
        householdId: "household-1",
        jobIds: [job.jobId],
      },
      { idempotencyKey: "charge-category:crash-replay:one" },
    );
    await runtime.stop();
    database.close();

    database = new DatabaseSync(databasePath);
    workflow = makeWorkflow();
    runtime = createDurableWorkflowRuntime({ databasePath, workflows: [workflow] });
    await runtime.start();
    const replay = await enqueueChargeCategoryBatch(
      runtime,
      workflow,
      {
        householdId: "household-1",
        jobIds: [job.jobId],
      },
      { idempotencyKey: "charge-category:crash-replay:one" },
    );
    assert.equal(first.workflowRun.id, replay.workflowRun.id);
    assert.equal((await replay.result({ timeoutMs: 10_000 })).categorized, 1);
    assert.equal(calls, 1);
    assert.equal(new ChargeCategoryJobStore(database).get(job.jobId)?.state, "completed");
  } finally {
    await runtime.stop();
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("enforces bounded inputs before OpenWorkflow persists them", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yc-charge-input-"));
  const databasePath = join(directory, "shared.sqlite");
  const database = new DatabaseSync(databasePath);
  database.exec(CHARGE_CATEGORY_JOBS_SCHEMA_SQL);
  const jobs = new ChargeCategoryJobStore(database);
  const workflow = createChargeCategoryWorkflow({
    jobs,
    processBatch: async (claims) =>
      claims.map((claim) => ({ jobId: claim.jobId, outcome: "stale" as const })),
  });
  const runtime = createDurableWorkflowRuntime({ databasePath, workflows: [workflow] });
  try {
    assert.throws(
      () =>
        enqueueChargeCategoryBatch(
          runtime,
          workflow,
          {
            householdId: "household-1",
            jobIds: Array.from({ length: 51 }, (_, index) => `job-${index}`),
          },
          { idempotencyKey: "too-large" },
        ),
      /batch size/,
    );
    assert.throws(
      () =>
        enqueueChargeCategoryBatch(
          runtime,
          workflow,
          {
            householdId: "household-1",
            jobIds: ["job-1", "job-1"],
          },
          { idempotencyKey: "duplicate" },
        ),
      /duplicates/,
    );
    assert.equal(database.prepare("SELECT count(*) AS n FROM workflow_runs").get()?.n, 0);
  } finally {
    await runtime.stop();
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
});
