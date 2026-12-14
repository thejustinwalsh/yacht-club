export const patchConversationStorageKey = "yacht.patch.conversation.v1";
export const patchConversationTtlMs = 30 * 60 * 1000;
export const patchConversationMaxAgeMs = 2 * 60 * 60 * 1000;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type PatchConversationRecord = Readonly<{
  conversationId: string;
  startedAt: number;
  expiresAt: number;
}>;
export type PatchConversationSessionStatus =
  | Readonly<{ state: "none" }>
  | Readonly<{ state: "active"; conversationId: string; startedAt: number; expiresAt: number }>
  | Readonly<{ state: "expired"; conversationId: string }>;

function isConversationId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,15}$/.test(value);
}

export function inspectPatchConversationSession(
  storage: StorageLike = localStorage,
  now = Date.now(),
): PatchConversationSessionStatus {
  try {
    const stored = storage.getItem(patchConversationStorageKey);
    if (!stored) return { state: "none" };
    const record: unknown = JSON.parse(stored);
    if (
      typeof record === "object" &&
      record !== null &&
      "conversationId" in record &&
      isConversationId(record.conversationId) &&
      "startedAt" in record &&
      typeof record.startedAt === "number" &&
      Number.isFinite(record.startedAt) &&
      "expiresAt" in record &&
      typeof record.expiresAt === "number" &&
      Number.isFinite(record.expiresAt)
    ) {
      if (record.startedAt + patchConversationMaxAgeMs <= now || record.expiresAt <= now) {
        storage.removeItem(patchConversationStorageKey);
        return { state: "expired", conversationId: record.conversationId };
      }
      return {
        state: "active",
        conversationId: record.conversationId,
        startedAt: record.startedAt,
        expiresAt: record.expiresAt,
      };
    }
    storage.removeItem(patchConversationStorageKey);
  } catch {
    try {
      storage.removeItem(patchConversationStorageKey);
    } catch {
      // Browser storage is an optional resume aid.
    }
  }
  return { state: "none" };
}

export function readPatchConversationId(
  storage: StorageLike = localStorage,
  now = Date.now(),
): string | undefined {
  const session = inspectPatchConversationSession(storage, now);
  return session.state === "active" ? session.conversationId : undefined;
}

export function rememberPatchConversationId(
  conversationId: string,
  storage: StorageLike = localStorage,
  now = Date.now(),
): void {
  if (!isConversationId(conversationId)) return;
  try {
    const previous = inspectPatchConversationSession(storage, now);
    const startedAt =
      previous.state === "active" && previous.conversationId === conversationId
        ? previous.startedAt
        : now;
    const expiresAt = Math.min(now + patchConversationTtlMs, startedAt + patchConversationMaxAgeMs);
    if (expiresAt <= now) return;
    const record: PatchConversationRecord = { conversationId, startedAt, expiresAt };
    storage.setItem(patchConversationStorageKey, JSON.stringify(record));
  } catch {
    // Browser storage is an optional resume aid.
  }
}

export function forgetPatchConversationId(storage: StorageLike = localStorage): void {
  try {
    storage.removeItem(patchConversationStorageKey);
  } catch {
    // Browser storage is an optional resume aid.
  }
}

export async function requestPatchConversationDismissal(
  conversationId: string | undefined,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!isConversationId(conversationId)) return;
  try {
    await fetcher("/api/assistant/chat", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "dismiss", conversationId }),
    });
  } catch {
    // The server's expiry is the fallback when a best-effort dismissal cannot arrive.
  }
}
