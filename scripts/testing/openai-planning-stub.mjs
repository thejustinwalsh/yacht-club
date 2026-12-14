#!/usr/bin/env node
import { createServer } from "node:http";

const port = Number(process.env.PORT);
const expectedKey = process.env.YACHT_STUB_API_KEY;
if (!Number.isSafeInteger(port) || port < 1 || !expectedKey?.startsWith("synthetic-")) {
  throw new Error("Portless PORT and a synthetic-only API key are required.");
}

const state = {
  requests: 0,
  toolCalls: [],
  toolResults: [],
  answers: 0,
  outputIntegrity: { requests: 0, visibleChunks: 0, reasoningChunks: 0, characters: 0 },
};
const frame = (delta, finishReason = null) => ({
  id: "chatcmpl-yacht-planning-synthetic",
  object: "chat.completion.chunk",
  created: 1_798_812_800,
  model: "yacht-patch-synthetic",
  choices: [{ index: 0, delta, finish_reason: finishReason }],
});

function textOf(message) {
  if (typeof message?.content === "string") return message.content;
  if (!Array.isArray(message?.content)) return "";
  return message.content
    .map((part) => (typeof part?.text === "string" ? part.text : ""))
    .join("\n");
}

function decodeToolResult(message) {
  const raw = textOf(message);
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isToolFailure(message) {
  return (
    message?.is_error === true ||
    message?.isError === true ||
    /(?:session edit access (?:is no longer active|was revoked)|not authorized|grant (?:was revoked|is no longer active))/i.test(
      textOf(message),
    )
  );
}

function lastUserTurn(messages) {
  let index = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === "user") {
      index = i;
      break;
    }
  }
  return {
    index,
    text: index < 0 ? "" : textOf(messages[index]),
    toolMessages:
      index < 0 ? [] : messages.slice(index + 1).filter((message) => message?.role === "tool"),
  };
}

function contextFrom(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role !== "tool") continue;
    const candidate = decodeToolResult(messages[i]);
    if (
      candidate &&
      typeof candidate === "object" &&
      candidate.sourceRevisions &&
      Array.isArray(candidate.pendingProposals)
    )
      return candidate;
  }
  return null;
}

function contextSummary(context) {
  return {
    role: context.role,
    today: context.today,
    sourceRevisions: context.sourceRevisions,
    pendingProposals: context.pendingProposals.map((proposal) => ({
      id: proposal.id,
      status: proposal.status,
      kind: proposal.action?.kind,
      resourceId: proposal.action?.resourceId,
      label:
        proposal.action?.kind === "budget-category"
          ? proposal.action.record?.category?.label
          : proposal.action?.record?.label,
      sessionId: proposal.sessionId,
    })),
    grants: context.grants.map((grant) => ({
      id: grant.id,
      sessionId: grant.sessionId,
      resources: grant.resources,
      revoked: grant.revokedAt !== null,
    })),
  };
}

