import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type {
  SqliteDatabase,
  SqliteStatement,
  SqliteValue,
} from "@earendil-works/pi-durable/storage/sqlite";
import {
  createPatchSessionRetention,
  PATCH_SESSION_IDLE_TIMEOUT_MS,
  PATCH_SESSION_MAX_LIFETIME_MS,
  type PatchSessionIdentity,
} from "./patch-session-retention.ts";

function fixture() {
  const native = new DatabaseSync(":memory:");
  const db: SqliteDatabase = {
    exec: (sql) => native.exec(sql),
    prepare: (sql) => {
      const statement = native.prepare(sql);
      return {
        run: (...params: SqliteValue[]) => {
          statement.run(...params);
        },
        get: <T extends object>(...params: SqliteValue[]) =>
          statement.get(...params) as T | undefined,
        all: <T extends object>(...params: SqliteValue[]) => statement.all(...params) as T[],
      } satisfies SqliteStatement;
    },
    transaction: <T>(callback: () => T) => {
      native.exec("BEGIN IMMEDIATE");
      try {
        const result = callback();
        native.exec("COMMIT");
        return result;
      } catch (error) {
        native.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => native.close(),
  };
  native.exec(`
    CREATE TABLE record_ids (id INTEGER PRIMARY KEY, record_type TEXT NOT NULL);
    CREATE TABLE conversations (id INTEGER PRIMARY KEY, owner_conversation_id INTEGER, owner_task_id INTEGER, record TEXT NOT NULL);
    CREATE TABLE entries (id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL, head INTEGER, commit_seq INTEGER NOT NULL, record TEXT NOT NULL);
    CREATE TABLE tasks (id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, abort_requested INTEGER NOT NULL, background INTEGER NOT NULL, record TEXT NOT NULL);
    CREATE TABLE submissions (id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL, request_id TEXT, status TEXT NOT NULL, record TEXT NOT NULL);
    CREATE TABLE documents (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, family INTEGER NOT NULL, key_value TEXT NOT NULL, scope_kind TEXT NOT NULL, owner_id INTEGER NOT NULL, created_at INTEGER NOT NULL, retired_at INTEGER, record TEXT NOT NULL);
    CREATE TABLE document_revisions (document_id INTEGER NOT NULL, seq INTEGER NOT NULL, kind TEXT NOT NULL, version INTEGER NOT NULL, content TEXT NOT NULL, PRIMARY KEY(document_id, seq));
    CREATE TABLE financial_records (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
  `);
  return { db, native };
}

const alice: PatchSessionIdentity = { householdId: "house-1", issuer: "issuer", subject: "alice" };

function addConversation(native: DatabaseSync, id: number, identity?: PatchSessionIdentity) {
  native
    .prepare("INSERT INTO conversations VALUES (?, NULL, NULL, ?)")
    .run(id, JSON.stringify({ id, owner: { kind: "ownerless" } }));
  native.prepare("INSERT INTO record_ids VALUES (?, 'conversation')").run(id);
  if (identity) {
    native.prepare("INSERT INTO documents VALUES (?, ?, 0, '', 'conversation', ?, 1, NULL, ?)").run(
      id + 1000,
      JSON.stringify("yacht.patch.conversation-scope"),
      id,
      JSON.stringify({
        kind: "yacht.patch.conversation-scope",
        scope: { kind: "conversation", conversationId: id },
        version: 1,
      }),
    );
    native
      .prepare("INSERT INTO document_revisions VALUES (?, 1, 'base', 1, ?)")
      .run(
        id + 1000,
        JSON.stringify({ ...identity, initialRequestId: "req", initialInputDigest: "digest" }),
      );
    native.prepare("INSERT INTO record_ids VALUES (?, 'document')").run(id + 1000);
  }
}

test("purges a dismissed Patch conversation and linked records while preserving unrelated data", async () => {
  const { db, native } = fixture();
  let time = 100_000;
  const retention = createPatchSessionRetention(db, { now: () => time });
  addConversation(native, 1, alice);
  native.prepare("INSERT INTO entries VALUES (2, 1, NULL, 1, '{}')").run();
  native.prepare("INSERT INTO record_ids VALUES (2, 'entry')").run();
  native.prepare("INSERT INTO tasks VALUES (3, 1, 'turn', 'terminal', 0, 0, '{}')").run();
  native.prepare("INSERT INTO record_ids VALUES (3, 'task')").run();
  native.prepare("INSERT INTO submissions VALUES (4, 1, 'r', 'done', '{}')").run();
  native.prepare("INSERT INTO record_ids VALUES (4, 'submission')").run();
  native
    .prepare("INSERT INTO documents VALUES (5, ?, 1, 'key', 'conversation', 1, 1, NULL, '{}')")
    .run(JSON.stringify("yacht.patch.turn-receipt"));
  native.prepare("INSERT INTO document_revisions VALUES (5, 1, 'base', 1, '{}')").run();
  native.prepare("INSERT INTO record_ids VALUES (5, 'document')").run();
  native
    .prepare("INSERT INTO documents VALUES (6, ?, 1, 'key', 'session', 999, 1, NULL, '{}')")
    .run(JSON.stringify("yacht.patch.request-receipt"));
  native
    .prepare("INSERT INTO document_revisions VALUES (6, 1, 'base', 1, ?)")
    .run(JSON.stringify({ conversationId: "1", ...alice, inputDigest: "x" }));
  native.prepare("INSERT INTO record_ids VALUES (6, 'document')").run();
  addConversation(native, 10, { ...alice, subject: "bob" });
  addConversation(native, 20);
  native.prepare("INSERT INTO financial_records VALUES (1, 'synthetic')").run();

  retention.track("1", alice);
  assert.equal(retention.dismiss("1", alice), true);
  assert.equal(await retention.sweep(), 1);
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM conversations WHERE id=1").get()?.count,
    0,
  );
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM entries WHERE conversation_id=1").get()?.count,
    0,
  );
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM tasks WHERE conversation_id=1").get()?.count,
    0,
  );
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM submissions WHERE conversation_id=1").get()
      ?.count,
    0,
  );
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM documents WHERE id IN (5,6,1001)").get()?.count,
    0,
  );
  assert.equal(
    native
      .prepare("SELECT COUNT(*) AS count FROM document_revisions WHERE document_id IN (5,6,1001)")
      .get()?.count,
    0,
  );
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM record_ids WHERE id IN (1,2,3,4,5,6,1001)").get()
      ?.count,
    0,
  );
  assert.equal(native.prepare("SELECT COUNT(*) AS count FROM conversations").get()?.count, 2);
  assert.equal(native.prepare("SELECT COUNT(*) AS count FROM financial_records").get()?.count, 1);
  assert.equal(time, 100_000);
  await db.close();
});

