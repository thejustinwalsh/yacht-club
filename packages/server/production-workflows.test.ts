import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { randomBytes, createECDH } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { startProductionWorkflows } from "./production-workflows.ts";
import { openStorage } from "../storage/index.ts";
import { createPushCredentialCrypto } from "./push-secrets.ts";

test("production worker starts with mounted push secrets and a shared migrated database", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yc-production-push-"));
  const databasePath = join(directory, "household.sqlite");
  const keyPath = join(directory, "push.key");
  const vapidPath = join(directory, "vapid.json");
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  const scalar = pair.getPrivateKey();
  const privateKey = Buffer.concat([Buffer.alloc(32 - scalar.length), scalar]);
  await writeFile(keyPath, randomBytes(32).toString("base64"), { mode: 0o600 });
  await writeFile(
    vapidPath,
    JSON.stringify({
      subject: "mailto:synthetic@example.test",
      publicKey: pair.getPublicKey().toString("base64url"),
      privateKey: privateKey.toString("base64url"),
    }),
    { mode: 0o600 },
  );
  try {
    const running = await startProductionWorkflows({
      YACHT_DATABASE_PATH: databasePath,
      YACHT_PUSH_KEY_FILE: keyPath,
      YACHT_PUSH_VAPID_FILE: vapidPath,
    });
    await running.stop();
    const db = new DatabaseSync(databasePath);
    try {
      assert.equal(
        db.prepare("SELECT count(*) AS count FROM push_notification_deliveries").get()?.count,
        0,
      );
      assert.equal(db.prepare("SELECT count(*) AS count FROM workflow_runs").get()?.count, 0);
      assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
      db.prepare("INSERT INTO durable_runtime_state(key,blocked_until_ms) VALUES('restore',?)").run(
        Date.now() + 86400000,
      );
    } finally {
      db.close();
    }
    const held = await startProductionWorkflows({
      YACHT_DATABASE_PATH: databasePath,
      YACHT_PUSH_KEY_FILE: keyPath,
      YACHT_PUSH_VAPID_FILE: vapidPath,
    });
    await held.stop();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("production tick reconciles and delivers a current plan proposal through the durable outbox", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yc-production-planning-push-"));
  const databasePath = join(directory, "household.sqlite");
  const keyPath = join(directory, "push.key");
  const vapidPath = join(directory, "vapid.json");
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  const scalar = pair.getPrivateKey();
  const privateKey = Buffer.concat([Buffer.alloc(32 - scalar.length), scalar]);
  const encryptionKey = randomBytes(32);
  await writeFile(keyPath, encryptionKey.toString("base64"), { mode: 0o600 });
  await writeFile(
    vapidPath,
    JSON.stringify({
      subject: "mailto:synthetic@example.test",
      publicKey: pair.getPublicKey().toString("base64url"),
      privateKey: privateKey.toString("base64url"),
    }),
    { mode: 0o600 },
  );

  const owner = { issuer: "https://access.synthetic.test", subject: "owner" };
  const now = new Date().toISOString();
  const storage = openStorage({ path: databasePath });
  storage.createHousehold({ id: "synthetic-home", name: "Synthetic household" });
  storage.bootstrapMembership({
    householdId: "synthetic-home",
    ...owner,
    role: "owner",
    actor: owner,
  });
  storage.pushSubscriptions(createPushCredentialCrypto(encryptionKey)).register({
    householdId: "synthetic-home",
    actor: owner,
    deviceId: "synthetic-device",
    endpoint: "https://push.synthetic.test/device",
    p256dh: Buffer.alloc(65, 1).toString("base64url"),
    auth: Buffer.alloc(16, 2).toString("base64url"),
    enabled: true,
    privacyMode: "minimal",
    requestId: "synthetic-subscription",
    now,
  });
  storage.patchPlanning().createProposal({
    proposalId: "synthetic-proposal",
    requestId: "synthetic-proposal-request",
    householdId: "synthetic-home",
    proposer: { issuer: owner.issuer, subject: "agent" },
    sessionId: "synthetic-session",
    sourceRevisions: { goalPolicy: null, householdStrategy: null, setup: null },
    action: {
      kind: "goal",
      operation: "create",
      resourceId: "synthetic-goal",
      record: {
        id: "synthetic-goal",
        label: "Synthetic goal",
        target: { currency: "USD", minor: "100" },
        targetOn: null,
        priority: 1,
        source: "household-proposal",
      },
    },
    createdAt: now,
  });
  storage.close();

  const sent: unknown[] = [];
  let running: Awaited<ReturnType<typeof startProductionWorkflows>> | undefined;
  try {
    running = await startProductionWorkflows(
      {
        YACHT_DATABASE_PATH: databasePath,
        YACHT_PUSH_KEY_FILE: keyPath,
        YACHT_PUSH_VAPID_FILE: vapidPath,
      },
      {
        pushSender: {
          async send(_target, payload) {
            sent.push(payload);
            return { status: 201 };
          },
        },
      },
    );
    const database = new DatabaseSync(databasePath);
    try {
      const deadline = Date.now() + 4_000;
      let state: string | undefined;
      while (Date.now() < deadline) {
        state = (
          database.prepare("SELECT state FROM push_notification_deliveries").get() as
            | { state?: string }
            | undefined
        )?.state;
        if (state === "succeeded") break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(state, "succeeded");
      assert.equal(sent.length, 1);
      const payload = sent[0] as { title: string; body: string; path: string };
      assert.equal(payload.title, "Yacht Club review");
      assert.equal(payload.body, "A household review is ready.");
      assert.equal(payload.path, "/plan-requests?proposal=synthetic-proposal");
      assert.match(
        (sent[0] as { notificationId: string }).notificationId,
        /^patch-planning-review:/,
      );
      assert.equal(
        database.prepare("SELECT count(*) AS count FROM push_notification_intents").get()?.count,
        1,
      );
    } finally {
      database.close();
    }
  } finally {
    await running?.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
