import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openStorage } from "../storage/index.ts";
import { createDurableWorkflowRuntime } from "./durable-workflows.ts";
import { createPushDeliveryWorkflow, enqueuePushDelivery } from "./push-workflow.ts";

test("push uses the shared SQLite engine, deduplicates dispatch slots and persists only safe summary", async () => {
  const dir = await mkdtemp(join(tmpdir(), "yc-push-workflow-"));
  const path = join(dir, "app.db");
  const app = openStorage({ path });
  app.close();
  let calls = 0;
  const workflow = createPushDeliveryWorkflow(async () => {
    calls++;
    return { claimed: 1, succeeded: 1, retried: 0, disabled: 0, privateExtra: "must-not-persist" };
  });
  const runtime = createDurableWorkflowRuntime({ databasePath: path, workflows: [workflow] });
  try {
    const first = await enqueuePushDelivery(runtime, workflow, 60000);
    const duplicate = await enqueuePushDelivery(runtime, workflow, 60001);
    assert.equal(first.workflowRun.id, duplicate.workflowRun.id);
    await runtime.worker.tick();
    assert.deepEqual(await first.result(), { claimed: 1, succeeded: 1, retried: 0, disabled: 0 });
    assert.equal(calls, 1);
    const db = new DatabaseSync(path);
    try {
      const rows = db.prepare("SELECT * FROM workflow_runs").all();
      assert.equal(JSON.stringify(rows).includes("must-not-persist"), false);
    } finally {
      db.close();
    }
  } finally {
    await runtime.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test("push step errors are sanitized before the workflow engine stores them", async () => {
  const dir = await mkdtemp(join(tmpdir(), "yc-push-workflow-error-"));
  const path = join(dir, "app.db");
  const workflow = createPushDeliveryWorkflow(async () => {
    throw new Error("private-endpoint-token");
  });
  const runtime = createDurableWorkflowRuntime({ databasePath: path, workflows: [workflow] });
  try {
    const handle = await enqueuePushDelivery(runtime, workflow, 0);
    await runtime.worker.tick();
    await assert.rejects(() => handle.result(), /Push delivery attempt failed/);
    const db = new DatabaseSync(path);
    try {
      for (const table of ["workflow_runs", "step_attempts"]) {
        const rows = db.prepare(`SELECT * FROM ${table}`).all();
        assert.equal(JSON.stringify(rows).includes("private-endpoint-token"), false);
      }
    } finally {
      db.close();
    }
  } finally {
    await runtime.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test("durable push retries a persisted intent after reopen without resending a completed receipt", async () => {
  const { createPushCredentialCrypto } = await import("./push-secrets.ts");
  const { createPushDeliveryService } = await import("./push-delivery.ts");
  const { createECDH, randomBytes } = await import("node:crypto");
  const dir = await mkdtemp(join(tmpdir(), "yc-push-receipt-"));
  const path = join(dir, "app.db");
  const crypto = createPushCredentialCrypto(randomBytes(32));
  const actor = { issuer: "https://synthetic.test", subject: "reader" };
  let store = openStorage({ path });
  store.createHousehold({ id: "synthetic", name: "Synthetic" });
  store.bootstrapMembership({ householdId: "synthetic", ...actor, role: "read-only", actor });
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  store
    .pushSubscriptions(crypto)
    .register({
      householdId: "synthetic",
      actor,
      deviceId: "device",
      endpoint: "https://push.example.test/token",
      p256dh: pair.getPublicKey().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
      enabled: true,
      privacyMode: "minimal",
      requestId: "register",
      now: new Date().toISOString(),
    });
  let now = 60000;
  let sends = 0;
  let status = 503;
  const makeService = () =>
    createPushDeliveryService({
      memberships: store,
      store: store.pushDelivery(crypto),
      nowMs: () => now,
      sender: {
        async send(_target, payload) {
          sends++;
          assert.equal(payload.title, "Yacht Club review");
          assert.equal(payload.body, "A household review is ready.");
          return { status };
        },
      },
    });
  let service = makeService();
  await service.enqueue({
    version: 1,
    householdId: "synthetic",
    notificationId: "event",
    recipient: actor,
    deviceIds: ["device"],
    title: "Private synthetic detail",
    body: "Must be redacted",
    path: "/paycheck-reviews",
  });
  let workflow = createPushDeliveryWorkflow(() => service.deliverPending());
  let runtime = createDurableWorkflowRuntime({ databasePath: path, workflows: [workflow] });
  try {
    const first = await enqueuePushDelivery(runtime, workflow, now);
    await runtime.worker.tick();
    assert.equal((await first.result()).retried, 1);
    await runtime.stop();
    store.close();
    store = openStorage({ path });
    service = makeService();
    status = 201;
    now += 3600000;
    workflow = createPushDeliveryWorkflow(() => service.deliverPending());
    runtime = createDurableWorkflowRuntime({ databasePath: path, workflows: [workflow] });
    const retry = await enqueuePushDelivery(runtime, workflow, now);
    await runtime.worker.tick();
    assert.equal((await retry.result()).succeeded, 1);
    assert.equal(sends, 2);
    now += 25 * 3600000;
    const later = await enqueuePushDelivery(runtime, workflow, now);
    await runtime.worker.tick();
    assert.equal((await later.result()).claimed, 0);
    assert.equal(sends, 2);
  } finally {
    await runtime.stop();
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
