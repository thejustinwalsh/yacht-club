import { normalizeSpeechText } from "./speech-text.ts";
import { projectSemanticSpeech } from "./semantic-tokens.ts";
import type { SpeechSynthesisAdapter } from "@assistant-ui/react";

export type SpeechSink = Readonly<{
  /** A local or operator-provided sink. This module never selects a hosted voice provider. */
  speak(text: string, signal: AbortSignal): Promise<void> | void;
}>;

export type SentenceChunker = Readonly<{
  push(delta: string): readonly string[];
  flush(): readonly string[];
  clear(): void;
  /** An overlong unbroken token is rejected rather than being silently truncated. */
  hasOverflowed(): boolean;
}>;

export function createSentenceChunker(maxCharacters = 280): SentenceChunker {
  let buffer = "";
  let overflowed = false;
  const take = () => {
    const sentences: string[] = [];
    for (let index = 0; index < buffer.length; index += 1) {
      const char = buffer[index];
      if (
        (char === "." || char === "!" || char === "?") &&
        // Stream chunks can end immediately after a decimal point or sentence
        // terminator. Wait for the next character, so "$1." + "28" never
        // becomes two spoken fragments.
        index + 1 < buffer.length &&
        /\s/.test(buffer[index + 1])
      ) {
        const boundary = index + 1;
        const sentence = buffer.slice(0, boundary).trim();
        if (sentence) sentences.push(sentence);
        buffer = buffer.slice(boundary).trimStart();
        index = -1;
      }
    }
    if (buffer.length > maxCharacters) {
      const split = buffer.lastIndexOf(" ", maxCharacters);
      if (split > 0) {
        const sentence = buffer.slice(0, split).trim();
        if (sentence) sentences.push(sentence);
        buffer = buffer.slice(split).trimStart();
      } else {
        // Keep memory bounded and expose a hard failure to the bridge. Never
        // turn a long unknown token into a series of one-character utterances.
        buffer = "";
        overflowed = true;
      }
    }
    return sentences;
  };
  return {
    push(delta) {
      if (!delta || overflowed) return [];
      buffer += delta;
      return take();
    },
    flush() {
      if (overflowed) return [];
      const sentence = buffer.trim();
      buffer = "";
      return sentence ? [sentence] : [];
    },
    clear() {
      buffer = "";
      overflowed = false;
    },
    hasOverflowed: () => overflowed,
  };
}

type QueueItem = {
  text: string;
  abort: AbortController;
  utterance: MutableUtterance;
};

type MutableUtterance = {
  status: SpeechSynthesisAdapter.Utterance["status"];
  cancelled: boolean;
  listeners: Set<() => void>;
};

export type SentenceSpeechBridge = Readonly<{
  /** Compatible with assistant-ui `LocalRuntimeOptions.adapters.speech`. */
  adapter: SpeechSynthesisAdapter;
  begin(turnId: string): void;
  pushTextDelta(turnId: string, delta: string): void;
  finish(turnId: string): void;
  /** Speaks a completed response while feeding the bounded queue as capacity opens. */
  replayText(turnId: string, text: string): void;
  pause(): void;
  resume(): void;
  cancel(turnId?: string): void;
  getSnapshot(): SpeechBridgeSnapshot;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}>;

export type SpeechBridgeSnapshot = Readonly<{
  turnId: string | null;
  queuedSentences: number;
  /** The current sentence, retained only while its utterance is active. */
  activeText: string | null;
  /** Completed utterances in the current turn, used only for local pose timing. */
  spokenSentences: number;
  speaking: boolean;
  paused: boolean;
  status: "idle" | "running" | "cancelled" | "error";
  error: "sentence-overflow" | "queue-overflow" | "sink-error" | null;
}>;

function createUtterance(
  state: MutableUtterance,
  cancel: () => void,
): SpeechSynthesisAdapter.Utterance {
  return {
    get status() {
      return state.status;
    },
    cancel,
    subscribe(callback) {
      state.listeners.add(callback);
      return () => state.listeners.delete(callback);
    },
  };
}

/**
 * Bounds local speech work to a small sentence queue. A new turn does not speak
 * text from an older turn, and cancellation interrupts queued and active output.
 */
