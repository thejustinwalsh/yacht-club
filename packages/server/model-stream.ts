/** A provider configuration. Keep this value server-only; `apiKey` is never sent to logs or errors. */
export interface ModelStreamConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly reasoningEffort?: "low" | "medium" | "high";
}

export type ModelMessage = {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
};

export type ModelFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface StreamModelTextOptions {
  readonly config: ModelStreamConfig;
  readonly messages: readonly ModelMessage[];
  readonly signal: AbortSignal;
  readonly fetchImpl?: ModelFetch;
}

const MAX_EVENT_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_OUTPUT_CHARS = 512 * 1024;
const REQUEST_TIMEOUT_MS = 60_000;

const genericFailure = () => new Error("Model stream failed.");

function endpoint(config: ModelStreamConfig): string {
  if (!config.baseUrl.trim() || !config.apiKey || !config.model.trim())
    throw genericFailure();
  let url: URL;
  try {
    url = new URL(config.baseUrl);
  } catch {
    throw genericFailure();
  }
  if (url.username || url.password || url.search || url.hash)
    throw genericFailure();
  // The server-only configuration layer decides whether an HTTP endpoint is an
  // explicitly approved private/VPN endpoint. Do not guess from DNS names here.
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw genericFailure();
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/chat/completions`;
  return url.href;
}

function abortError(): Error {
  return new Error("Model stream aborted.");
}

/** Stream text deltas from an OpenAI-compatible chat-completions endpoint. */
export async function* streamModelText({
  config,
  messages,
  signal,
  fetchImpl = fetch,
}: StreamModelTextOptions): AsyncGenerator<string, void, void> {
  if (signal.aborted) throw abortError();
  const url = endpoint(config);
  const timeout = new AbortController();
  const onAbort = () => timeout.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS);
  let response: Response | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let completed = false;
  try {
    try {
      response = await fetchImpl(url, {
        method: "POST",
        redirect: "error",
        signal: timeout.signal,
        headers: {
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          stream: true,
          ...(config.reasoningEffort
            ? { reasoning_effort: config.reasoningEffort }
            : {}),
        }),
      });
    } catch {
      if (signal.aborted || timeout.signal.aborted)
        throw signal.aborted ? abortError() : genericFailure();
      throw genericFailure();
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      throw genericFailure();
    }
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    let bytes = 0;
    let output = 0;
    let sawDone = false;
    let sawData = false;
    const consume = (event: string): string[] => {
      if (event.length > MAX_EVENT_BYTES) throw genericFailure();
      const data = event
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("\n");
      if (!data) return [];
      if (data === "[DONE]") {
        sawDone = true;
        return [];
      }
      sawData = true;
      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        throw genericFailure();
      }
      if (!parsed || typeof parsed !== "object") throw genericFailure();
      const value = parsed as Record<string, unknown>;
      if (value.error || value.tool_calls) throw genericFailure();
      const choices = value.choices;
      if (
        !Array.isArray(choices) ||
        choices.length !== 1 ||
        !choices[0] ||
        typeof choices[0] !== "object"
      )
        throw genericFailure();
      const choice = choices[0] as Record<string, unknown>;
      if (choice.finish_reason && choice.finish_reason !== "stop")
        throw genericFailure();
      const delta = choice.delta;
      if (!delta || typeof delta !== "object") throw genericFailure();
      const deltaValue = delta as Record<string, unknown>;
      if (deltaValue.tool_calls || deltaValue.function_call)
        throw genericFailure();
      const content = deltaValue.content;
      if (content === undefined || content === null) return [];
      if (typeof content !== "string") throw genericFailure();
      output += content.length;
      if (output > MAX_OUTPUT_CHARS) throw genericFailure();
      return content ? [content] : [];
    };
    while (true) {
      if (signal.aborted) throw abortError();
      const chunk = await reader.read();
      if (chunk.done) {
        pending += decoder.decode();
        if (pending.trim()) throw genericFailure();
        break;
      }
      bytes += chunk.value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) throw genericFailure();
      pending += decoder.decode(chunk.value, { stream: true });
      let boundary: number;
      while ((boundary = pending.search(/\r?\n\r?\n/)) >= 0) {
        const event = pending.slice(0, boundary);
        pending = pending.slice(boundary).replace(/^\r?\n\r?\n/, "");
        for (const delta of consume(event)) yield delta;
        if (sawDone) {
          completed = true;
          return;
        }
      }
      if (pending.length > MAX_EVENT_BYTES * 2) throw genericFailure();
    }
    if (!sawData || !sawDone) throw genericFailure();
    completed = true;
  } catch (error) {
    if (signal.aborted) throw abortError();
    if (timeout.signal.aborted) throw genericFailure();
    if (error instanceof Error && error.message === "Model stream failed.")
      throw error;
    throw genericFailure();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    if (reader) {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}
