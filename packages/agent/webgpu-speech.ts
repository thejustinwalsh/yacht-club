import type { SpeechSink } from "./sentence-speech.ts";

export type WebGpuSpeechProgress = Readonly<{
  file: string | null;
  loaded: number | null;
  total: number | null;
}>;

export type WebGpuSpeechSnapshot = Readonly<{
  phase:
    | "idle"
    | "loading"
    | "ready"
    | "synthesizing"
    | "playing"
    | "paused"
    | "unsupported"
    | "error";
  progress: WebGpuSpeechProgress | null;
  /** Present once local PCM has been returned by the WebGPU worker. */
  audio?: Readonly<{ sampleCount: number; sampleRate: number }>;
  /** Concise UI-safe state; detailed errors remain in the browser console. */
  message: string | null;
}>;

export type WebGpuSpeechSink = SpeechSink &
  Readonly<{
    /** Starts the local model download/load. Call only from an explicit voice opt-in. */
    load(): Promise<void>;
    /** Creates or resumes Web Audio. This must run directly in a user gesture. */
    unlock(): Promise<void>;
    /** Suspends the existing AudioContext without resetting playback position. */
    pause(): Promise<void>;
    /** Resumes the same AudioContext and any suspended utterance. */
    resume(): Promise<void>;
    cancel(): void;
    dispose(): void;
    getSnapshot(): WebGpuSpeechSnapshot;
    subscribe(listener: () => void): () => void;
  }>;

type WorkerProgress = Readonly<{
  status?: string;
  file?: string;
  loaded?: number;
  total?: number;
}>;

type WorkerMessage =
  | Readonly<{ type: "progress"; progress: WorkerProgress }>
  | Readonly<{ type: "ready" }>
  | Readonly<{ type: "audio"; id: number; samples: ArrayBuffer; sampleRate: number }>
  | Readonly<{ type: "error"; id?: number; message: string }>;

type PendingSpeech = Readonly<{
  resolve: () => void;
  reject: (reason: unknown) => void;
}>;

const idleSnapshot: WebGpuSpeechSnapshot = {
  phase: "idle",
  progress: null,
  message: null,
};

function abortError() {
  return new DOMException("Speech cancelled", "AbortError");
}

function errorMessage(error: unknown) {
  console.error("Patch WebGPU speech failed", error);
  return "The local voice model could not start.";
}

/**
 * Browser-only, local Kokoro playback. Inference remains in a module worker and
 * every model/voice request is handled by the worker's local-only policy.
 */
