import assert from "node:assert/strict";
import test from "node:test";
import { createWebGpuSpeechSink } from "./webgpu-speech.ts";

type WorkerRequest = Readonly<{ type: "load" } | { type: "generate"; id: number; text: string }>;

class ReadyThenFailWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(request: WorkerRequest) {
    if (request.type === "load") {
      queueMicrotask(() =>
        this.onmessage?.(new MessageEvent("message", { data: { type: "ready" } })),
      );
    } else {
      queueMicrotask(() =>
        this.onmessage?.(
          new MessageEvent("message", {
            data: { type: "error", id: request.id, message: "synthetic generation error" },
          }),
        ),
      );
    }
  }
  terminate() {}
}

function installBrowserMocks(
  options: Readonly<{
    worker: new () => unknown;
    resumeFails?: boolean;
    resumeGate?: Promise<void>;
    onSourceStart?: () => void;
    onSourceStop?: () => void;
  }>,
) {
  const originalWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const originalAudioContext = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  const originalConsoleError = console.error;
  Object.defineProperty(globalThis, "Worker", {
    configurable: true,
    value: options.worker,
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { gpu: {} },
  });
  Object.defineProperty(globalThis, "AudioContext", {
    configurable: true,
    value: class {
      state = "suspended";
      destination = {};
      async resume() {
        if (options.resumeFails) throw new Error("synthetic resume error");
        await options.resumeGate;
        this.state = "running";
      }
      async suspend() {
        this.state = "suspended";
      }
      createBuffer(_channels: number, length: number, sampleRate: number) {
        return {
          length,
          sampleRate,
          copyToChannel() {},
        };
      }
      createBufferSource() {
        return {
          buffer: null as unknown,
          onended: null as (() => void) | null,
          connect() {},
          start() {
            options.onSourceStart?.();
          },
          stop() {
            options.onSourceStop?.();
          },
        };
      }
      async close() {}
    },
  });
  console.error = () => undefined;
  return () => {
    for (const [key, descriptor] of [
      ["Worker", originalWorker],
      ["navigator", originalNavigator],
      ["AudioContext", originalAudioContext],
    ] as const) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    console.error = originalConsoleError;
  };
}

class AudioWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(request: WorkerRequest) {
    if (request.type === "load") {
      queueMicrotask(() =>
        this.onmessage?.(new MessageEvent("message", { data: { type: "ready" } })),
      );
    } else {
      queueMicrotask(() =>
        this.onmessage?.(
          new MessageEvent("message", {
            data: {
              type: "audio",
              id: request.id,
              samples: new Float32Array([0, 0.1, 0]).buffer,
              sampleRate: 24000,
            },
          }),
        ),
      );
    }
  }
  terminate() {}
}

test("a first sentence can start local loading when preload has not updated idle state yet", async () => {
  const restore = installBrowserMocks({ worker: ReadyThenFailWorker });
  const sink = createWebGpuSpeechSink();
  try {
    await sink.unlock();
    await assert.rejects(
      async () => sink.speak("Hello there.", new AbortController().signal),
      /synthetic generation error/,
    );
    assert.equal(sink.getSnapshot().phase, "error");
    assert.match(sink.getSnapshot().message ?? "", /written response is still available/);
  } finally {
    sink.dispose();
    restore();
  }
});

test("a first sentence waits for an in-flight audio resume", async () => {
  let finishResume!: () => void;
  const resumeGate = new Promise<void>((resolve) => {
    finishResume = resolve;
  });
  const restore = installBrowserMocks({ worker: ReadyThenFailWorker, resumeGate });
  const sink = createWebGpuSpeechSink();
  try {
    const unlock = sink.unlock();
    const speech = assert.rejects(
      async () => sink.speak("Hello there.", new AbortController().signal),
      /synthetic generation error/,
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(sink.getSnapshot().phase, "idle");
    finishResume();
    await unlock;
    await speech;
    assert.equal(sink.getSnapshot().phase, "error");
  } finally {
    sink.dispose();
    restore();
  }
});

test("a worker startup exception becomes a visible load failure", async () => {
  const restore = installBrowserMocks({
    worker: class {
      constructor() {
        throw new Error("synthetic Worker constructor failure");
      }
    },
  });
  const sink = createWebGpuSpeechSink();
  try {
    await assert.rejects(sink.load(), /synthetic Worker constructor failure/);
    assert.equal(sink.getSnapshot().phase, "error");
    assert.match(sink.getSnapshot().message ?? "", /could not start/);
  } finally {
    sink.dispose();
    restore();
  }
});

test("an AudioContext resume failure is surfaced instead of leaving narration silent", async () => {
  const restore = installBrowserMocks({ worker: ReadyThenFailWorker, resumeFails: true });
  const sink = createWebGpuSpeechSink();
  try {
    await assert.rejects(sink.unlock(), /synthetic resume error/);
    assert.equal(sink.getSnapshot().phase, "error");
    assert.match(sink.getSnapshot().message ?? "", /Audio could not start/);
  } finally {
    sink.dispose();
    restore();
  }
});

test("pause and resume preserve the active AudioBufferSource instead of restarting it", async () => {
  let starts = 0;
  let stops = 0;
  const restore = installBrowserMocks({
    worker: AudioWorker,
    onSourceStart: () => {
      starts += 1;
    },
    onSourceStop: () => {
      stops += 1;
    },
  });
  const sink = createWebGpuSpeechSink();
  try {
    await sink.unlock();
    const speaking = Promise.resolve(
      sink.speak("Keep this sentence moving.", new AbortController().signal),
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(starts, 1);
    await sink.pause();
    assert.equal(sink.getSnapshot().phase, "paused");
    await sink.resume();
    assert.equal(sink.getSnapshot().phase, "playing");
    assert.equal(starts, 1);
    assert.equal(stops, 0);
    sink.cancel();
    await assert.rejects(speaking, { name: "AbortError" });
    assert.equal(stops, 1);
  } finally {
    sink.dispose();
    restore();
  }
});
