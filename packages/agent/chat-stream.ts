import type { ChatTextUpdate } from "./patch-text-projection.ts";
/** Events emitted by the bounded browser assistant endpoint. */
export type ChatStreamEvent =
  | Readonly<{ type: "text-delta"; text: string }>
  | Readonly<{ type: "done" }>
  | Readonly<{ type: "error"; message: string }>;

export type ChatStreamOptions = Readonly<{
  signal?: AbortSignal;
  maxChunkCharacters?: number;
  maxEventCharacters?: number;
  maxTotalCharacters?: number;
}>;

const DEFAULT_CHUNK = 16_000;
const DEFAULT_EVENT = DEFAULT_CHUNK * 6 + 128;
const DEFAULT_TOTAL = 120_000;
const STREAM_ERROR = "Patch could not finish right now.";

function abortError(): DOMException {
  return new DOMException("The request was aborted.", "AbortError");
}

function fail(): Error {
  return new Error(STREAM_ERROR);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function parseEvent(line: string, maxChunk: number): ChatStreamEvent {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    throw fail();
  }
  if (!isRecord(value) || typeof value.type !== "string") throw fail();
  if (value.type === "text-delta") {
    if (
      !hasOnlyKeys(value, ["type", "text"]) ||
      typeof value.text !== "string" ||
      value.text.length > maxChunk
    )
      throw fail();
    return { type: "text-delta", text: value.text };
  }
  if (value.type === "done") {
    if (!hasOnlyKeys(value, ["type"])) throw fail();
    return { type: "done" };
  }
  if (value.type === "error") {
    if (
      !hasOnlyKeys(value, ["type", "message"]) ||
      typeof value.message !== "string" ||
      value.message.length > maxChunk
    )
      throw fail();
    // Provider details and model-generated instructions never cross this boundary.
    return { type: "error", message: STREAM_ERROR };
  }
  throw fail();
}

/**
 * Parse the application's NDJSON response into text deltas. The parser owns
 * the reader and cancels it on abort, malformed input, or early iterator exit.
 */
export async function* parseChatStream(
  body: ReadableStream<Uint8Array> | null,
  options: ChatStreamOptions = {},
): AsyncGenerator<string, void, undefined> {
  if (!body) throw fail();
  const maxChunk = options.maxChunkCharacters ?? DEFAULT_CHUNK;
  const maxEvent = options.maxEventCharacters ?? DEFAULT_EVENT;
  const maxTotal = options.maxTotalCharacters ?? DEFAULT_TOTAL;
  if (![maxChunk, maxEvent, maxTotal].every((value) => Number.isInteger(value) && value > 0))
    throw fail();

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let total = 0;
  let done = false;
  const signal = options.signal;
  const cancelReader = async () => {
    try {
      await reader.cancel();
    } catch {
      // Preserve the protocol or abort error that caused cancellation.
    }
  };
  const onAbort = () => {
    void cancelReader();
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  const consume = async function* (): AsyncGenerator<string, void, undefined> {
    const consumeLine = function* (line: string): Generator<string, void, undefined> {
      const normalized = line.endsWith("\r") ? line.slice(0, -1) : line;
      if (normalized.length === 0) return;
      if (normalized.length > maxEvent) throw fail();
      const event = parseEvent(normalized, maxChunk);
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "done") {
        done = true;
        return;
      }
      total += event.text.length;
      if (total > maxTotal) throw fail();
      yield event.text;
    };
    for (;;) {
      if (signal?.aborted) throw abortError();
      const result = await reader.read();
      if (signal?.aborted) throw abortError();
      if (result.done) break;
      pending += decoder.decode(result.value, { stream: true });
      if (pending.indexOf("\n") < 0 && pending.length > maxEvent + 1) throw fail();
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        const line = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        for (const delta of consumeLine(line)) yield delta;
        if (done) {
          if (pending.trim() !== "") throw fail();
          return;
        }
        newline = pending.indexOf("\n");
      }
      if (pending.indexOf("\n") < 0 && pending.length > maxEvent + 1) throw fail();
    }
    pending += decoder.decode();
    if (pending.trim() !== "") {
      for (const delta of consumeLine(pending)) yield delta;
    }
    if (!done) throw fail();
  };
  try {
    yield* consume();
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await cancelReader();
    reader.releaseLock();
  }
}

