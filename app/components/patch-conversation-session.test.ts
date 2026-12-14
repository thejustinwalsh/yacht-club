import assert from "node:assert/strict";
import test from "node:test";

import {
  forgetPatchConversationId,
  patchConversationStorageKey,
  patchConversationMaxAgeMs,
  patchConversationTtlMs,
  readPatchConversationId,
  rememberPatchConversationId,
  requestPatchConversationDismissal,
} from "./patch-conversation-session.ts";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

test("conversation metadata expires after 30 idle minutes, capped at two hours", () => {
  const storage = memoryStorage();
  rememberPatchConversationId("419", storage, 1_000);
  const saved = JSON.parse(storage.values.get(patchConversationStorageKey) ?? "null");
  assert.deepEqual(saved, {
    conversationId: "419",
    startedAt: 1_000,
    expiresAt: 1_000 + patchConversationTtlMs,
  });
  assert.equal(readPatchConversationId(storage, 1_000 + patchConversationTtlMs - 1), "419");
  rememberPatchConversationId("419", storage, 1_000 + patchConversationTtlMs - 1);
  rememberPatchConversationId("419", storage, 1_000 + 2 * patchConversationTtlMs - 2);
  rememberPatchConversationId("419", storage, 1_000 + 3 * patchConversationTtlMs - 3);
  const refreshed = JSON.parse(storage.values.get(patchConversationStorageKey) ?? "null");
  assert.equal(refreshed.startedAt, 1_000);
  assert.equal(refreshed.expiresAt, 1_000 + patchConversationMaxAgeMs - 3);
  assert.equal(readPatchConversationId(storage, 1_000 + patchConversationMaxAgeMs), undefined);
  assert.equal(storage.values.has(patchConversationStorageKey), false);

  storage.setItem(patchConversationStorageKey, "42");
  assert.equal(readPatchConversationId(storage), undefined);
  assert.equal(storage.values.has(patchConversationStorageKey), false);
});

test("conversation dismissal clears resumable metadata and sends only the dismiss request", async () => {
  const storage = memoryStorage();
  rememberPatchConversationId("57", storage);
  const conversationId = readPatchConversationId(storage);
  forgetPatchConversationId(storage);
  assert.equal(storage.values.size, 0);

  let request: Request | undefined;
  await requestPatchConversationDismissal(conversationId, async (input, init) => {
    request = new Request(
      new URL(input instanceof Request ? input.url : input, "https://yacht.localhost"),
      init,
    );
    return new Response(null, { status: 204 });
  });
  assert.equal(request?.method, "POST");
  assert.equal(request?.cache, "no-store");
  assert.equal(request?.credentials, "same-origin");
  assert.equal(request?.keepalive, true);
  assert.deepEqual(await request?.json(), { action: "dismiss", conversationId: "57" });
});
