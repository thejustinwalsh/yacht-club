/** The completed conversation turns sent back to the model for context. */
export type ChatHistoryMessage = Readonly<{
  role: "user" | "assistant";
  content: string;
}>;

const MAX_PAIRS = 6;
const MAX_TOTAL_CHARACTERS = 24_000;
const MAX_USER_CHARACTERS = 4_000;
const MAX_ASSISTANT_CHARACTERS = 12_000;

function characterCount(value: string): number {
  // Count Unicode code points rather than UTF-16 code units. This keeps the
  // bound meaningful for non-BMP text while still remaining deterministic.
  return Array.from(value).length;
}

function fits(message: ChatHistoryMessage): boolean {
  const limit =
    message.role === "user" ? MAX_USER_CHARACTERS : MAX_ASSISTANT_CHARACTERS;
  return characterCount(message.content) <= limit;
}

/**
 * Selects recent complete turns for a model request. Oversized or incomplete
 * turns are ignored, and the returned messages remain in chronological order.
 */
export function selectChatHistory(
  messages: readonly ChatHistoryMessage[],
): readonly ChatHistoryMessage[] {
  const selected: ChatHistoryMessage[] = [];
  let total = 0;

  for (
    let index = messages.length - 1;
    index > 0 && selected.length < MAX_PAIRS * 2;
  ) {
    const assistant = messages[index];
    const user = messages[index - 1];
    if (assistant.role !== "assistant" || user.role !== "user") {
      index -= 1;
      continue;
    }
    index -= 2;
    if (
      !user.content.trim() ||
      !assistant.content.trim() ||
      !fits(user) ||
      !fits(assistant)
    )
      continue;
    const pairSize =
      characterCount(user.content) + characterCount(assistant.content);
    if (total + pairSize > MAX_TOTAL_CHARACTERS) continue;
    selected.push(assistant, user);
    total += pairSize;
  }

  selected.reverse();
  return Object.freeze(selected);
}

/** Parses and strictly validates untrusted completed chat history. */
export function validateChatHistory(
  value: unknown,
): readonly ChatHistoryMessage[] {
  if (value === undefined) return Object.freeze([]);
  if (
    !Array.isArray(value) ||
    value.length > MAX_PAIRS * 2 ||
    value.length % 2 !== 0
  )
    throw invalid();

  const parsed: ChatHistoryMessage[] = [];
  let total = 0;
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index];
    if (
      item === null ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      Object.getPrototypeOf(item) !== Object.prototype
    )
      throw invalid();
    const record = item as Record<string, unknown>;
    if (
      Object.keys(record).length !== 2 ||
      !Object.hasOwn(record, "role") ||
      !Object.hasOwn(record, "content")
    ) {
      throw invalid();
    }
    const role = record.role;
    const content = record.content;
    if (
      (role !== "user" && role !== "assistant") ||
      typeof content !== "string" ||
      !content.trim()
    ) {
      throw invalid();
    }
    if (role !== (index % 2 === 0 ? "user" : "assistant")) throw invalid();
    const message = Object.freeze({ role, content }) as ChatHistoryMessage;
    if (!fits(message)) throw invalid();
    total += characterCount(content);
    if (total > MAX_TOTAL_CHARACTERS) throw invalid();
    parsed.push(message);
  }
  return Object.freeze(parsed);
}

function invalid(): TypeError {
  return new TypeError("Invalid chat history.");
}
