import assert from "node:assert/strict";
import test from "node:test";
import { parseChatStream, parseDurableChatStream } from "./chat-stream.ts";

const encoder = new TextEncoder();
const body = (parts: string[], onCancel?: () => void) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      controller.close();
    },
    cancel() {
      onCancel?.();
    },
  });
const byteBody = (parts: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });

const collect = async (source: AsyncIterable<string>) => {
  const result: string[] = [];
  for await (const delta of source) result.push(delta);
  return result;
};

test("parses split UTF-8 NDJSON and requires the terminal event", async () => {
  const result = await collect(
    parseChatStream(body(['{"type":"text-delta","text":"hel', 'lo 🌊"}\r\n{"type":"done"}\n'])),
  );
  assert.deepEqual(result, ["hello 🌊"]);
});

test("preserves a UTF-8 code point split across transport chunks in the durable stream", async () => {
  const frame = encoder.encode(
    '{"type":"conversation","conversationId":"1"}\n' +
      '{"type":"text-delta","text":"Started 🌊 today."}\n' +
      '{"type":"done"}\n',
  );
  const emojiStart = encoder.encode(
    '{"type":"conversation","conversationId":"1"}\n' + '{"type":"text-delta","text":"Started ',
  ).length;
  const splitInsideEmoji = emojiStart + 2;
  let conversationId: string | undefined;
  const result = await collect(
    parseDurableChatStream(
      byteBody([frame.slice(0, splitInsideEmoji), frame.slice(splitInsideEmoji)]),
      {
        onConversationId(id) {
          conversationId = id;
        },
      },
    ),
  );
  assert.equal(conversationId, "1");
  assert.deepEqual(result, ["Started 🌊 today."]);
});

test("rejects a stream that ends without done", async () => {
  await assert.rejects(
    () => collect(parseChatStream(body(['{"type":"text-delta","text":"x"}\n']))),
    /Patch could not finish right now/,
  );
});

test("finishes at done without waiting for transport EOF", async () => {
  let cancelled = false;
  const result = await collect(
    parseChatStream(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('{"type":"done"}\n'));
        },
        cancel() {
          cancelled = true;
        },
      }),
    ),
  );
  assert.deepEqual(result, []);
  assert.equal(cancelled, true);
});

test("rejects an event after done in the same transport chunk", async () => {
  await assert.rejects(
    () =>
      collect(parseChatStream(body(['{"type":"done"}\n{"type":"text-delta","text":"late"}\n']))),
    /Patch could not finish right now/,
  );
});

test("redacts error event details", async () => {
  await assert.rejects(
    () =>
      collect(parseChatStream(body(['{"type":"error","message":"private provider detail"}\n']))),
    (error: Error) => {
      assert.equal(error.message, "Patch could not finish right now.");
      assert.doesNotMatch(error.message, /private/);
      return true;
    },
  );
});

test("aborting cancels the reader and stops iteration", async () => {
  const controller = new AbortController();
  let cancelled = false;
  const source = parseChatStream(
    new ReadableStream<Uint8Array>({
      pull() {
        return new Promise<void>(() => {});
      },
      cancel() {
        cancelled = true;
      },
    }),
    { signal: controller.signal },
  );
  const next = source.next();
  controller.abort();
  await assert.rejects(next, { name: "AbortError" });
  assert.equal(cancelled, true);
});

test("returning early cancels the reader", async () => {
  let cancelled = false;
  const source = parseChatStream(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"type":"text-delta","text":"x"}\n'));
      },
      cancel() {
        cancelled = true;
      },
    }),
  );
  await source.next();
  await source.return?.();
  assert.equal(cancelled, true);
});

test("durable completion repairs a missing prefix with authoritative replacement", async () => {
  const result = await collect(
    parseDurableChatStream(
      body([
        '{"type":"conversation","conversationId":"1"}\n',
        '{"type":"text-delta","text":"full monthly cost to the plan."}\n',
        '{"type":"text-replace","text":"Compare the full monthly cost to the plan."}\n',
        '{"type":"done"}\n',
      ]),
    ),
  );
  assert.deepEqual(result, ["Compare the full monthly cost to the plan."]);
});

test("whole reply replacement can exceed a delta while staying within the event bound", async () => {
  const text = "word ".repeat(3400);
  const result = await collect(
    parseDurableChatStream(
      body([
        JSON.stringify({ type: "conversation", conversationId: "1" }) + "\n",
        JSON.stringify({ type: "text-replace", text }) + "\n",
        JSON.stringify({ type: "done" }) + "\n",
      ]),
    ),
  );
  assert.deepEqual(result, [text]);
});

test("durable replacement accepts a long answer with JSON-escaped quotes and controls", async () => {
  const text = `Opening. ${'"\\\n\t\r'.repeat(7_000)} closing.`;
  assert.ok(text.length > 32_000);
  const result = await collect(
    parseDurableChatStream(
      body([
        JSON.stringify({ type: "conversation", conversationId: "1" }) + "\n",
        JSON.stringify({ type: "text-replace", text }) + "\n",
        JSON.stringify({ type: "done" }) + "\n",
      ]),
    ),
  );
  assert.deepEqual(result, [text]);
});

test("durable replacement bounds canonical answer size separately from repeated wire text", async () => {
  const text = "x".repeat(100);
  const accepted = await collect(
    parseDurableChatStream(
      body([
        JSON.stringify({ type: "conversation", conversationId: "1" }) + "\n",
        ...Array.from({ length: 8 }, () => JSON.stringify({ type: "text-replace", text }) + "\n"),
        JSON.stringify({ type: "done" }) + "\n",
      ]),
      { maxTotalCharacters: 100 },
    ),
  );
  assert.deepEqual(accepted, [text]);

  await assert.rejects(
    () =>
      collect(
        parseDurableChatStream(
          body([
            JSON.stringify({ type: "conversation", conversationId: "1" }) + "\n",
            ...Array.from(
              { length: 9 },
              () => JSON.stringify({ type: "text-replace", text }) + "\n",
            ),
            JSON.stringify({ type: "done" }) + "\n",
          ]),
          { maxTotalCharacters: 100 },
        ),
      ),
    /Patch could not finish right now/,
  );

  await assert.rejects(
    () =>
      collect(
        parseDurableChatStream(
          body([
            JSON.stringify({ type: "conversation", conversationId: "1" }) + "\n",
            JSON.stringify({ type: "text-replace", text: `${text}x` }) + "\n",
            JSON.stringify({ type: "done" }) + "\n",
          ]),
          { maxTotalCharacters: 100 },
        ),
      ),
    /Patch could not finish right now/,
  );
});
