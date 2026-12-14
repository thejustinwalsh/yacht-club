import type { ChatTextUpdate } from "../../packages/agent/patch-text-projection";
import type { AssistantHelp } from "./assistant-panel";
import { parseDurableChatUpdates } from "../../packages/agent/chat-stream";
import {
  forgetPatchConversationId,
  readPatchConversationId,
  rememberPatchConversationId,
} from "./patch-conversation-session";

function normalizePrompt(prompt: string) {
  return prompt
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/u, "");
}

async function readSavedPlanFact(intent: string, signal?: AbortSignal) {
  const response = await fetch("/api/assistant/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    signal,
    body: JSON.stringify({ intent }),
  });
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error("Your saved plan response was incomplete.");
  }
  if (!response.ok || typeof result !== "object" || result === null)
    throw new Error("Your saved plan could not be read.");
  if (!("text" in result) || typeof result.text !== "string")
    throw new Error("Your saved plan response was incomplete.");
  return result.text;
}

/** Local topic routing; saved-plan fallback is bounded to an intent. */
export const planHelp: AssistantHelp = {
  label: "Saved plan",
  placeholder: "Ask about your saved plan…",
  description:
    "I can read your saved plan and explain your budget, debt payments, mortgage coverage, investment signals, and next payday.",
  suggestions: [
    { label: "Investment signals", prompt: "Explain my investment signals" },
    { label: "Explain my plan", prompt: "Explain my saved plan" },
    { label: "What is reserved?", prompt: "Explain my commitments" },
    { label: "Mortgage coverage", prompt: "How do my investments cover my mortgage?" },
    { label: "Month-end review", prompt: "Explain my saved month-end review" },
    { label: "My budget", prompt: "Explain my budget" },
    { label: "Card payments", prompt: "Explain my card debt payments" },
  ],
  async *answer(
    input,
    signal,
    _history,
    onConversationExpired,
  ): AsyncGenerator<string | ChatTextUpdate, void, undefined> {
    const intent = /month[ -]?end|monthly review|surplus/.test(input.toLowerCase())
      ? "month-end"
      : /coverage|investments?.*(mortgage|freedom)|(mortgage|freedom).*investments?/.test(
            input.toLowerCase(),
          )
        ? "investment-coverage"
        : /investment|holding|trigger|sell rule|review condition/.test(input.toLowerCase())
          ? "investment-signals"
          : /budget|allocat/.test(input.toLowerCase())
            ? "budget"
            : /debt|credit card|card payment/.test(input.toLowerCase())
              ? "debt"
              : /payday|next pay|deposit/.test(input.toLowerCase())
                ? "payday"
                : /commitment|reserv|bill/.test(input.toLowerCase())
                  ? "commitments"
                  : /plan|balanc|remain|spend/.test(input.toLowerCase())
                    ? "summary"
                    : null;

    const authoredFactPrompt = planHelp.suggestions.some(
      ({ prompt }) => normalizePrompt(prompt) === normalizePrompt(input),
    );
    if (intent && authoredFactPrompt) {
      yield await readSavedPlanFact(intent, signal);
      return;
    }

    {
      const requestId = crypto.randomUUID();
      const send = (conversationId?: string) =>
        fetch("/api/assistant/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal,
          body: JSON.stringify({ input, requestId, ...(conversationId ? { conversationId } : {}) }),
        });
      let conversationId = readPatchConversationId();
      if (conversationId) rememberPatchConversationId(conversationId);
      let chat = await send(conversationId);
      // A local resume id can belong to a different signed-in household. The
      // server returns only a non-disclosing not-found response; start cleanly.
      if (chat.status === 404 && conversationId) {
        forgetPatchConversationId();
        onConversationExpired?.();
        conversationId = undefined;
        chat = await send();
      }
      if (chat.status !== 204) {
        if (!chat.ok) throw new Error("Patch could not finish right now.");
        const responseConversation = chat.headers.get("X-Patch-Conversation-Id");
        if (responseConversation) rememberPatchConversationId(responseConversation);
        let resumableConversation = responseConversation ?? conversationId;
        const stopRemote = () => {
          if (!resumableConversation) return;
          void fetch("/api/assistant/chat", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({ conversationId: resumableConversation }),
          }).catch(() => undefined);
        };
        signal?.addEventListener("abort", stopRemote, { once: true });
        try {
          yield* parseDurableChatUpdates(chat.body, {
            signal,
            onConversationId: (id) => {
              resumableConversation = id;
              rememberPatchConversationId(id);
            },
          });
        } finally {
          signal?.removeEventListener("abort", stopRemote);
        }
        return;
      }
    }

    if (!intent) {
      yield "I can explain your saved balance, budget, card payments, mortgage coverage, investment signals, and next payday. Choose one of those topics to continue.";
      return;
    }
    yield await readSavedPlanFact(intent, signal);
  },
};
