import {
  normalizePatchDecision,
  patchDecisionQuestion,
  type DecisionQuestion,
  type PatchRoutingDecision,
} from "./decision-routing.ts";

const maxInputLength = 4_000;

/** Implement inside the worker using the pinned D1 port, once its source is available. */
export interface PatchDecisionModel {
  classify(text: string, question: DecisionQuestion): Promise<unknown>;
  dispose(): void | Promise<void>;
}

export type PatchDecisionRequest = Readonly<{ id: number; text: string }>;
export type PatchDecisionResponse =
  | Readonly<{ id: number; result: unknown }>
  | Readonly<{ id: number; error: "busy" | "inference-failed" }>;

export interface PatchDecisionWorkerPort {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: PatchDecisionRequest): void;
  terminate(): void;
}

/**
 * Lazy, single-flight inference. Abort/timeout terminate the worker because GPU work
 * may not be abortable. The next request creates a fresh worker; nothing retries.
 * There is deliberately no default worker/model until the actual D1 port is pinned.
 */
export function createPatchDecisionClient(options: {
  createWorker(): PatchDecisionWorkerPort;
  timeoutMs?: number;
}) {
  const timeoutMs = options.timeoutMs ?? 15_000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new RangeError("Invalid timeout");
  let worker: PatchDecisionWorkerPort | null = null;
  let active: { cancel(error: Error): void } | null = null;
  let nextId = 0;
  let disposed = false;

  function terminate() {
    if (!worker) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
    worker = null;
  }

  function classify(text: string, signal?: AbortSignal): Promise<PatchRoutingDecision> {
    if (disposed) return Promise.reject(new Error("Decision client disposed"));
    if (signal?.aborted) return Promise.reject(new DOMException("Cancelled", "AbortError"));
    if (!validInput(text)) return Promise.reject(new RangeError("Invalid decision input"));
    if (active) return Promise.reject(new Error("Decision client busy"));

    return new Promise((resolve, reject) => {
      const id = ++nextId;
      let settled = false;
      const timeout = setTimeout(() => fail(new Error("Decision inference timed out")), timeoutMs);
      const onAbort = () => fail(new DOMException("Cancelled", "AbortError"));
      function finish() {
        if (settled) return false;
        settled = true;
        clearTimeout(timeout);
        signal?.removeEventListener("abort", onAbort);
        active = null;
        return true;
      }
      function fail(error: Error) {
        if (!finish()) return;
        terminate();
        reject(error);
      }
      active = { cancel: fail };
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        worker ??= options.createWorker();
        worker.onmessage = (event) => {
          const response = event.data;
          if (!isRecord(response) || response.id !== id || settled) return;
          if (Object.hasOwn(response, "error")) {
            fail(new Error("Decision inference failed"));
          } else if (Object.hasOwn(response, "result")) {
            const decision = normalizePatchDecision(response.result);
            if (finish()) resolve(decision);
          }
        };
        worker.onerror = () => fail(new Error("Decision worker failed"));
        worker.onmessageerror = () => fail(new Error("Decision worker message failed"));
        worker.postMessage({ id, text });
      } catch {
        fail(new Error("Decision worker unavailable"));
      }
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    active?.cancel(new DOMException("Cancelled", "AbortError"));
    terminate();
  }
  return { classify, dispose };
}

/** Worker-side adapter. Only the fixed shared read-topic question reaches the model. */
export function createPatchDecisionHost(options: {
  loadModel(): Promise<PatchDecisionModel>;
  postMessage(response: PatchDecisionResponse): void;
}) {
  let modelPromise: Promise<PatchDecisionModel> | null = null;
  let busy = false;
  let disposed = false;
  let inFlight: Promise<void> | null = null;

  function receive(message: unknown): Promise<void> {
    if (disposed || !isRequest(message)) return Promise.resolve();
    if (busy) {
      options.postMessage({ id: message.id, error: "busy" });
      return Promise.resolve();
    }
    busy = true;
    inFlight = runRequest(message);
    return inFlight;
  }

  async function runRequest({ id, text }: PatchDecisionRequest) {
    try {
      modelPromise ??= options.loadModel();
      const model = await modelPromise;
      if (disposed) return;
      const result = await model.classify(text, patchDecisionQuestion);
      if (!disposed) options.postMessage({ id, result });
    } catch {
      if (!disposed) options.postMessage({ id, error: "inference-failed" });
    } finally {
      busy = false;
    }
  }

  async function dispose() {
    if (disposed) return;
    disposed = true;
    // Also release a model that finishes loading after the owner has gone away.
    try {
      await inFlight;
      const model = await modelPromise;
      await model?.dispose();
    } catch {
      // No payloads or model errors are logged by this adapter.
    }
  }
  return { receive, dispose };
}

function validInput(text: string): boolean {
  return typeof text === "string" && text.trim().length > 0 && text.length <= maxInputLength;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRequest(value: unknown): value is PatchDecisionRequest {
  return (
    isRecord(value) &&
    Object.keys(value).length === 2 &&
    Number.isSafeInteger(value.id) &&
    typeof value.id === "number" &&
    value.id > 0 &&
    typeof value.text === "string" &&
    validInput(value.text)
  );
}
