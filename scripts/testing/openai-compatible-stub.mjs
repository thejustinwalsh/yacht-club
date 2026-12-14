#!/usr/bin/env node
import { createServer } from "node:http";

const port = Number(process.env.PORT);
const expectedKey = process.env.YACHT_STUB_API_KEY;
if (
  !Number.isSafeInteger(port) ||
  port < 1 ||
  !expectedKey ||
  !expectedKey.startsWith("synthetic-")
) {
  throw new Error("Portless PORT and an explicitly synthetic API key are required.");
}

let requests = 0;
let toolCalls = 0;
let completedAnswers = 0;
let cancelledGenerations = 0;
const frame = (delta, finishReason = null) => ({
  id: "chatcmpl-yacht-synthetic",
  object: "chat.completion.chunk",
  created: 1_798_812_800,
  model: "yacht-patch-synthetic",
  choices: [{ index: 0, delta, finish_reason: finishReason }],
});

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (request.method === "GET" && url.pathname === "/health") {
    response.writeHead(200, { "cache-control": "no-store", "content-type": "text/plain" });
    response.end("ok");
    return;
  }
  if (request.method === "GET" && url.pathname === "/test-state") {
    response.writeHead(200, { "cache-control": "no-store", "content-type": "application/json" });
    response.end(JSON.stringify({ requests, toolCalls, completedAnswers, cancelledGenerations }));
    return;
  }
  if (request.method === "GET" && url.pathname === "/v1/models") {
    if (request.headers.authorization !== `Bearer ${expectedKey}`) {
      response.writeHead(401, { "cache-control": "no-store" });
      response.end();
      return;
    }
    response.writeHead(200, { "cache-control": "no-store", "content-type": "application/json" });
    response.end(
      JSON.stringify({
        data: [
          {
            id: "yacht-patch-synthetic",
            object: "model",
            reasoning: true,
            supported_reasoning_efforts: ["none", "low", "high", "ultra"],
            context_window: 32_768,
            max_output_tokens: 8_192,
          },
        ],
      }),
    );
    return;
  }
  if (request.method !== "POST" || url.pathname !== "/v1/chat/completions") {
    response.writeHead(404, { "cache-control": "no-store" });
    response.end();
    return;
  }
  if (request.headers.authorization !== `Bearer ${expectedKey}`) {
    response.writeHead(401, { "cache-control": "no-store" });
    response.end();
    return;
  }
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 128_000) {
      response.writeHead(413, { "cache-control": "no-store" });
      response.end();
      return;
    }
  }
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    response.writeHead(400, { "cache-control": "no-store" });
    response.end();
    return;
  }
  requests++;
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  const hasToolResult = messages.some((message) => message && message.role === "tool");
  let frames;
  let slow = false;
  if (
    !hasToolResult &&
    Array.isArray(payload.tools) &&
    payload.tools.some((tool) => tool?.function?.name === "read_saved_plan")
  ) {
    toolCalls++;
    frames = [
      frame({ role: "assistant" }),
      frame({
        tool_calls: [
          {
            index: 0,
            id: "call_synthetic_read_1",
            type: "function",
            function: { name: "read_saved_plan", arguments: '{"intent":"summary"}' },
          },
        ],
      }),
      frame({}, "tool_calls"),
    ];
  } else {
    completedAnswers++;
    const lastUser = [...messages].reverse().find((message) => message?.role === "user");
    slow = typeof lastUser?.content === "string" && /slow|long story/i.test(lastUser.content);
    const words = slow
      ? [
          "Synthetic",
          "Patch",
          "is",
          "still",
          "working",
          ...Array.from({ length: 24 }, () => "carefully"),
          "done.",
        ]
      : ["Synthetic", "Patch", "read", "the", "authorized", "saved-plan", "context."];
    frames = [
      frame({ role: "assistant" }),
      ...words.map((word) => frame({ content: `${word} ` })),
      frame({}, "stop"),
    ];
  }
  response.writeHead(200, {
    "cache-control": "no-store",
    "content-type": "text/event-stream; charset=utf-8",
    connection: "keep-alive",
  });
  let finished = false;
  response.on("close", () => {
    if (!finished) cancelledGenerations++;
  });
  for (const value of frames) {
    if (response.destroyed) break;
    response.write(`data: ${JSON.stringify(value)}\n\n`);
    if (slow) await new Promise((resolve) => setTimeout(resolve, 80));
  }
  if (!response.destroyed) {
    response.write("data: [DONE]\n\n");
    finished = true;
    response.end();
  }
});

server.listen(port, "127.0.0.1");
function stop() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 2_000).unref();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