export function createWebGpuSpeechSink(): WebGpuSpeechSink {
  let disposed = false;
  let worker: Worker | null = null;
  let context: AudioContext | null = null;
  let resumePromise: Promise<void> | null = null;
  let source: AudioBufferSourceNode | null = null;
  let loadPromise: Promise<void> | null = null;
  let resolveLoad: (() => void) | null = null;
  let rejectLoad: ((reason: unknown) => void) | null = null;
  let nextRequestId = 1;
  let generatingId: number | null = null;
  let playback: PendingSpeech | null = null;
  let paused = false;
  const pending = new Map<number, PendingSpeech>();
  const listeners = new Set<() => void>();
  let snapshot = idleSnapshot;

  const publish = (next: WebGpuSpeechSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };
  const publishPaused = () => publish({ ...snapshot, phase: "paused", message: "Speech paused." });
  const failLoad = (error: unknown) => {
    const reject = rejectLoad;
    terminateWorker();
    rejectPending(error);
    resolveLoad = null;
    rejectLoad = null;
    loadPromise = null;
    publish({ phase: "error", progress: null, message: errorMessage(error) });
    reject?.(error);
  };
  const finishLoad = () => {
    const resolve = resolveLoad;
    resolveLoad = null;
    rejectLoad = null;
    loadPromise = null;
    publish({ phase: "ready", progress: null, message: "Local voice ready." });
    resolve?.();
  };
  const rejectPending = (reason: unknown) => {
    for (const [id, request] of pending) {
      pending.delete(id);
      request.reject(reason);
    }
    generatingId = null;
  };
  const stopPlayback = () => {
    const playing = source;
    source = null;
    if (playing) {
      playing.onended = null;
      playing.stop();
    }
  };
  const terminateWorker = () => {
    const current = worker;
    worker = null;
    current?.terminate();
  };
  const resumeAudio = () => {
    if (!context) return Promise.reject(new Error("Web Audio is unavailable."));
    if (context.state === "running") return Promise.resolve();
    if (resumePromise) return resumePromise;
    let pendingResume: Promise<void>;
    pendingResume = Promise.resolve()
      .then(() => context?.resume())
      .then(() => {
        if (!context || context.state !== "running") {
          throw new Error("AudioContext remained suspended after resume.");
        }
      })
      .catch((error: unknown) => {
        publish({
          phase: "error",
          progress: null,
          message: "Audio could not start. Try enabling voice again.",
        });
        throw error;
      })
      .finally(() => {
        if (resumePromise === pendingResume) resumePromise = null;
      });
    resumePromise = pendingResume;
    return pendingResume;
  };
  const handleMessage = (event: MessageEvent<WorkerMessage>) => {
    if (disposed) return;
    const message = event.data;
    if (message.type === "progress") {
      if (paused) return;
      publish({
        phase: "loading",
        progress: {
          file: message.progress.file ?? null,
          loaded: message.progress.loaded ?? null,
          total: message.progress.total ?? null,
        },
        message: "Preparing local voice…",
      });
      return;
    }
    if (message.type === "ready") {
      if (paused) return;
      finishLoad();
      return;
    }
    if (message.type === "error") {
      if (message.id !== undefined) {
        pending.get(message.id)?.reject(new Error(message.message));
        pending.delete(message.id);
        if (generatingId === message.id) generatingId = null;
        publish({
          phase: "error",
          progress: null,
          message: "Local speech could not be generated. The written response is still available.",
        });
        return;
      }
      failLoad(new Error(message.message));
      return;
    }
    const request = pending.get(message.id);
    pending.delete(message.id);
    if (!request || generatingId !== message.id) return;
    if (!context) {
      request.reject(new Error("Voice playback is unavailable."));
      return;
    }
    generatingId = null;
    try {
      const samples = new Float32Array(message.samples);
      const buffer = context.createBuffer(1, samples.length, message.sampleRate);
      buffer.copyToChannel(samples, 0);
      const nextSource = context.createBufferSource();
      source = nextSource;
      playback = request;
      nextSource.buffer = buffer;
      nextSource.connect(context.destination);
      nextSource.onended = () => {
        if (source === nextSource) source = null;
        if (playback === request) playback = null;
        publish({ phase: "ready", progress: null, message: "Local voice ready." });
        request.resolve();
      };
      nextSource.start();
      publish({
        phase: paused ? "paused" : "playing",
        progress: null,
        audio: { sampleCount: samples.length, sampleRate: message.sampleRate },
        message: paused ? "Speech paused." : "Speaking locally…",
      });
    } catch (error) {
      publish({ phase: "error", progress: null, message: errorMessage(error) });
      request.reject(error);
    }
  };
  const ensureWorker = () => {
    if (worker) return worker;
    const next = new Worker(new URL("./webgpu-speech.worker.ts", import.meta.url), {
      type: "module",
    });
    next.onmessage = handleMessage;
    next.onerror = (event) => failLoad(event.error ?? new Error(event.message));
    worker = next;
    return next;
  };

  const load = () => {
    if (disposed) return Promise.reject(new Error("Speech sink is disposed."));
    if (snapshot.phase === "unsupported")
      return Promise.reject(new Error(snapshot.message ?? "WebGPU is unavailable."));
    if (
      snapshot.phase === "ready" ||
      snapshot.phase === "synthesizing" ||
      snapshot.phase === "playing"
    )
      return Promise.resolve();
    if (loadPromise) return loadPromise;
    if (
      typeof Worker === "undefined" ||
      typeof navigator === "undefined" ||
      !("gpu" in navigator)
    ) {
      publish({
        phase: "unsupported",
        progress: null,
        message: "WebGPU is unavailable on this device.",
      });
      return Promise.reject(new Error("WebGPU is unavailable."));
    }
    publish({ phase: "loading", progress: null, message: "Preparing local voice…" });
    const pendingLoad = new Promise<void>((resolve, reject) => {
      resolveLoad = resolve;
      rejectLoad = reject;
    });
    loadPromise = pendingLoad;
    try {
      ensureWorker().postMessage({ type: "load" });
    } catch (error) {
      failLoad(error);
    }
    return pendingLoad;
  };

  return {
    load,
    async unlock() {
      if (disposed) throw new Error("Speech sink is disposed.");
      if (typeof AudioContext === "undefined") {
        publish({
          phase: "unsupported",
          progress: null,
          message: "Web Audio is unavailable on this device.",
        });
        throw new Error("Web Audio is unavailable.");
      }
      try {
        context ??= new AudioContext();
        await resumeAudio();
      } catch (error) {
        publish({
          phase: "error",
          progress: null,
          message: "Audio could not start. Try enabling voice again.",
        });
        throw error;
      }
    },
    async pause() {
      if (disposed || paused) return;
      paused = true;
      try {
        if (context?.state === "running") await context.suspend();
        publishPaused();
      } catch (error) {
        paused = false;
        publish({ phase: "error", progress: null, message: "Speech could not be paused." });
        throw error;
      }
    },
    async resume() {
      if (disposed || !paused) return;
      try {
        if (context) await resumeAudio();
        paused = false;
        if (playback) {
          publish({ ...snapshot, phase: "playing", message: "Speaking locally…" });
        } else if (generatingId !== null) {
          publish({ ...snapshot, phase: "synthesizing", message: "Speaking locally…" });
        } else {
          publish({ ...snapshot, phase: "ready", message: "Local voice ready." });
        }
      } catch (error) {
        publish({ phase: "error", progress: null, message: "Audio could not resume. Try again." });
        throw error;
      }
    },
    async speak(text, signal) {
      if (signal.aborted) throw abortError();
      if (!context) {
        throw new Error("Voice playback must be unlocked from a user gesture.");
      }
      if (resumePromise) await resumePromise;
      if (signal.aborted) throw abortError();
      if (context.state !== "running") {
        publish({
          phase: "error",
          progress: null,
          message: "Audio could not start. Try enabling voice again.",
        });
        throw new Error("Voice playback must be unlocked from a user gesture.");
      }
      // A response can reach the first sentence before a concurrent preload
      // updates the snapshot. Start local loading instead of dropping that
      // sentence; playback still requires a gesture-unlocked AudioContext.
      await load();
      if (signal.aborted) throw abortError();
      const id = nextRequestId++;
      publish({ phase: "synthesizing", progress: null, message: "Speaking locally…" });
      return new Promise<void>((resolve, reject) => {
        const cancel = () => {
          pending.delete(id);
          const cancellingGeneration = generatingId === id;
          if (cancellingGeneration) {
            generatingId = null;
            // Kokoro inference has no abort primitive. Reset the isolated worker,
            // then preload it locally for a later, explicitly opted-in sentence.
            terminateWorker();
            loadPromise = null;
            publish(idleSnapshot);
          }
          if (playback) playback = null;
          stopPlayback();
          if (!cancellingGeneration) {
            publish({ phase: "ready", progress: null, message: "Local voice ready." });
          }
          reject(abortError());
        };
        signal.addEventListener("abort", cancel, { once: true });
        pending.set(id, {
          resolve: () => {
            signal.removeEventListener("abort", cancel);
            resolve();
          },
          reject: (reason) => {
            signal.removeEventListener("abort", cancel);
            reject(reason);
          },
        });
        generatingId = id;
        if (!worker) {
          pending.delete(id);
          generatingId = null;
          reject(new Error("The local voice worker is unavailable."));
          return;
        }
        worker.postMessage({ type: "generate", id, text });
      });
    },
    cancel() {
      paused = false;
      const currentPlayback = playback;
      playback = null;
      stopPlayback();
      currentPlayback?.reject(abortError());
      if (generatingId !== null) {
        terminateWorker();
        rejectPending(abortError());
        loadPromise = null;
        publish(idleSnapshot);
      } else if (snapshot.phase === "synthesizing" || snapshot.phase === "playing") {
        publish({ phase: "ready", progress: null, message: "Local voice ready." });
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      paused = false;
      const currentPlayback = playback;
      playback = null;
      stopPlayback();
      currentPlayback?.reject(abortError());
      terminateWorker();
      rejectPending(abortError());
      rejectLoad?.(abortError());
      resolveLoad = null;
      rejectLoad = null;
      loadPromise = null;
      void context?.close();
      context = null;
      listeners.clear();
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