function addMonths(dateValue, months) {
  if (typeof dateValue !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return null;
  const [year, month, day] = dateValue.split("-").map(Number);
  const monthIndex = month - 1 + months;
  const nextYear = year + Math.floor(monthIndex / 12);
  const nextMonth = (monthIndex % 12) + 1;
  const lastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

function nextDayOfMonth(today, targetDay) {
  if (typeof today !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  const [year, month, day] = today.split("-").map(Number);
  const candidate = `${year}-${String(month).padStart(2, "0")}-${String(targetDay).padStart(2, "0")}`;
  return candidate > today
    ? candidate
    : (addMonths(today, 1)?.replace(/-\d{2}$/, `-${String(targetDay).padStart(2, "0")}`) ?? null);
}

function identifyProposal(context, query) {
  const lower = query.toLowerCase();
  const requestedKind = lower.includes("category")
    ? "budget-category"
    : lower.includes("obligation") || lower.includes("bill")
      ? "obligation"
      : lower.includes("goal") || lower.includes("vacation")
        ? "goal"
        : null;
  const proposals = context.pendingProposals.filter((proposal) => proposal.status === "pending");
  return (
    proposals.find((proposal) => {
      if (requestedKind && proposal.action?.kind !== requestedKind) return false;
      const action = proposal.action;
      const label =
        action?.kind === "budget-category" ? action.record?.category?.label : action?.record?.label;
      return !label || lower.includes(String(label).toLowerCase());
    }) ??
    proposals[0] ??
    null
  );
}

function proposalAction(query, context) {
  const lower = query.toLowerCase();
  if (lower.includes("category")) {
    const label = "Weekend classes";
    return {
      kind: "budget-category",
      operation: "create",
      resourceId: "weekend-classes",
      record: {
        category: { id: "weekend-classes", label },
        allocation: {
          id: "weekend-classes-monthly",
          label,
          target: { kind: "budget-category", id: "weekend-classes" },
          funding: "available-cash",
          amount: { kind: "fixed", amount: { currency: "USD", minor: "6000" } },
          schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
          startsOn: context.today,
          endsOn: null,
        },
      },
    };
  }
  if (lower.includes("obligation") || lower.includes("bill")) {
    return {
      kind: "obligation",
      operation: "create",
      resourceId: "internet-service",
      record: {
        id: "internet-service",
        label: "Internet service",
        amount: { status: "known", value: { currency: "USD", minor: "7500" } },
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 5 } },
        nextDueOn: nextDayOfMonth(context.today, 5),
        essential: true,
      },
    };
  }
  return {
    kind: "goal",
    operation: "create",
    resourceId: "vacation-2027",
    record: {
      id: "vacation-2027",
      label: "Vacation",
      target: { currency: "USD", minor: "390000" },
      targetOn: addMonths(context.today, 3),
      priority: 1,
      source: "household-proposal",
    },
  };
}

function summarizeResult(toolName, result) {
  if (toolName !== "manage_tracked_plan" || !result || typeof result !== "object")
    return { tool: toolName, received: Boolean(result) };
  if (result.proposal) {
    const proposal = result.proposal;
    const action = proposal.action;
    const record = action?.kind === "budget-category" ? action.record?.category : action?.record;
    return {
      tool: toolName,
      action: "proposal",
      id: proposal.id,
      status: proposal.status,
      kind: action?.kind,
      resourceId: action?.resourceId,
      label: record?.label,
      target: action?.kind === "goal" ? action.record?.target : undefined,
      targetOn: action?.kind === "goal" ? action.record?.targetOn : undefined,
      revision: result.replayed === true ? "replayed" : "created",
    };
  }
  if (result.context) return { tool: toolName, action: "context" };
  return { tool: toolName, action: "other", replayed: result.replayed === true };
}

function toolCall(id, name, args) {
  return frame({
    tool_calls: [
      {
        index: 0,
        id,
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  });
}

function longOutputFrames() {
  const paragraphs = [
    "PATCH_LONG_REPLY_FIRST_MARKER\n\nFor this synthetic example, the reserve is USD 12,345.67 and the review date is October 12, 2026 (2026-10-12). This is deterministic test text, not household data.\n\n",
    ...Array.from(
      { length: 32 },
      (_, index) =>
        `Checkpoint ${String(index + 1).padStart(2, "0")}: a complete streamed answer should keep every committed sentence in order, including details that arrive after the first several thousand characters.\n\n`,
    ),
    "PATCH_LONG_REPLY_MIDDLE_MARKER\n\nThe middle marker confirms that the stream continues beyond its opening section. The remaining checkpoints are also intentionally visible to the user.\n\n",
    ...Array.from(
      { length: 24 },
      (_, index) =>
        `Final checkpoint ${String(index + 33).padStart(2, "0")}: reload should restore the same complete projected reply without exposing internal reasoning content.\n\n`,
    ),
    "PATCH_LONG_REPLY_LAST_MARKER",
  ];
  const answer = paragraphs.join("");
  if (answer.length <= 4_000) throw new Error("Synthetic long reply must exceed 4,000 characters.");
  const chunkCount = 12;
  const chunkSize = Math.ceil(answer.length / chunkCount);
  const chunks = Array.from({ length: chunkCount }, (_, index) =>
    answer.slice(index * chunkSize, (index + 1) * chunkSize),
  ).filter(Boolean);
  const frames = [frame({ role: "assistant" })];
  for (let index = 0; index < chunks.length; index += 1) {
    frames.push(frame({ content: chunks[index] }));
    if (index < chunks.length - 1)
      frames.push(frame({ reasoning_content: `PATCH_PRIVATE_REASONING_CHUNK_${index + 1}` }));
  }
  frames.push(frame({}, "stop"));
  state.outputIntegrity = {
    requests: state.outputIntegrity.requests + 1,
    visibleChunks: chunks.length,
    reasoningChunks: chunks.length - 1,
    characters: answer.length,
  };
  return frames;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (request.method === "GET" && url.pathname === "/health") {
    response.writeHead(200, { "cache-control": "no-store", "content-type": "text/plain" });
    response.end("ok");
    return;
  }
  if (request.method === "GET" && url.pathname === "/test-state") {
    response.writeHead(200, { "cache-control": "no-store", "content-type": "application/json" });
    response.end(JSON.stringify(state));
    return;
  }
  if (url.pathname === "/v1/models" && request.method === "GET") {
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
            context_window: 32768,
            max_output_tokens: 4096,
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

  state.requests += 1;
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  const turn = lastUserTurn(messages);
  const tools = Array.isArray(payload.tools) ? payload.tools : [];
  const planningToolsEnabled = tools.some((tool) =>
    ["assess_purchase", "manage_tracked_plan"].includes(tool?.function?.name),
  );
  let frames;
  if (turn.text.trim() === "Run the synthetic Patch output integrity check.") {
    state.answers += 1;
    frames = longOutputFrames();
  } else if (planningToolsEnabled && turn.toolMessages.length === 0) {
    const callId = `call_patch_context_${state.requests}`;
    state.toolCalls.push({ name: "manage_tracked_plan", action: "context" });
    frames = [
      frame({ role: "assistant" }),
      toolCall(callId, "manage_tracked_plan", { action: "context" }),
      frame({}, "tool_calls"),
    ];
  } else if (planningToolsEnabled && turn.toolMessages.length > 0) {
    const context = contextFrom(messages);
    const lastResultMessage = turn.toolMessages.at(-1);
    const result = decodeToolResult(lastResultMessage);
    const lastAssistantCall = [...messages]
      .reverse()
      .find(
        (message) =>
          message?.role === "assistant" &&
          Array.isArray(message.tool_calls) &&
          message.tool_calls.length,
      )?.tool_calls?.[0];
    const lastToolName = lastAssistantCall?.function?.name ?? lastResultMessage?.name;
    if (lastToolName === "manage_tracked_plan" && result?.sourceRevisions) {
      state.toolResults.push({
        tool: "manage_tracked_plan",
        action: "context",
        summary: context ? contextSummary(context) : null,
      });
      const query = turn.text;
      const requestedApply = /\b(apply|save|go ahead|let patch update|make the change)\b/i.test(
        query,
      );
      const proposal = context && requestedApply ? identifyProposal(context, query) : null;
      if (proposal) {
        const id = `call_patch_apply_${state.requests}`;
        state.toolCalls.push({
          name: "manage_tracked_plan",
          action: "apply",
          kind: proposal.action.kind,
          resourceId: proposal.action.resourceId,
        });
        frames = [
          frame({ role: "assistant" }),
          toolCall(id, "manage_tracked_plan", {
            action: "apply",
            proposalId: proposal.id,
            expectedSourceRevisions: context.sourceRevisions,
          }),
          frame({}, "tool_calls"),
        ];
      } else {
        const action = proposalAction(query, context ?? { today: null });
        const id = `call_patch_propose_${state.requests}`;
        state.toolCalls.push({
          name: "manage_tracked_plan",
          action: "propose",
          kind: action.kind,
          resourceId: action.resourceId,
        });
        frames = [
          frame({ role: "assistant" }),
          toolCall(id, "manage_tracked_plan", {
            action: "propose",
            trackedAction: action,
            expectedSourceRevisions: context?.sourceRevisions ?? {
              goalPolicy: null,
              householdStrategy: null,
              setup: null,
            },
          }),
          frame({}, "tool_calls"),
        ];
      }
    } else {
      const toolName = lastToolName ?? "unknown";
      const failed = isToolFailure(lastResultMessage);
      state.toolResults.push({
        tool: toolName,
        action: "tool-result",
        failed,
        summary: summarizeResult(toolName, result),
      });
      state.answers += 1;
      const query = turn.text.toLowerCase();
      const pending = result?.proposal;
      const applied = result?.proposal?.status === "applied";
      const label =
        pending?.action?.kind === "budget-category"
          ? pending.action.record?.category?.label
          : pending?.action?.record?.label;
      const answer = applied
        ? `I saved ${label ?? "that change"} to the household plan.`
        : pending
          ? `I sent ${label ?? "that plan"} for household review.`
          : failed
            ? "I could not save that change because session edit access is no longer active."
            : /vacation|goal/.test(query)
              ? "I sent the vacation goal for household review."
              : "I checked the household planning details and can help with the next step.";
      frames = [
        frame({ role: "assistant" }),
        ...answer.split(/(?<=\s)/).map((word) => frame({ content: word })),
        frame({}, "stop"),
      ];
    }
  } else {
    state.answers += 1;
    const answer = "Synthetic Patch is ready to help with your household plan.";
    frames = [frame({ role: "assistant" }), frame({ content: answer }), frame({}, "stop")];
  }

  response.writeHead(200, {
    "cache-control": "no-store",
    "content-type": "text/event-stream; charset=utf-8",
    connection: "keep-alive",
  });
  let finished = false;
  response.on("close", () => {
    if (!finished) state.cancelled = (state.cancelled ?? 0) + 1;
  });
  for (const value of frames) {
    if (response.destroyed) break;
    response.write(`data: ${JSON.stringify(value)}\n\n`);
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