export function createSentenceSpeechBridge(
  sink: SpeechSink,
  options: Readonly<{
    maxQueuedSentences?: number;
    maxSentenceCharacters?: number;
  }> = {},
): SentenceSpeechBridge {
  const maxQueuedSentences = options.maxQueuedSentences ?? 4;
  const maxSentenceCharacters = options.maxSentenceCharacters ?? 280;
  let disposed = false;
  let paused = false;
  let activeTurnId: string | null = null;
  let turnFinished = false;
  let spokenSentences = 0;
  let chunker = createSentenceChunker(maxSentenceCharacters);
  let queue: QueueItem[] = [];
  let active: QueueItem | null = null;
  let replayText: string | null = null;
  let replayOffset = 0;
  let terminalError: SpeechBridgeSnapshot["error"] = null;
  const listeners = new Set<() => void>();
  let bridgeSnapshot: SpeechBridgeSnapshot = {
    turnId: null,
    queuedSentences: 0,
    activeText: null,
    spokenSentences: 0,
    speaking: false,
    paused: false,
    status: "idle",
    error: null,
  };

  const publish = (
    status: SpeechBridgeSnapshot["status"],
    error: SpeechBridgeSnapshot["error"] = null,
  ) => {
    bridgeSnapshot = {
      turnId: activeTurnId,
      queuedSentences: queue.length,
      activeText: active?.text ?? null,
      spokenSentences,
      speaking: active !== null,
      paused,
      status,
      error,
    };
    for (const listener of listeners) listener();
  };

  const notify = (utterance: MutableUtterance) => {
    for (const listener of utterance.listeners) listener();
  };
  const end = (
    utterance: MutableUtterance,
    reason: "finished" | "cancelled" | "error",
    error?: unknown,
  ) => {
    if (utterance.status.type === "ended") return;
    utterance.status =
      reason === "error" ? { type: "ended", reason, error } : { type: "ended", reason };
    notify(utterance);
  };
  const pump = () => {
    if (disposed || paused || active || queue.length === 0) return;
    active = queue.shift()!;
    active.utterance.status = { type: "running" };
    notify(active.utterance);
    publish("running");
    const item = active;
    let sinkFailed = false;
    // Invoke immediately so local speech may start promptly, while converting a
    // synchronous sink exception into the same typed error path as a rejection.
    let speech: Promise<void> | void;
    try {
      speech = sink.speak(normalizeSpeechText(projectSemanticSpeech(item.text)), item.abort.signal);
    } catch (error) {
      speech = Promise.reject(error);
    }
    void Promise.resolve(speech)
      .then(
        () => {
          if (!item.abort.signal.aborted && activeTurnId) spokenSentences += 1;
          end(item.utterance, item.abort.signal.aborted ? "cancelled" : "finished");
        },
        (error) => {
          sinkFailed = !item.abort.signal.aborted;
          end(item.utterance, item.abort.signal.aborted ? "cancelled" : "error", error);
        },
      )
      .finally(() => {
        if (active === item) active = null;
        if (sinkFailed) {
          for (const queued of queue.splice(0)) {
            queued.abort.abort();
            end(queued.utterance, "cancelled");
          }
          activeTurnId = null;
          turnFinished = false;
          spokenSentences = 0;
          terminalError = "sink-error";
          publish("error", "sink-error");
          return;
        }
        if (terminalError) {
          publish("error", terminalError);
          return;
        }
        drainReplay();
        if (!disposed && queue.length === 0) {
          if (turnFinished) {
            activeTurnId = null;
            spokenSentences = 0;
          }
          publish(turnFinished || activeTurnId ? "idle" : "cancelled");
        }
        pump();
      });
  };
  const drainReplay = () => {
    if (disposed || paused || replayText === null || activeTurnId === null) return;
    while (replayOffset < replayText.length) {
      if (queue.length + (active ? 1 : 0) >= maxQueuedSentences) return;
      const sentences = chunker.push(replayText[replayOffset]!);
      replayOffset += 1;
      for (const sentence of sentences) {
        if (!enqueue(sentence)) {
          fail("queue-overflow");
          return;
        }
      }
      if (chunker.hasOverflowed()) {
        fail("sentence-overflow");
        return;
      }
    }
    const remaining = chunker.flush();
    replayText = null;
    replayOffset = 0;
    for (const sentence of remaining) {
      if (!enqueue(sentence)) {
        fail("queue-overflow");
        return;
      }
    }
    turnFinished = true;
    if (!active && queue.length === 0) {
      activeTurnId = null;
      spokenSentences = 0;
      publish("idle");
    }
  };
  const enqueue = (text: string): SpeechSynthesisAdapter.Utterance | null => {
    if (disposed || !text) return null;
    if (queue.length + (active ? 1 : 0) >= maxQueuedSentences) return null;
    const state: MutableUtterance = {
      status: { type: "starting" },
      cancelled: false,
      listeners: new Set(),
    };
    const item: QueueItem = {
      text,
      abort: new AbortController(),
      utterance: state,
    };
    const utterance = createUtterance(state, () => {
      if (state.cancelled) return;
      state.cancelled = true;
      item.abort.abort();
      const queuedAt = queue.indexOf(item);
      if (queuedAt >= 0) {
        queue.splice(queuedAt, 1);
        end(state, "cancelled");
      }
    });
    queue.push(item);
    publish("running");
    pump();
    return utterance;
  };
  const cancelAll = () => {
    chunker.clear();
    replayText = null;
    replayOffset = 0;
    const current = active;
    active = null;
    current?.abort.abort();
    for (const item of queue.splice(0)) {
      item.abort.abort();
      end(item.utterance, "cancelled");
    }
  };
  const fail = (error: SpeechBridgeSnapshot["error"]) => {
    cancelAll();
    activeTurnId = null;
    turnFinished = false;
    spokenSentences = 0;
    terminalError = error;
    publish("error", error);
  };

  return {
    adapter: {
      speak(text) {
        const utterance = enqueue(text);
        if (utterance) return utterance;
        const state: MutableUtterance = {
          status: {
            type: "ended",
            reason: "error",
            error: new Error("Speech queue is full."),
          },
          cancelled: true,
          listeners: new Set(),
        };
        fail("queue-overflow");
        return createUtterance(state, () => {});
      },
    },
    begin(turnId) {
      if (disposed || activeTurnId === turnId) return;
      cancelAll();
      activeTurnId = turnId;
      turnFinished = false;
      spokenSentences = 0;
      terminalError = null;
      chunker = createSentenceChunker(maxSentenceCharacters);
      publish("idle");
    },
    pushTextDelta(turnId, delta) {
      if (disposed || activeTurnId !== turnId) return;
      for (const sentence of chunker.push(delta)) {
        if (!enqueue(sentence)) {
          fail("queue-overflow");
          return;
        }
      }
      if (chunker.hasOverflowed()) fail("sentence-overflow");
    },
    finish(turnId) {
      if (disposed || activeTurnId !== turnId) return;
      for (const sentence of chunker.flush()) {
        if (!enqueue(sentence)) {
          fail("queue-overflow");
          return;
        }
      }
      turnFinished = true;
      if (!active && queue.length === 0) {
        activeTurnId = null;
        spokenSentences = 0;
        publish("idle");
      }
    },
    replayText(turnId, text) {
      if (disposed || !text.trim()) return;
      cancelAll();
      activeTurnId = turnId;
      turnFinished = false;
      spokenSentences = 0;
      terminalError = null;
      chunker = createSentenceChunker(maxSentenceCharacters);
      replayText = text;
      replayOffset = 0;
      publish("running");
      drainReplay();
      pump();
    },
    pause() {
      if (disposed || paused) return;
      paused = true;
      publish(terminalError ? "error" : activeTurnId ? "running" : "idle", terminalError);
    },
    resume() {
      if (disposed || !paused) return;
      paused = false;
      drainReplay();
      publish(terminalError ? "error" : activeTurnId ? "running" : "idle", terminalError);
      pump();
    },
    cancel(turnId) {
      if (disposed || (turnId !== undefined && turnId !== activeTurnId)) return;
      cancelAll();
      activeTurnId = null;
      turnFinished = false;
      spokenSentences = 0;
      terminalError = null;
      paused = false;
      publish("cancelled");
    },
    getSnapshot: () => bridgeSnapshot,
    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAll();
      activeTurnId = null;
      turnFinished = false;
      spokenSentences = 0;
      terminalError = null;
      paused = false;
      publish("cancelled");
      listeners.clear();
    },
  };
}
