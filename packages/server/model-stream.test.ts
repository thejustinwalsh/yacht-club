import assert from "node:assert/strict";
import test from "node:test";
import { streamModelText, type ModelFetch } from "./model-stream.ts";

const config = {
  baseUrl: "https://model.example/v1/",
  apiKey: "secret",
  model: "demo",
} as const;
const response = (body: ReadableStream<Uint8Array>, init: ResponseInit = {}) =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
    ...init,
  });
const stream = (parts: string[], onCancel?: () => void) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts)
        controller.enqueue(new TextEncoder().encode(part));
      controller.close();
    },
    cancel() {
      onCancel?.();
    },
  });
const collect = async (values: AsyncIterable<string>) => {
  const result: string[] = [];
  for await (const value of values) result.push(value);
  return result;
};

test("decodes split UTF-8 SSE events and CRLF", async () => {
  const body = stream([
    'data: {"choices":[{"delta":{"content":"hel"}}]}\r',
    '\n\r\ndata: {"choices":[{"delta":{"content":"lo 🌊"}}]}\r\n\r\n',
    "data: [DONE]\r\n\r\n",
  ]);
  const got = await collect(
    streamModelText({
      config,
      messages: [{ role: "user", content: "hi" }],
      signal: new AbortController().signal,
      fetchImpl: async () => response(body),
    }),
  );
  assert.deepEqual(got, ["hel", "lo 🌊"]);
});

test("sends bounded request options and authorization", async () => {
  let request: { input: RequestInfo | URL; init?: RequestInit } | undefined;
  const fetchImpl: ModelFetch = async (input, init) => {
    request = { input, init };
    return response(
      stream([
        'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n',
      ]),
    );
  };
  await collect(
    streamModelText({
      config,
      messages: [{ role: "user", content: "hello" }],
      signal: new AbortController().signal,
      fetchImpl,
    }),
  );
  assert.equal(request?.input, "https://model.example/v1/chat/completions");
  assert.equal(request?.init?.method, "POST");
  assert.equal(request?.init?.redirect, "error");
  assert.equal(
    new Headers(request?.init?.headers).get("authorization"),
    "Bearer secret",
  );
  assert.deepEqual(JSON.parse(String(request?.init?.body)), {
    model: "demo",
    messages: [{ role: "user", content: "hello" }],
    stream: true,
  });
});

test("redacts provider failures and malformed streams", async () => {
  for (const make of [
    () =>
      Promise.resolve(new Response("private provider detail", { status: 500 })),
    () =>
      Promise.resolve(
        response(stream(['data: {"error":{"message":"private"}}\n\n'])),
      ),
  ]) {
    await assert.rejects(
      () =>
        collect(
          streamModelText({
            config,
            messages: [],
            signal: new AbortController().signal,
            fetchImpl: make,
          }),
        ),
      (error: Error) => {
        assert.equal(error.message, "Model stream failed.");
        assert.doesNotMatch(error.message, /private|secret/);
        return true;
      },
    );
  }
});

test("rejects missing DONE and cancels a stopped stream", async () => {
  await assert.rejects(
    () =>
      collect(
        streamModelText({
          config,
          messages: [],
          signal: new AbortController().signal,
          fetchImpl: async () =>
            response(
              stream(['data: {"choices":[{"delta":{"content":"x"}}]}\n\n']),
            ),
        }),
      ),
    /Model stream failed/,
  );
  let cancelled = false;
  const controller = new AbortController();
  const body = new ReadableStream<Uint8Array>({
    start(streamController) {
      streamController.enqueue(
        new TextEncoder().encode(
          'data: {"choices":[{"delta":{"content":"x"}}]}\n\n',
        ),
      );
    },
    cancel() {
      cancelled = true;
    },
  });
  const iterator = streamModelText({
    config,
    messages: [],
    signal: controller.signal,
    fetchImpl: async () => response(body),
  });
  await iterator.next();
  await iterator.return?.();
  assert.equal(cancelled, true);
});

test("cancels the upstream body after DONE", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(streamController) {
      streamController.enqueue(
        new TextEncoder().encode(
          'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n',
        ),
      );
    },
    cancel() {
      cancelled = true;
    },
  });
  assert.deepEqual(
    await collect(
      streamModelText({
        config,
        messages: [],
        signal: new AbortController().signal,
        fetchImpl: async () => response(body),
      }),
    ),
    ["ok"],
  );
  assert.equal(cancelled, true);
});

test("processes coalesced events before applying the incomplete-event bound", async () => {
  const content = "x".repeat(45_000);
  const payload =
    [content, content, content]
      .map(
        (value) =>
          `data: ${JSON.stringify({ choices: [{ delta: { content: value } }] })}\n\n`,
      )
      .join("") + "data: [DONE]\n\n";
  const body = new ReadableStream<Uint8Array>({
    start(streamController) {
      streamController.enqueue(new TextEncoder().encode(payload));
      streamController.close();
    },
  });
  assert.equal(
    (
      await collect(
        streamModelText({
          config,
          messages: [],
          signal: new AbortController().signal,
          fetchImpl: async () => response(body),
        }),
      )
    ).join(""),
    content.repeat(3),
  );
});

test("passes an explicitly selected reasoning effort to the provider", async () => {
  const controller = new AbortController();
  const stream = streamModelText({
    config: {
      baseUrl: "https://model.example.invalid/v1",
      apiKey: "test-only",
      model: "test-model",
      reasoningEffort: "low",
    },
    messages: [{ role: "user", content: "Synthetic test" }],
    signal: controller.signal,
    fetchImpl: async (_url, init) => {
      assert.equal(JSON.parse(String(init?.body)).reasoning_effort, "low");
      return new Response(
        'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n',
      );
    },
  });
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  assert.deepEqual(chunks, ["Hello"]);
});
