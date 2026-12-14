import type { AgentEvent } from "@earendil-works/pi-durable";

/** Visible text only; reasoning and tool arguments never enter the reply. */
export function assistantMessageText(message: unknown): string {
  if (
    !message ||
    typeof message !== "object" ||
    !("content" in message) ||
    !Array.isArray(message.content)
  )
    return "";
  return message.content
    .flatMap((part) =>
      part && typeof part === "object" && part.type === "text" && typeof part.text === "string"
        ? [part.text]
        : [],
    )
    .join("");
}

/** Pi can publish populated starts, whole blocks, replacements, or append deltas. */
export function createPatchTextProjection(initial?: unknown) {
  let blocks = new Map<number, string>();
  const setMessage = (message: unknown) => {
    blocks.clear();
    if (
      !message ||
      typeof message !== "object" ||
      !("content" in message) ||
      !Array.isArray(message.content)
    )
      return;
    message.content.forEach((block, index) => {
      blocks.set(index, block?.type === "text" && typeof block.text === "string" ? block.text : "");
    });
  };
  setMessage(initial);
  const text = () =>
    [...blocks.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, value]) => value)
      .join("");
  return {
    text,
    apply(event: AgentEvent): string | null {
      if (event.type === "message_start") {
        if (event.message.role !== "assistant") return null;
        setMessage(event.message);
      } else if (event.type === "message_end") {
        const message = event.entry.model?.[0];
        if (message?.role !== "assistant") return null;
        setMessage(message);
      } else if (event.type === "message_update") {
        for (const change of event.changes) {
          if (change.type === "message") setMessage(change.message);
          else if (change.type === "text_delta")
            blocks.set(change.contentIndex, (blocks.get(change.contentIndex) ?? "") + change.delta);
          else if ("block" in change)
            blocks.set(change.contentIndex, change.block.type === "text" ? change.block.text : "");
        }
      } else return null;
      return text();
    },
  };
}

export type ChatTextUpdate =
  | Readonly<{ type: "text-delta" | "text-replace"; text: string }>
  | Readonly<{ type: "planning-update" }>;
/** Completion is authoritative even when earlier streaming missed a prefix or changed generation. */
export function reconcilePatchText(previous: string, next: string): ChatTextUpdate | null {
  if (previous === next) return null;
  return next.startsWith(previous)
    ? { type: "text-delta", text: next.slice(previous.length) }
    : { type: "text-replace", text: next };
}
