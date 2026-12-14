import { env as transformersEnv } from "@huggingface/transformers";
import { env as kokoroEnv, KokoroTTS } from "kokoro-js";

type LoadMessage = Readonly<{ type: "load" }>;
type GenerateMessage = Readonly<{ type: "generate"; id: number; text: string }>;
type IncomingMessage = LoadMessage | GenerateMessage;

const modelPath = "/models/patch";
const voicePath = "/models/patch/voices/am_fenrir.bin";
const remoteVoicePath =
  "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/am_fenrir.bin";
const ortModulePath = "/models/patch/ort/ort-wasm-simd-threaded.jsep.mjs";
const ortWasmPath = "/models/patch/ort/ort-wasm-simd-threaded.jsep.wasm";
let model: KokoroTTS | null = null;
let loading: Promise<void> | null = null;
let ortModuleUrl: string | null = null;
const workerScope = self as unknown as Readonly<{
  postMessage(message: unknown, transfer?: readonly Transferable[]): void;
}>;

function send(message: unknown, transfer?: readonly Transferable[]) {
  workerScope.postMessage(message, transfer);
}

function messageFor(error: unknown) {
  console.error("Patch local voice worker failed", error);
  return "The local voice model could not start.";
}

async function configureLocalAssets() {
  transformersEnv.allowLocalModels = true;
  transformersEnv.allowRemoteModels = false;
  // A path ID is used below, so this is defensive for any nested loader request.
  transformersEnv.localModelPath = "/models/";
  const nativeFetch = globalThis.fetch.bind(globalThis);
  // Retire only our rejected FP16 weights, never household/offline caches.
  try {
    const cache = await caches.open("transformers-cache");
    await cache.delete(
      new URL(`${modelPath}/onnx/model_fp16.onnx`, globalThis.location.origin).href,
    );
  } catch {
    // Cache Storage is optional; the selected model still loads from local assets.
  }
  // Vite serves public files but rejects a runtime ESM import from `/public`.
  // The ORT glue module has no imports, so load it as text and give ORT a blob
  // module URL. Its explicit `wasm` URL keeps the binary same-origin too.
  if (!ortModuleUrl) {
    const response = await nativeFetch(ortModulePath);
    if (!response.ok) throw new Error("Local WebGPU runtime files are unavailable.");
    ortModuleUrl = URL.createObjectURL(
      new Blob([await response.text()], { type: "text/javascript" }),
    );
  }
  kokoroEnv.wasmPaths = {
    mjs: ortModuleUrl,
    wasm: new URL(ortWasmPath, globalThis.location.origin).href,
  };

  globalThis.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === remoteVoicePath) return nativeFetch(voicePath, init);
    if (new URL(url, globalThis.location.origin).origin !== globalThis.location.origin) {
      return Promise.reject(new Error("External model access is disabled."));
    }
    return nativeFetch(input, init);
  };
}

async function load() {
  if (model) return;
  const webGpuNavigator = globalThis.navigator as Navigator & { gpu?: unknown };
  if (!webGpuNavigator.gpu) throw new Error("WebGPU is unavailable.");
  if (loading) return loading;
  await configureLocalAssets();
  loading = KokoroTTS.from_pretrained(modelPath, {
    device: "webgpu",
    dtype: "fp32",
    progress_callback(progress) {
      send({ type: "progress", progress });
    },
  })
    .then((loaded) => {
      model = loaded;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

self.onmessage = async (event: MessageEvent<IncomingMessage>) => {
  const message = event.data;
  try {
    if (message.type === "load") {
      await load();
      send({ type: "ready" });
      return;
    }
    await load();
    const audio = await model!.generate(message.text, { voice: "am_fenrir", speed: 0.92 });
    // RawAudio may share storage with inference tensors; copy before transfer.
    const samples = new Float32Array(audio.audio);
    send(
      { type: "audio", id: message.id, samples: samples.buffer, sampleRate: audio.sampling_rate },
      [samples.buffer],
    );
  } catch (error) {
    send({
      type: "error",
      id: message.type === "generate" ? message.id : undefined,
      message: messageFor(error),
    });
  }
};