test("skips active tasks and pending submissions until they are quiescent", async () => {
  const { db, native } = fixture();
  const retention = createPatchSessionRetention(db, { now: () => 5_000 });
  addConversation(native, 1, alice);
  native.prepare("INSERT INTO tasks VALUES (3, 1, 'turn', 'running', 0, 0, '{}')").run();
  retention.dismiss("1", alice);
  assert.equal(await retention.sweep(), 0);
  native.prepare("UPDATE tasks SET status='terminal' WHERE id=3").run();
  native.prepare("INSERT INTO submissions VALUES (4, 1, 'r', 'queued', '{}')").run();
  assert.equal(await retention.sweep(), 0);
  native.prepare("UPDATE submissions SET status='done' WHERE id=4").run();
  assert.equal(await retention.sweep(), 1);
  await db.close();
});

test("restart recovery honors idle expiry and the two-hour lifetime", async () => {
  const { db, native } = fixture();
  let time = 1_000;
  addConversation(native, 1, alice);
  let retention = createPatchSessionRetention(db, { now: () => time });
  retention.track("1", alice);
  time += PATCH_SESSION_IDLE_TIMEOUT_MS - 1;
  retention = createPatchSessionRetention(db, { now: () => time });
  assert.equal(retention.resume("1", alice), true);
  time += PATCH_SESSION_IDLE_TIMEOUT_MS;
  retention = createPatchSessionRetention(db, { now: () => time });
  assert.equal(retention.resume("1", alice), false);
  assert.equal(retention.resume("1", { ...alice, subject: "intruder" }), false);
  await db.close();
});

test("legacy Patch scopes receive a fresh bootstrap grace and lifetime bound", async () => {
  const { db, native } = fixture();
  let time = 2_000;
  addConversation(native, 1, alice);
  const retention = createPatchSessionRetention(db, { now: () => time });
  assert.equal(retention.resume("1", alice), true);
  time += PATCH_SESSION_MAX_LIFETIME_MS;
  assert.equal(await retention.sweep(), 1);
  await db.close();
});

test("dismiss requires the exact saved identity and hard lifetime caps active reconnects", async () => {
  const { db, native } = fixture();
  let time = 10_000;
  addConversation(native, 1, alice);
  const retention = createPatchSessionRetention(db, {
    now: () => time,
    idleTimeoutMs: 10,
    maxLifetimeMs: 25,
  });
  retention.track("1", alice);
  assert.equal(retention.dismiss("1", { ...alice, subject: "other" }), false);
  assert.equal(retention.resume("1", alice), true);
  time += 9;
  assert.equal(retention.resume("1", alice), true);
  time += 9;
  assert.equal(retention.resume("1", alice), true);
  time += 8;
  assert.equal(retention.resume("1", alice), false);
  assert.equal(await retention.sweep(), 1);
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM conversations WHERE id=1").get()?.count,
    0,
  );
  await db.close();
});
