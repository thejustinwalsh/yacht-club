import type { SqliteDatabase } from "@earendil-works/pi-durable/storage/sqlite";

export const PATCH_SESSION_IDLE_TIMEOUT_MS = 30 * 60_000;
export const PATCH_SESSION_MAX_LIFETIME_MS = 2 * 60 * 60_000;
const SCOPE_KIND = "yacht.patch.conversation-scope";
const REQUEST_RECEIPT_KIND = "yacht.patch.request-receipt";

export type PatchSessionIdentity = Readonly<{
  householdId: string;
  issuer: string;
  subject: string;
}>;

type StoredSession = {
  conversation_id: number;
  household_id: string;
  issuer: string;
  subject: string;
  last_activity: number;
  started_at: number;
  ended: number;
};
type ScopeDocument = {
  id: number;
  owner_id: number;
  record: string;
};
type ReceiptDocument = {
  id: number;
  owner_id: number;
  record: string;
  content: string | null;
  content_kind: string | null;
};

function parseObject(text: string | null): Record<string, unknown> | undefined {
  if (!text) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function matchesIdentity(
  value: {
    householdId?: unknown;
    household_id?: unknown;
    issuer?: unknown;
    subject?: unknown;
  },
  identity: PatchSessionIdentity,
): boolean {
  return (
    (value.householdId ?? value.household_id) === identity.householdId &&
    value.issuer === identity.issuer &&
    value.subject === identity.subject
  );
}

function readScope(
  db: SqliteDatabase,
  id: number,
): { id: number; identity: PatchSessionIdentity } | undefined {
  const row = db
    .prepare(
      "SELECT id, owner_id, record FROM documents WHERE kind = ? AND scope_kind = 'conversation' AND owner_id = ? AND retired_at IS NULL ORDER BY created_at DESC LIMIT 1",
    )
    .get<ScopeDocument>(JSON.stringify(SCOPE_KIND), id);
  if (!row) return undefined;
  const record = parseObject(row.record);
  const value = db
    .prepare(
      "SELECT content, kind FROM document_revisions WHERE document_id = ? ORDER BY seq DESC LIMIT 1",
    )
    .get<{ content: string; kind: string }>(row.id);
  if (!value || value.kind !== "base") return undefined;
  const scope = parseObject(value.content);
  if (!record || record.kind !== SCOPE_KIND || !scope) return undefined;
  const recordScope = parseObject(JSON.stringify(record.scope));
  if (
    recordScope?.kind !== "conversation" ||
    Number(recordScope.conversationId) !== id ||
    row.owner_id !== id
  )
    return undefined;
  if (
    typeof scope.householdId !== "string" ||
    typeof scope.issuer !== "string" ||
    typeof scope.subject !== "string"
  )
    return undefined;
  return {
    id: row.owner_id,
    identity: { householdId: scope.householdId, issuer: scope.issuer, subject: scope.subject },
  };
}

function ensureSchema(db: SqliteDatabase): void {
  db.exec(`CREATE TABLE IF NOT EXISTS yacht_patch_sessions (
    conversation_id INTEGER PRIMARY KEY,
    household_id TEXT NOT NULL,
    issuer TEXT NOT NULL,
    subject TEXT NOT NULL,
    last_activity INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    ended INTEGER NOT NULL CHECK (ended IN (0, 1))
  ) STRICT`);
}

/** Retention bookkeeping and narrowly scoped physical purge over Pi's own SQLite façade. */
export function createPatchSessionRetention(
  db: SqliteDatabase,
  options: { now?: () => number; idleTimeoutMs?: number; maxLifetimeMs?: number } = {},
) {
  ensureSchema(db);
  const now = options.now ?? Date.now;
  const idleTimeoutMs = options.idleTimeoutMs ?? PATCH_SESSION_IDLE_TIMEOUT_MS;
  const maxLifetimeMs = options.maxLifetimeMs ?? PATCH_SESSION_MAX_LIFETIME_MS;

  function session(id: string): StoredSession | undefined {
    const numericId = Number(id);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) return undefined;
    return db
      .prepare(
        "SELECT conversation_id, household_id, issuer, subject, last_activity, started_at, ended FROM yacht_patch_sessions WHERE conversation_id = ?",
      )
      .get<StoredSession>(numericId);
  }

  function track(id: string, identity: PatchSessionIdentity): void {
    const numericId = Number(id);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) return;
    const scope = readScope(db, numericId);
    if (!scope || !matchesIdentity(scope.identity, identity)) return;
    db.prepare(`INSERT INTO yacht_patch_sessions (conversation_id, household_id, issuer, subject, last_activity, started_at, ended)
      VALUES (?, ?, ?, ?, ?, ?, 0)
      ON CONFLICT(conversation_id) DO UPDATE SET household_id=excluded.household_id, issuer=excluded.issuer,
      subject=excluded.subject, last_activity=excluded.last_activity, ended=0`).run(
      numericId,
      identity.householdId,
      identity.issuer,
      identity.subject,
      now(),
      now(),
    );
  }

  function resume(id: string, identity: PatchSessionIdentity): boolean {
    const numericId = Number(id);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) return false;
    let saved = session(id);
    if (!saved) {
      const scope = readScope(db, numericId);
      if (!scope || !matchesIdentity(scope.identity, identity)) return false;
      db.prepare(`INSERT OR IGNORE INTO yacht_patch_sessions
        (conversation_id, household_id, issuer, subject, last_activity, started_at, ended) VALUES (?, ?, ?, ?, ?, ?, 0)`).run(
        numericId,
        identity.householdId,
        identity.issuer,
        identity.subject,
        now(),
        now(),
      );
      saved = session(id);
    }
    if (!saved || saved.ended || !matchesIdentity(saved, identity)) return false;
    if (now() - saved.last_activity >= idleTimeoutMs || now() - saved.started_at >= maxLifetimeMs) {
      db.prepare("UPDATE yacht_patch_sessions SET ended=1 WHERE conversation_id=?").run(numericId);
      return false;
    }
    const scope = readScope(db, numericId);
    if (!scope || !matchesIdentity(scope.identity, identity)) return false;
    db.prepare("UPDATE yacht_patch_sessions SET last_activity=? WHERE conversation_id=?").run(
      now(),
      numericId,
    );
    return true;
  }

  function dismiss(id: string, identity: PatchSessionIdentity): boolean {
    const numericId = Number(id);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) return false;
    const scope = readScope(db, numericId);
    if (!scope || !matchesIdentity(scope.identity, identity)) return false;
    const saved = session(id);
    if (saved && !matchesIdentity(saved, identity)) return false;
    db.prepare(`INSERT INTO yacht_patch_sessions (conversation_id, household_id, issuer, subject, last_activity, started_at, ended)
      VALUES (?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(conversation_id) DO UPDATE SET ended=1`).run(
      numericId,
      identity.householdId,
      identity.issuer,
      identity.subject,
      now(),
      now(),
    );
    return true;
  }

  async function sweep(): Promise<number> {
    const at = now();
    const legacy = db
      .prepare(`SELECT d.id, d.owner_id, d.record, r.content, r.kind
      FROM documents d JOIN document_revisions r ON r.document_id=d.id
      WHERE d.kind=? AND d.scope_kind='conversation' AND d.retired_at IS NULL
      AND r.seq=(SELECT MAX(r2.seq) FROM document_revisions r2 WHERE r2.document_id=d.id)`)
      .all<ScopeDocument & { content: string; kind: string }>(JSON.stringify(SCOPE_KIND));
    for (const row of legacy) {
      const scope = row.kind === "base" ? parseObject(row.content) : undefined;
      if (
        !scope ||
        typeof scope.householdId !== "string" ||
        typeof scope.issuer !== "string" ||
        typeof scope.subject !== "string"
      )
        continue;
      db.prepare(`INSERT OR IGNORE INTO yacht_patch_sessions
        (conversation_id, household_id, issuer, subject, last_activity, started_at, ended) VALUES (?, ?, ?, ?, ?, ?, 0)`).run(
        row.owner_id,
        scope.householdId,
        scope.issuer,
        scope.subject,
        at,
        at,
      );
    }

    const candidates = db
      .prepare(`SELECT conversation_id, household_id, issuer, subject, last_activity, started_at, ended
      FROM yacht_patch_sessions WHERE ended=1 OR last_activity <= ? OR started_at <= ?`)
      .all<StoredSession>(at - idleTimeoutMs, at - maxLifetimeMs);
    let removed = 0;
    for (const candidate of candidates) {
      const id = candidate.conversation_id;
      const owner = readScope(db, id);
      const identity = {
        householdId: candidate.household_id,
        issuer: candidate.issuer,
        subject: candidate.subject,
      };
      if (!owner || !matchesIdentity(owner.identity, identity)) continue;
      const deleted = await db.transaction(() => {
        const child = db
          .prepare(
            "SELECT id FROM conversations WHERE owner_conversation_id=? OR owner_task_id IN (SELECT id FROM tasks WHERE conversation_id=?) LIMIT 1",
          )
          .get<{ id: number }>(id, id);
        if (child) return false;
        const activeTask = db
          .prepare("SELECT id FROM tasks WHERE conversation_id=? AND status <> 'terminal' LIMIT 1")
          .get<{ id: number }>(id);
        if (activeTask) return false;
        const pendingSubmission = db
          .prepare(
            "SELECT id FROM submissions WHERE conversation_id=? AND status IN ('queued','placed') LIMIT 1",
          )
          .get<{ id: number }>(id);
        if (pendingSubmission) return false;
        const taskIds = db
          .prepare("SELECT id FROM tasks WHERE conversation_id=?")
          .all<{ id: number }>(id)
          .map((row) => row.id);
        const docs = db
          .prepare(`SELECT id FROM documents WHERE
          (scope_kind='conversation' AND owner_id=?) OR (scope_kind='task' AND owner_id IN (SELECT id FROM tasks WHERE conversation_id=?))`)
          .all<{ id: number }>(id, id);
        const docIds = new Set<number>(docs.map((row) => row.id));
        const receipts = db
          .prepare(`SELECT d.id, d.record, r.content, r.kind AS content_kind FROM documents d
          LEFT JOIN document_revisions r ON r.document_id=d.id AND r.seq=(SELECT MAX(r2.seq) FROM document_revisions r2 WHERE r2.document_id=d.id)
          WHERE d.kind=? AND d.scope_kind='session' AND d.retired_at IS NULL`)
          .all<ReceiptDocument>(JSON.stringify(REQUEST_RECEIPT_KIND));
        for (const receipt of receipts) {
          if (receipt.content_kind !== "base") continue;
          const value = parseObject(receipt.content);
          if (value?.conversationId === String(id) && matchesIdentity(value, identity))
            docIds.add(receipt.id);
        }
        for (const taskId of taskIds) {
          db.prepare("DELETE FROM record_ids WHERE id=? AND record_type='task'").run(taskId);
        }
        const entryIds = db
          .prepare("SELECT id FROM entries WHERE conversation_id=?")
          .all<{ id: number }>(id);
        for (const entry of entryIds)
          db.prepare("DELETE FROM record_ids WHERE id=? AND record_type='entry'").run(entry.id);
        const submissionIds = db
          .prepare("SELECT id FROM submissions WHERE conversation_id=?")
          .all<{ id: number }>(id);
        for (const submission of submissionIds)
          db.prepare("DELETE FROM record_ids WHERE id=? AND record_type='submission'").run(
            submission.id,
          );
        for (const docId of docIds) {
          db.prepare("DELETE FROM document_revisions WHERE document_id=?").run(docId);
          db.prepare("DELETE FROM documents WHERE id=?").run(docId);
          db.prepare("DELETE FROM record_ids WHERE id=? AND record_type='document'").run(docId);
        }
        db.prepare("DELETE FROM entries WHERE conversation_id=?").run(id);
        db.prepare("DELETE FROM submissions WHERE conversation_id=?").run(id);
        db.prepare("DELETE FROM tasks WHERE conversation_id=?").run(id);
        db.prepare("DELETE FROM conversations WHERE id=?").run(id);
        db.prepare("DELETE FROM record_ids WHERE id=? AND record_type='conversation'").run(id);
        db.prepare("DELETE FROM yacht_patch_sessions WHERE conversation_id=?").run(id);
        return true;
      });
      if (deleted) removed++;
    }
    return removed;
  }

  function inspect(
    id: string,
    identity: Pick<PatchSessionIdentity, "issuer" | "subject"> & { householdId?: string },
  ) {
    const saved = session(id);
    const scope = readScope(db, Number(id));
    const scopedIdentity = {
      ...identity,
      householdId: identity.householdId ?? saved?.household_id ?? "",
    };
    if (
      !saved ||
      saved.ended ||
      !scope ||
      !matchesIdentity(saved, scopedIdentity) ||
      !matchesIdentity(scope.identity, scopedIdentity) ||
      now() - saved.last_activity >= idleTimeoutMs ||
      now() - saved.started_at >= maxLifetimeMs
    )
      return null;
    return {
      id,
      householdId: saved.household_id,
      issuer: saved.issuer,
      subject: saved.subject,
      startedAt: saved.started_at,
      lastActivityAt: saved.last_activity,
      ended: false,
    };
  }
  return { track, resume, dismiss, sweep, inspect };
}