export const readChatStream = parseChatStream;

/** Durable Patch stream with a conversation-id frame for reconnecting after navigation or reload. */
export async function* parseDurableChatUpdates(
  body: ReadableStream<Uint8Array> | null,
  options: ChatStreamOptions & { onConversationId?(id: string): void } = {},
): AsyncGenerator<ChatTextUpdate, void, undefined> {
  if (!body) throw fail();
  const maxChunk = options.maxChunkCharacters ?? DEFAULT_CHUNK;
  const maxTotal = options.maxTotalCharacters ?? DEFAULT_TOTAL;
  const maxEvent = options.maxEventCharacters ?? maxTotal * 6 + 128;
  if (![maxChunk, maxEvent, maxTotal].every((value) => Number.isInteger(value) && value > 0))
    throw fail();
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let total = 0;
  let transmitted = 0;
  let done = false;
  let sawConversation = false;
  const signal = options.signal;
  const abort = () => {
    void reader.cancel();
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    for (;;) {
      if (signal?.aborted) throw abortError();
      const next = await reader.read();
      if (signal?.aborted) throw abortError();
      if (next.done) break;
      pending += decoder.decode(next.value, { stream: true });
      if (pending.length > maxEvent + 1 && !pending.includes("\n")) throw fail();
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        const line = pending.slice(0, newline).replace(/\r$/, "");
        pending = pending.slice(newline + 1);
        if (line.length > maxEvent) throw fail();
        if (line.trim()) {
          let event: unknown;
          try {
            event = JSON.parse(line);
          } catch {
            throw fail();
          }
          if (!isRecord(event) || typeof event.type !== "string") throw fail();
          if (event.type === "conversation") {
            if (
              sawConversation ||
              Object.keys(event).length !== 2 ||
              typeof event.conversationId !== "string" ||
              !/^[1-9]\d{0,15}$/.test(event.conversationId)
            )
              throw fail();
            sawConversation = true;
            options.onConversationId?.(event.conversationId);
          } else if (event.type === "text-delta" || event.type === "text-replace") {
            if (
              !sawConversation ||
              Object.keys(event).length !== 2 ||
              typeof event.text !== "string" ||
              event.text.length > (event.type === "text-replace" ? maxTotal : maxChunk)
            )
              throw fail();
            transmitted += event.text.length;
            total = event.type === "text-replace" ? event.text.length : total + event.text.length;
            // Corrective snapshots replace the visible answer rather than growing
            // it. A separate wire budget still bounds repeated replacements.
            if (total > maxTotal || transmitted > maxTotal * 8) throw fail();
            yield { type: event.type, text: event.text };
          } else if (event.type === "planning-update") {
            if (!sawConversation || Object.keys(event).length !== 1) throw fail();
            yield { type: "planning-update" };
          } else if (event.type === "done") {
            if (!sawConversation || Object.keys(event).length !== 1) throw fail();
            done = true;
            if (pending.trim()) throw fail();
            return;
          } else if (event.type === "error") {
            if (
              Object.keys(event).some((key) => key !== "type" && key !== "message") ||
              typeof event.message !== "string" ||
              event.message.length > maxChunk
            )
              throw fail();
            throw new Error(STREAM_ERROR);
          } else throw fail();
        }
        newline = pending.indexOf("\n");
      }
      if (pending.length > maxEvent + 1 && !pending.includes("\n")) throw fail();
    }
    pending += decoder.decode();
    if (pending.trim() || !done || !sawConversation) throw fail();
  } finally {
    signal?.removeEventListener("abort", abort);
    try {
      await reader.cancel();
    } catch {
      /* preserve stream/abort errors */
    }
    reader.releaseLock();
  }
}

/** Collect a completed authoritative reply. Interactive consumers use parseDurableChatUpdates. */
export async function* parseDurableChatStream(
  body: ReadableStream<Uint8Array> | null,
  options: ChatStreamOptions & { onConversationId?(id: string): void } = {},
): AsyncGenerator<string, void, undefined> {
  let text = "";
  for await (const update of parseDurableChatUpdates(body, options))
    if (update.type !== "planning-update")
      text = update.type === "text-replace" ? update.text : text + update.text;
  if (text) yield text;
}
