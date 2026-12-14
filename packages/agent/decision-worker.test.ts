import assert from "node:assert/strict";
import test from "node:test";
import { patchDecisionQuestion } from "./decision-routing.ts";
import {
  createPatchDecisionClient,
  createPatchDecisionHost,
  type PatchDecisionModel,
  type PatchDecisionRequest,
  type PatchDecisionResponse,
  type PatchDecisionWorkerPort,
} from "./decision-worker.ts";

// Synthetic adapter only: these checks prove lifecycle/protocol, not D1 inference.
function result(choice = "budget") {
  return {
    choice,
    probabilities: Object.fromEntries(
      patchDecisionQuestion.options.map((option) => [option, option === choice ? 0.92 : 0.01]),
    ),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

class TestWorker implements PatchDecisionWorkerPort {
  onmessage: PatchDecisionWorkerPort["onmessage"] = null;
  onerror: PatchDecisionWorkerPort["onerror"] = null;
  onmessageerror: PatchDecisionWorkerPort["onmessageerror"] = null;
  terminated = false;
  requests: PatchDecisionRequest[] = [];
  readonly receive?: (message: unknown) => Promise<void>;
  constructor(receive?: (message: unknown) => Promise<void>) {
    this.receive = receive;
  }
  postMessage(message: PatchDecisionRequest) {
    this.requests.push(message);
    void this.receive?.(structuredClone(message));
  }
  emit(data: unknown) {
    this.onmessage?.(new MessageEvent("message", { data }));
  }
  terminate() {
    this.terminated = true;
  }
}

// Native Worker can satisfy the port without casts or an adapter class.
function nativeWorkerPort(worker: Worker): PatchDecisionWorkerPort {
  return worker;
}
void nativeWorkerPort;

test("lazy worker reuses one model and only asks the shared read-topic question", async () => {
  let loads = 0;
  let releases = 0;
  const seen: string[] = [];
  const model: PatchDecisionModel = {
    async classify(text, question) {
      assert.equal(question, patchDecisionQuestion);
      seen.push(text);
      return result();
    },
    dispose() {
      releases++;
    },
  };
  const host = createPatchDecisionHost({
    async loadModel() {
      loads++;
      return model;
    },
    postMessage(response) {
      worker.emit(structuredClone(response));
    },
  });
  const worker = new TestWorker(host.receive);
  let creates = 0;
  const client = createPatchDecisionClient({
    createWorker() {
      creates++;
      return worker;
    },
  });
  assert.equal(loads, 0);
  assert.equal(creates, 0);
  for (const text of ["Explain my synthetic budget", "Show my sample savings"]) {
    assert.deepEqual(await client.classify(text), {
      kind: "read",
      intent: "budget",
      confidence: 0.92,
    });
  }
  assert.equal(loads, 1);
  assert.equal(creates, 1);
  assert.equal(seen.length, 2);
  client.dispose();
  await host.dispose();
  assert.equal(worker.terminated, true);
  assert.equal(releases, 1);
});

test("bounded input and pre-aborted requests never create a worker", async () => {
  let creates = 0;
  const client = createPatchDecisionClient({
    createWorker() {
      creates++;
      return new TestWorker();
    },
  });
  for (const input of ["", "  ", "a".repeat(4_001)]) {
    await assert.rejects(client.classify(input), RangeError);
  }
  await assert.rejects(client.classify("synthetic", AbortSignal.abort()), { name: "AbortError" });
  assert.equal(creates, 0);
  client.dispose();
});

test("single flight rejects concurrent callers, ignores stale IDs and normalizes output", async () => {
  const worker = new TestWorker();
  const client = createPatchDecisionClient({ createWorker: () => worker });
  const pending = client.classify("synthetic");
  await assert.rejects(client.classify("also synthetic"), /busy/);
  worker.emit({ id: 999, result: result("summary") });
  worker.emit({ id: 1, result: { choice: "execute-transfer" } });
  assert.deepEqual(await pending, { kind: "abstain", reason: "invalid-result" });
  client.dispose();
});

test("abort terminates in-flight work and the next request gets a fresh worker", async () => {
  const workers: TestWorker[] = [];
  const client = createPatchDecisionClient({
    createWorker() {
      const worker = new TestWorker();
      workers.push(worker);
      return worker;
    },
  });
  const abort = new AbortController();
  const pending = client.classify("synthetic", abort.signal);
  const rejection = assert.rejects(pending, { name: "AbortError" });
  const lateListener = workers[0].onmessage;
  abort.abort();
  await rejection;
  assert.equal(workers[0].terminated, true);
  const next = client.classify("new synthetic");
  lateListener?.(new MessageEvent("message", { data: { id: 1, result: result() } }));
  workers[1].emit({ id: 2, result: result("payday") });
  assert.deepEqual(await next, { kind: "read", intent: "payday", confidence: 0.92 });
  client.dispose();
});

test("timeout releases the worker without automatic retry", async () => {
  let creates = 0;
  const worker = new TestWorker();
  const client = createPatchDecisionClient({
    timeoutMs: 5,
    createWorker() {
      creates++;
      return worker;
    },
  });
  await assert.rejects(client.classify("synthetic"), /timed out/);
  assert.equal(worker.terminated, true);
  assert.equal(creates, 1);
  client.dispose();
});

test("worker failures reject without exposing model errors or input text", async () => {
  const privateError = "private model internals";
  const host = createPatchDecisionHost({
    async loadModel() {
      throw new Error(privateError);
    },
    postMessage(response) {
      worker.emit(response);
    },
  });
  const worker = new TestWorker(host.receive);
  const client = createPatchDecisionClient({ createWorker: () => worker });
  await assert.rejects(client.classify("synthetic finance prompt"), {
    message: "Decision inference failed",
  });
  assert.equal(worker.terminated, true);
  await host.dispose();
  client.dispose();
  const unavailable = createPatchDecisionClient({
    createWorker() {
      throw new Error(privateError);
    },
  });
  await assert.rejects(unavailable.classify("synthetic"), {
    message: "Decision worker unavailable",
  });
  unavailable.dispose();
});

test("message errors terminate work, and dispose is terminal and idempotent", async () => {
  const worker = new TestWorker();
  const client = createPatchDecisionClient({ createWorker: () => worker });
  const pending = client.classify("synthetic");
  worker.onmessageerror?.(new MessageEvent("messageerror"));
  await assert.rejects(pending, /message failed/);
  client.dispose();
  client.dispose();
  await assert.rejects(client.classify("synthetic"), /disposed/);
});

test("dispose cancels a pending caller and drops late results", async () => {
  const worker = new TestWorker();
  const client = createPatchDecisionClient({ createWorker: () => worker });
  const pending = client.classify("synthetic");
  const rejection = assert.rejects(pending, { name: "AbortError" });
  client.dispose();
  worker.emit({ id: 1, result: result() });
  await rejection;
  assert.equal(worker.onmessage, null);
});

test("host rejects invalid messages and concurrent GPU inference", async () => {
  const loaded = deferred<PatchDecisionModel>();
  let loads = 0;
  const responses: PatchDecisionResponse[] = [];
  const host = createPatchDecisionHost({
    loadModel() {
      loads++;
      return loaded.promise;
    },
    postMessage(response) {
      responses.push(response);
    },
  });
  for (const invalid of [
    null,
    {},
    { id: 0, text: "synthetic" },
    { id: 1, text: "" },
    { id: 1, text: "synthetic", question: "arbitrary" },
  ]) {
    await host.receive(invalid);
  }
  assert.equal(loads, 0);
  const pending = host.receive({ id: 1, text: "synthetic" });
  await host.receive({ id: 2, text: "also synthetic" });
  assert.deepEqual(responses, [{ id: 2, error: "busy" }]);
  loaded.resolve({
    async classify() {
      return result();
    },
    dispose() {},
  });
  await pending;
  assert.equal(responses.length, 2);
  await host.dispose();
});

test("host disposal during load releases the late model and never runs inference", async () => {
  const loaded = deferred<PatchDecisionModel>();
  let releases = 0;
  const host = createPatchDecisionHost({
    loadModel: () => loaded.promise,
    postMessage() {
      assert.fail("late result");
    },
  });
  const pending = host.receive({ id: 1, text: "synthetic" });
  const disposing = host.dispose();
  loaded.resolve({
    async classify() {
      assert.fail("late inference");
    },
    dispose() {
      releases++;
    },
  });
  await Promise.all([pending, disposing]);
  await host.dispose();
  assert.equal(releases, 1);
});

test("host waits for active GPU work before disposing and suppresses its late result", async () => {
  const inference = deferred<unknown>();
  const started = deferred<void>();
  let releases = 0;
  const host = createPatchDecisionHost({
    async loadModel() {
      return {
        classify() {
          started.resolve();
          return inference.promise;
        },
        dispose() {
          releases++;
        },
      };
    },
    postMessage() {
      assert.fail("result after disposal");
    },
  });
  const pending = host.receive({ id: 1, text: "synthetic" });
  await started.promise;
  const disposing = host.dispose();
  assert.equal(releases, 0);
  inference.resolve(result());
  await Promise.all([pending, disposing]);
  assert.equal(releases, 1);
});
