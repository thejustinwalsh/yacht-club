import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { openStorage } from "../storage/index.ts";
import { sealProviderSecret } from "./provider-secrets.ts";
import {
  createDurableWorkflowRuntime,
  enqueueSimpleFinSync,
} from "./durable-workflows.ts";
import { createSimpleFinSyncWorkflow } from "./simplefin-workflow.ts";
import { createSimpleFinSyncExecutor } from "./simplefin-sync-executor.ts";
import { createDurableDispatcher } from "./durable-dispatcher.ts";
const at = Date.parse("2026-09-30T00:00:00Z");
function fixture(fail = false) {
  const dir = mkdtempSync(join(tmpdir(), "yacht-dispatch-")),
    path = join(dir, "app.sqlite"),
    storage = openStorage({ path }),
    key = randomBytes(32);
  storage.createHousehold({ id: "h", name: "Synthetic" });
  const actor = { issuer: "test", subject: "owner" },
    repo = storage.providerConnections(actor);
  repo.beginClaim("h", "c", "a".repeat(64), new Date(at).toISOString());
  repo.completeClaim(
    "h",
    "c",
    sealProviderSecret(
      JSON.stringify({
        origin: "https://bridge.simplefin.org",
        accessPath: "/simplefin",
        user: "u",
        password: "p",
      }),
      { provider: "simplefin", householdId: "h", connectionId: "c" },
      key,
    ),
    new Date(at).toISOString(),
  );
  let clock = at,
    calls = 0;
  const execute = createSimpleFinSyncExecutor({
    storage,
    loadKey: () => key,
    now: () => clock,
    transport: {
      async fetchAccounts() {
        calls++;
        if (fail) throw new Error("synthetic failure");
        return { accounts: [], connections: [], errors: [] };
      },
    },
  });
  const workflow = createSimpleFinSyncWorkflow(execute),
    runtime = createDurableWorkflowRuntime({
      databasePath: path,
      workflows: [workflow],
    }),
    db = new DatabaseSync(path);
  const dispatcher = createDurableDispatcher({
    storage,
    runtime,
    simplefin: workflow,
    now: () => clock,
  });
  return {
    storage,
    path,
    db,
    workflow,
    runtime,
    dispatcher,
    now: () => clock,
    advance(ms: number) {
      clock += ms;
    },
    calls: () => calls,
    async close() {
      await runtime.stop();
      db.close();
      storage.close();
      key.fill(0);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("enqueue acknowledgement loss recovers the same engine run; completed occurrence coalesces missed days", async () => {
  const f = fixture();
  try {
    const store = f.storage.durableDispatch();
    assert.equal(store.prepareDueSyncs(f.now()), 1);
    const job = store.pending(f.now())[0]!;
    // Crash window: engine persisted the run but the application did not record its ID.
    const original = await enqueueSimpleFinSync(
      f.runtime,
      f.workflow,
      {
        householdId: job.householdId,
        connectionId: job.connectionId,
        runId: job.id,
      },
      { idempotencyKey: `dispatch:${job.id}:${job.generation}` },
    );
    await f.dispatcher.tick();
    assert.equal(store.dispatched()[0]!.engineRunId, original.workflowRun.id);
    await f.runtime.worker.tick();
    await original.result();
    await f.dispatcher.tick();
    assert.equal(f.calls(), 1);
    assert.equal(
      f.db.prepare("SELECT state FROM durable_dispatch_jobs").get()!.state,
      "succeeded",
    );
    await f.dispatcher.tick();
    assert.equal(f.calls(), 1);
    f.advance(7 * 86400000);
    assert.equal(store.prepareDueSyncs(f.now()), 1);
    assert.equal(store.prepareDueSyncs(f.now()), 0);
    assert.equal(store.pending(f.now()).length, 1);
  } finally {
    await f.close();
  }
});

test("failed engine executions use persisted bounded backoff and disabled connections cancel pending work", async () => {
  const f = fixture(true);
  try {
    await f.dispatcher.tick();
    const job = f.storage.durableDispatch().dispatched()[0]!;
    const handle = await enqueueSimpleFinSync(
      f.runtime,
      f.workflow,
      {
        householdId: job.householdId,
        connectionId: job.connectionId,
        runId: job.id,
      },
      { idempotencyKey: `dispatch:${job.id}:${job.generation}` },
    );
    await f.runtime.worker.tick();
    await assert.rejects(() => handle.result(), /SimpleFIN sync failed/);
    await f.dispatcher.tick();
    assert.equal(f.calls(), 1);
    assert.equal(f.storage.durableDispatch().pending(f.now()).length, 0);
    const scheduled = f.db
      .prepare(
        "SELECT generation,available_at,state FROM durable_dispatch_jobs",
      )
      .get()!;
    assert.equal(scheduled.generation, 1);
    assert.equal(scheduled.available_at, at + 3600000);
    assert.equal(scheduled.state, "pending");
    const reopened = openStorage({ path: f.path });
    try {
      assert.equal(reopened.durableDispatch().pending(at + 3599999).length, 0);
      assert.equal(reopened.durableDispatch().pending(at + 3600000).length, 1);
    } finally {
      reopened.close();
    }
    f.storage
      .providerConnections({ issuer: "test", subject: "owner" })
      .disconnect("h", "c", new Date(at).toISOString());
    f.advance(3600000);
    await f.dispatcher.tick();
    assert.equal(f.calls(), 1);
    assert.equal(
      f.db.prepare("SELECT state FROM durable_dispatch_jobs").get()!.state,
      "canceled",
    );
  } finally {
    await f.close();
  }
});

test("persisted restore hold prevents creating or dispatching work", async () => {
  const f = fixture();
  try {
    f.db
      .prepare("INSERT INTO durable_runtime_state VALUES('restore',?)")
      .run(at + 86400000);
    await f.dispatcher.tick();
    assert.equal(f.storage.durableDispatch().pending(at).length, 0);
    assert.equal(
      f.db.prepare("SELECT count(*) AS n FROM workflow_runs").get()!.n,
      0,
    );
    f.advance(86400000);
    await f.dispatcher.tick();
    assert.equal(f.storage.durableDispatch().dispatched().length, 1);
    assert.equal(f.calls(), 0);
  } finally {
    await f.close();
  }
});
