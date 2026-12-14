import assert from "node:assert/strict";
import test from "node:test";
import { createPrivateModelFetch } from "./private-model-fetch.ts";

test("private model fetch removes transport error details", async () => {
  const request = createPrivateModelFetch(async () => {
    throw new Error("private endpoint and credential details");
  });
  await assert.rejects(request("https://model.invalid"), { message: "Model request failed." });
});

test("private model fetch refuses redirects and preserves cancellation signal", async () => {
  const signal = new AbortController().signal;
  let calls = 0;
  const request = createPrivateModelFetch(async (_input, init) => {
    calls++;
    assert.equal(init?.redirect, "error");
    assert.equal(init?.signal, signal);
    return new Response(null, { status: 307, headers: { location: "https://other.invalid" } });
  });
  await assert.rejects(
    request("https://model.invalid", { signal, redirect: "follow" }),
    /redirect refused/,
  );
  assert.equal(calls, 1);
});

test("private model fetch bounds actual streamed bytes and cancels oversized bodies", async () => {
  let cancelled = false;
  const request = createPrivateModelFetch(
    async () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.enqueue(new Uint8Array(4));
          },
          cancel() {
            cancelled = true;
          },
        }),
      ),
    7,
  );
  const response = await request("https://model.invalid");
  await assert.rejects(response.arrayBuffer(), /exceeded its limit/);
  assert.equal(cancelled, true);
});

test("private model fetch preserves status but removes provider error payloads without retrying", async () => {
  let calls = 0;
  const request = createPrivateModelFetch(async () => {
    calls++;
    return new Response("private prompt echoed by provider", { status: 429 });
  }, 4);
  const response = await request("https://model.invalid");
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { error: { message: "Model request failed." } });
  assert.equal(calls, 1);
});

test("private model fetch preserves successful bounded streams", async () => {
  const request = createPrivateModelFetch(
    async () =>
      new Response("data", {
        headers: { "Content-Type": "text/event-stream" },
      }),
    4,
  );
  const response = await request("https://model.invalid");
  assert.equal(response.headers.get("Content-Type"), "text/event-stream");
  assert.equal(await response.text(), "data");
});
