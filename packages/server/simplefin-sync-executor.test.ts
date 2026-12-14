import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { openStorage } from "../storage/index.ts";
import { sealProviderSecret } from "./provider-secrets.ts";
import { SimpleFinTransport } from "./simplefin.ts";
import { createSimpleFinSyncExecutor } from "./simplefin-sync-executor.ts";
import { createSimpleFinSyncWorkflow } from "./simplefin-workflow.ts";
import {
  createDurableWorkflowRuntime,
  enqueueSimpleFinSync,
} from "./durable-workflows.ts";
const at = Date.parse("2026-09-30T00:00:00Z");
const input = { householdId: "h", connectionId: "c", runId: "daily" };
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "yacht-sync-executor-")),
    path = join(dir, "app.sqlite"),
    storage = openStorage({ path }),
    key = randomBytes(32);
  storage.createHousehold({ id: "h", name: "Synthetic" });
  const repo = storage.providerConnections({
    issuer: "test",
    subject: "owner",
  });
  repo.beginClaim("h", "c", "a".repeat(64), new Date(at).toISOString());
  repo.completeClaim(
    "h",
    "c",
    sealProviderSecret(
      JSON.stringify({
        origin: "https://bridge.simplefin.org",
        accessPath: "/simplefin",
        user: "synthetic-user",
        password: "synthetic-secret",
      }),
      { provider: "simplefin", householdId: "h", connectionId: "c" },
      key,
    ),
    new Date(at).toISOString(),
  );
  const db = new DatabaseSync(path);
  return {
    storage,
    key,
    path,
    db,
    close() {
      db.close();
      storage.close();
      key.fill(0);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
const response = () =>
  Response.json({
    connections: [{ conn_id: "institution", name: "Synthetic bank" }],
    errlist: [],
    accounts: [
      {
        id: "account",
        conn_id: "institution",
        name: "Synthetic checking",
        currency: "USD",
        balance: "123.45",
        "balance-date": at / 1000,
        transactions: [
          {
            id: "tx",
            amount: "-3.50",
            posted: at / 1000,
            pending: false,
            description: "synthetic-private-description",
          },
        ],
      },
    ],
  });

test("real workflow executes encrypted credential -> transport -> atomic SQLite commit; business replay bypasses engine TTL", async () => {
  const f = fixture();
  let calls = 0;
  const execute = createSimpleFinSyncExecutor({
    storage: f.storage,
    loadKey: () => f.key,
    now: () => at,
    transport: new SimpleFinTransport({
      fetchImpl: async (url, init) => {
        calls++;
        assert.equal(init?.method, "GET");
        const request = new URL(String(url));
        assert.equal(request.searchParams.get("version"), "2");
        assert.equal(
          Number(request.searchParams.get("end-date")) -
            Number(request.searchParams.get("start-date")),
          90 * 86400,
        );
        assert.equal(init?.redirect, "error");
        return response();
      },
    }),
  });
  const workflow = createSimpleFinSyncWorkflow(execute),
    runtime = createDurableWorkflowRuntime({
      databasePath: f.path,
      workflows: [workflow],
    });
  try {
    const first = await enqueueSimpleFinSync(runtime, workflow, input, {
      idempotencyKey: "first-engine-run",
    });
    await runtime.worker.tick();
    assert.deepEqual(await first.result(), {
      runId: "daily",
      state: "completed",
    });
    // A different engine run simulates re-dispatch after engine dedup expires/lost acknowledgement.
    const replay = await enqueueSimpleFinSync(runtime, workflow, input, {
      idempotencyKey: "new-engine-run",
    });
    await runtime.worker.tick();
    assert.deepEqual(await replay.result(), {
      runId: "daily",
      state: "completed",
    });
    assert.equal(calls, 1);
    assert.equal(
      f.db
        .prepare("SELECT count(*) AS n FROM provider_transaction_observations")
        .get()!.n,
      1,
    );
    const persisted = JSON.stringify([
      f.db.prepare("SELECT input,output,error FROM workflow_runs").all(),
      f.db.prepare("SELECT output,error FROM step_attempts").all(),
    ]);
    assert.ok(!persisted.includes("synthetic-secret"));
    assert.ok(!persisted.includes("synthetic-private-description"));
    assert.ok(!persisted.includes("123.45"));
  } finally {
    await runtime.stop();
    f.close();
  }
});

test("failed GET consumes an attempt; retry retains its original window and reserves again", async () => {
  const f = fixture();
  let clock = at,
    calls = 0;
  const windows: unknown[] = [];
  const execute = createSimpleFinSyncExecutor({
    storage: f.storage,
    loadKey: () => f.key,
    now: () => clock,
    transport: new SimpleFinTransport({
      fetchImpl: async (url) => {
        windows.push(String(url));
        if (++calls === 1) throw new Error("synthetic-secret raw error");
        return response();
      },
    }),
  });
  try {
    await assert.rejects(
      () => execute(input),
      (error) =>
        error instanceof Error && error.message === "SimpleFIN sync failed.",
    );
    clock += 3600000;
    assert.equal((await execute(input)).state, "completed");
    assert.deepEqual(windows[0], windows[1]);
    const states = f.db
      .prepare("SELECT state FROM provider_sync_attempts ORDER BY reserved_at")
      .all()
      .map((r) => r.state);
    assert.deepEqual(states, ["failed", "succeeded"]);
  } finally {
    f.close();
  }
});

test("bad encryption key fails before reservation or provider request", async () => {
  const f = fixture();
  let calls = 0;
  try {
    const execute = createSimpleFinSyncExecutor({
      storage: f.storage,
      loadKey: () => randomBytes(32),
      now: () => at,
      transport: new SimpleFinTransport({
        fetchImpl: async () => {
          calls++;
          return response();
        },
      }),
    });
    await assert.rejects(
      () => execute(input),
      /credential could not be opened/,
    );
    assert.equal(calls, 0);
    assert.equal(
      f.db.prepare("SELECT count(*) AS n FROM provider_sync_attempts").get()!.n,
      0,
    );
  } finally {
    f.close();
  }
});
