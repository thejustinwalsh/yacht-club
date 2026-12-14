# Patch browser voice and decision model review

Reviewed October 7, 2026. The source review downloaded no weights. The follow-up
added a tested decision adapter and worker lifecycle, with no active D1 integration.
A later FP16 browser audition was rejected after the user heard static; FP32 is restored.

## October 8 update: public direct audio classification

The [ONNX Community D1 export](https://huggingface.co/onnx-community/d1-omni-600M-ONNX)
now provides a public browser implementation path. The
[Voice Inbox demo](https://huggingface.co/spaces/shreyask/voice-inbox) demonstrates
audio classification without transcription. The unpublished ruNNtime port
described below is a limitation of that particular implementation, not a blocker
for all browser D1 integrations. Neither demo timing nor model file size is a
Yacht Club performance or memory measurement.

The October 8 product decision selects local STT → existing remote Patch → local
TTS as the default [speech plan](../PATCH-SPEECH-PLAN.md). D1 remains an optional
later experiment, not a required download. The recognized transcript preserves
amounts and dates; authorized tools supply answers. No new speech model or
microphone feature is enabled yet, and the private inference hold remains active.

## Follow-up: the demonstrated ruNNtime port

The author’s [announcement and embedded browser demo](https://www.reddit.com/r/LocalLLaMA/comments/1x03mrh/omnid1_600m_by_liquid_ai_running_in_the_browser/)
confirm that a real port exists and ran on WebGPU. The author says it is plain
TypeScript over TypeGPU, implements the model from matrix multiplication,
attention, normalization and elementwise operations, and reads Hugging Face
safetensors directly. The demo is a recorded synthetic comment feed, not a
published interactive demo. The author reports about 180 ms for four questions
per comment on an M4 Pro and says they had not tested other machines.

I inspected the [public ruNNtime repository](https://github.com/software-mansion/runntime),
its six listed branches, current `main` package source, published npm README,
and current zoo docs. **The D1 model code is not in the public main source,
listed branches, npm release, or documented model zoo.** The author explicitly
says the D1 port is not in the npm release. The post links only to the general
ruNNtime docs; it gives no D1 branch, pull request, source folder, or live demo
URL. The repo has generic core primitives and model zoo code, but the core
entry point itself is described as not yet released as a public package API.
So we can consume ruNNtime zoo today, but cannot import the demonstrated D1
port through a supported public package/API today. The exact blocker is access
to the unpublished model implementation; the author or a later public commit
could remove that blocker. I did not contact the author.

The source checkpoint is listed as roughly 2.35 GB of F32 safetensors on Hugging
Face. That is storage/download size, not GPU working-set size. The lead reports
about **400 MB GPU use** for the browser demo; the author’s post does not state
that figure, so treat 400 MB as an observed GPU allocation reported in this
review request, not an independently documented benchmark. A reproduction
should separately measure transfer/cache bytes, peak GPU allocation, CPU
memory, and startup time.

The release does make an eventual API shape plausible: current ruNNtime docs
provide `initRunntime(...)`, task factories such as `createSpeechToText(...)`,
and a Transformers.js adapter that registers model loaders. They do not show
the D1 factory, its named-question input/output types, or how its loader
configures weights and memory. Once the implementation is published or shared,
the smallest useful integration is likely a worker-owned typed `classify()`
adapter with a worker-owned WebGPU device. Main-thread chart devices cannot be
passed into a worker. Coordinate eligibility and budgets across the owners. Keep
its results to allowlisted
question routing and explicit abstention; preserve the existing deterministic
tools as the source of financial answers.

Direct sources for this follow-up:

- [Author’s ruNNtime D1 announcement/demo](https://www.reddit.com/r/LocalLLaMA/comments/1x03mrh/omnid1_600m_by_liquid_ai_running_in_the_browser/) — port details, 180 ms/four-question report, M4 Pro test disclosure, and “not in npm release” status.
- [Public ruNNtime repository](https://github.com/software-mansion/runntime/tree/main/packages/runntime/src) — current public `core` and `zoo` source; no D1 model directory in the inspected main tree.
- [ruNNtime active branches](https://github.com/software-mansion/runntime/branches) — inspected six listed branches; none is a D1 branch.
- [ruNNtime npm package](https://www.npmjs.com/package/runntime) — currently published zoo entries and install/API examples.
- [ruNNtime Transformers.js migration guide](https://docs.swmansion.com/runntime/zoo/migrating-from-transformers-js/) — supported loaders and extension seam.
- [D1 source checkpoint files](https://huggingface.co/LiquidAI/d1-omni-600M/tree/main) — listed F32 weight file size.

## Finding

The runtime name is **ruNNtime** (Software Mansion), and the exact decision
checkpoint is **LiquidAI/d1-omni-600M**. The initial review missed the
runtime author's newly demonstrated d1 port. The author reports running d1
in the browser using ruNNtime / TypeGPU, directly loading Hugging Face
safetensors, without WASM or a model export step. Their synthetic moderation
example asks four questions in about 180 ms on an M4 Pro. This is an
implementation author's report, not a Yacht Club device measurement. The
same announcement says the d1 port is not in the npm release yet. Browser
feasibility is therefore demonstrated; obtaining the port and measuring our
integration are the next steps, rather than proving the architecture can run
in a browser at all.

The model itself is a strong conceptual fit for *routing*: it accepts text or
audio plus named questions and returns typed choices, yes/no probabilities, or
ratings in one pass. It is explicitly not a chat model and does not produce
answer text. It could classify a question into a small Patch dialog/tool path;
it cannot answer a finance question or establish financial facts. The answer
must still come from the existing authorized deterministic tools and the
reasoning service selected by the product architecture. The model card calls
the checkpoint experimental and reports a 15.95 Decision Index score; it does
not publish model latency; the separate ruNNtime port provides the author-reported
browser timing above. **Correction: the 2.35 GB F32 source checkpoint size is
not a GPU-memory requirement.** Download bytes, resident weight precision,
loaded modality encoders, activation/workspace memory and peak GPU allocations
must be reported separately. The operator reports an approximately 400 MB GPU
footprint; this review has not independently reproduced that figure or located
its exact precision/modality configuration. Do not use the F32 repository file
size to reject that target. The model card identifies a 381M shared trunk/head,
94M vision encoder and 112M audio encoder; the measured workload and loaded
encoders matter. Audio classification is trained on English
speaker-to-assistant requests and clips are limited to 30 seconds.

LiquidAI's **LFM2.5-Audio-1.5B** is the likely “Liquid AI voice model” candidate.
It supports speech/text input and output, including ASR and TTS. **Correction:**
LiquidAI also publishes an [ONNX WebGPU variant](https://huggingface.co/LiquidAI/LFM2.5-Audio-1.5B-ONNX)
and an [official browser demo](https://huggingface.co/spaces/LiquidAI/LFM2.5-Audio-1.5B-transformers-js);
the earlier Python-only assessment was incomplete. Its card recommends Q4 decoder
plus Q4 vocoder, about 1.5 GB of model files. That is file size, not measured GPU
memory. Browser availability does not establish a ruNNtime implementation or
Patch voice fidelity. It is a valid separate speech-stack experiment, but is not
a smaller-weight replacement for Kokoro.

## Existing implementation and constraints

The current local speech implementation already uses Transformers.js / ONNX
Runtime WebGPU in a module worker. It pins Kokoro JS 1.2.1, loads local
same-origin model assets, disables remote model loading, and synthesizes
`am_fenrir` at speed `0.92` in [webgpu-speech.worker.ts](../../../packages/agent/webgpu-speech.worker.ts).
The active FP32 model is 325,532,232 bytes (about 310 MiB). The rejected
FP16 trial used 163,234,740-byte weights. The ONNX Runtime WASM binary is about
21 MB and Fenrir voice data about 512 KB. The worker checks WebGPU and has no
CPU/WASM inference fallback, so unsupported clients fail to local text-only
behavior. The playback bridge handles cancellation and queuing in
[webgpu-speech.ts](../../../packages/agent/webgpu-speech.ts).

This follows the settled voice contract: speech is local, text remains
authoritative, muting cancels current and queued speech, and no system/server
voice substitution is allowed. The accepted direction is calm adult masculine,
warm, restrained whimsy, with clear finance amounts. Neither d1 nor LFM Audio
can be presumed to preserve the preferred B/Fenrir voice or its amount/date
pronunciation. The existing code and design docs call for device profiling;
there is no evidence here yet for iPad/iPhone memory, thermal, latency, or
concurrent chart performance.

## Recommended experiment

Run a short-lived, synthetic-data-only integration spike using the existing
ruNNtime d1 port on a development branch. Keep Kokoro as Patch's speech output.
Locate and pin the demonstrated port before selecting an npm package; the
announcement explicitly says d1 is not yet released there. Expose its
named-question results through a typed worker adapter. Use the existing shared
`householdFactToolCatalog.intents` plus `other`; include abstention and ambiguous
cases. Route only to an allowlisted Patch read flow. Do not let its
classification choose records, invent answers, construct tool arguments, or
write financial data. For finance questions, the current authorization checks,
shared typed tool catalog, deterministic calculations and reasoning endpoint
remain authoritative.

Record exact source/model revisions and license notices. Select the deployed
precision and modality set before estimating download size or GPU memory;
do not estimate runtime footprint from the original F32 checkpoint.
Measure first-load bytes/time, warm and cold latency, peak memory, failure rate,
and interaction impact beside Kokoro and active charts on representative
desktop, iPad Safari and phone browsers. Compare routing quality on a reviewed
synthetic utterance set, especially abstention and distinctions among plan,
budget, debt and investing intents. Stop if the model is too large, unsupported
by the runtime, degrades text-first Patch, or fails to beat a deterministic
dialog router for the bounded intent set.

## License and evidence limits

The d1 card labels weights `lfm1.0`; Liquid AI's license summary says free
commercial use is limited to entities below $10M annual revenue, with a
commercial license required at or above that threshold, and requires retention
of notices. Kokoro is Apache-2.0. LFM2.5-Audio also uses the LFM Open License
and includes separately licensed audio components/weights, so preserve and
review those notices if it is ever evaluated.

Primary sources:

- [ruNNtime author's d1 WebGPU demonstration](https://www.reddit.com/r/LocalLLaMA/comments/1x03mrh/omnid1_600m_by_liquid_ai_running_in_the_browser/) — working port, author's M4 Pro timing, safetensors loading, and unreleased npm status.
- [LiquidAI d1-omni-600M model card](https://huggingface.co/LiquidAI/d1-omni-600M) — task contract, experimental status, architecture, file size, audio limits and license tag.
- [Liquid AI LFM Open License](https://www.liquid.ai/lfm-license) — commercial-use condition and attribution requirements.
- [ruNNtime getting started](https://docs.swmansion.com/runntime/) — WebGPU/browser support, offline behavior, TypeGPU kernels and current zoo catalog.
- [ruNNtime Transformers.js migration guide](https://docs.swmansion.com/runntime/zoo/migrating-from-transformers-js/) — supported-model registry, custom loaders, fallback and device setup.
- [LiquidAI LFM2.5-Audio-1.5B model card](https://huggingface.co/LiquidAI/LFM2.5-Audio-1.5B) — speech/text abilities, package/runtime example, precision, size and licenses.
- [Kokoro model card](https://huggingface.co/hexgrad/Kokoro-82M) — 82M parameter TTS and Apache-2.0 license.
- [Transformers.js WebGPU guide](https://github.com/huggingface/transformers.js/blob/main/packages/transformers/docs/source/guides/webgpu.md) — browser WebGPU path and compatibility limitations.

The app's source contracts are in [DECISIONS.md](../DECISIONS.md),
[PRODUCTION-PLAN.md](../PRODUCTION-PLAN.md), [voice.md](../../design/voice.md),
and [assistant.md](../../design/assistant.md). The unresolved deployment questions
are access to the demonstrated port, its exact precision and modality configuration,
and measured peak memory/latency beside Patch's speech and Yacht Club charts.
The absence of a d1 entry in the released zoo docs does not mean no browser
implementation exists.


## Decision adapter implementation and handoff

[decision-routing.ts](../../../packages/agent/decision-routing.ts) derives options
from the existing shared fact-tool catalog. It validates a JSON-shaped choice and
probability map, rejects malformed output, and returns only a known read intent
or abstention. The 0.75 confidence and 0.15 margin thresholds are provisional
experiment settings, not evidence of calibrated model quality. This contract is
ours; it does not claim to reproduce the native D1 API.

[decision-worker.ts](../../../packages/agent/decision-worker.ts) accepts an injected
`PatchDecisionModel` and worker factory. It loads lazily, permits one inference,
bounds input to 4,000 characters, and terminates the worker on abort, timeout or
failure. It drops stale results and performs no retries or payload logging. The
host waits for active inference before disposing its model and releases late
loads. Tests exercise synthetic adapters, not GPU execution.

No production worker entry, D1 loader, model download or assistant routing change
is enabled. Kokoro/Fenrir remains the voice. The existing private reasoning-server
transport is independent and retains its explicit live-inference hold.

To complete the actual model experiment:

1. Obtain and pin the demonstrated D1 implementation, or implement its text model
   using the public [ruNNtime core](https://github.com/software-mansion/runntime/blob/main/packages/runntime/src/core/index.ts)
   and [LiquidAI reference](https://huggingface.co/LiquidAI/d1-omni-600M/blob/main/modeling_d1.py).
   Core source is public, but the current npm exports omit `./core`. A reproduction
   requires tokenizer/prompt parity, mixed convolution/attention text layers,
   option-marker gathering, the decision head, and exact weight mapping. It is
   larger than a worker adapter. Pin runtime and model revisions plus notices.
2. Implement `PatchDecisionModel.classify(text, question)` inside a real worker.
   Map native choice scores into the adapter result; do not manufacture
   probabilities from a label. Test synthetic outputs against the reference.
3. Wire that worker into `createPatchDecisionClient` and the existing Patch owner.
   Cancel and dispose on owner teardown; coordinate hidden/route eligibility and
   speech/chart budgets. Preserve the current answer path on abstention or failure.
4. Integrate a high-confidence intent with the existing authorized saved-plan read
   endpoint. Keep household scope, facts, calculations and tool execution on the
   existing backend. This model chooses a topic; it never generates financial
   authority or arbitrary tool arguments.
5. Measure accuracy/abstention, first-load bytes, startup, peak GPU/CPU allocation,
   warm latency and chart/voice interference on desktop and iPad before claiming
   the reported ~400 MB footprint or production readiness. Text-only use can omit
   audio/vision encoders; its actual packing still needs verification.

Verification: 19 focused routing/lifecycle tests pass, plus workspace typecheck,
focused lint and formatting. No real D1 inference or physical-device acceptance
is claimed. Reproduce with:

```sh
node --experimental-strip-types --test packages/agent/decision-routing.test.ts packages/agent/decision-worker.test.ts
```


## Smaller speech-output shortlist

The original Patch code explicitly loaded FP32 Kokoro; the browser audition
below briefly changed it to FP16; the October 8 listening rejection restored FP32. The [Kokoro ONNX model card](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX)
lists FP16 at 163 MB and Q8 at 92.4 MB, compared with FP32 at 326 MB. Test these
first with the same Fenrir voice. Smaller files do not establish faster generation,
GPU compatibility or unchanged pronunciation: measure those on our actual worker.

[Supertonic 2](https://github.com/supertone-oss-archive/supertonic/blob/main/README.md)
is a roughly 66M-parameter alternative with a browser WebGPU example. Its source
and weights are archived and no longer maintained; version 3 is roughly 99M.
Audition masculine presets before considering a switch. This is ONNX browser
support, not a verified ruNNtime model implementation.

The currently documented ruNNtime speech models are [Moonshine speech-to-text](https://docs.swmansion.com/runntime/zoo/speech-to-text/).
Tiny has 27M parameters and 54 MB F16 weights. This is useful for voice input,
not Patch speech output. Keep recognition, decision routing and synthesis as
independent candidates. No model was downloaded or activated for this shortlist.


## Smaller voice browser audition — October 7, 2026

The user prefers smaller footprint and faster speech over exact voice fidelity.
Warm adult masculine intent and clear amounts remain desirable, while the model
and exact timbre may change. This supersedes the old prohibition on evaluating
alternatives.

Using an isolated Portless Vite page in the existing Codex browser, with the exact
installed Kokoro/Transformers/ORT worker stack and fictional text:

| Candidate | Weights | Load | Synthesis | Audio | Peak sample | Result |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Q8 | 92,361,116 bytes | 2.02 s | 22.14 s | 10.75 s | 187.61 | Rejected: extreme out-of-range amplitudes |
| FP16, first trial | 163,234,740 bytes | 1.75 s | 3.29 s | 9.275 s | 0.6362 | Finite, unclipped output |
| FP16, actual production source worker | same | 1.50 s | 1.69 s | 9.275 s | 0.6362 | Rejected: user heard static |

These are individual desktop browser observations, not controlled cross-device
benchmarks. Load includes caching effects; GPU allocation and full operator partitioning
were not measured. ORT reported some nodes assigned outside its preferred WebGPU
provider (its warning includes shape operations normally assigned to CPU); this
is not evidence of an entirely GPU-only graph. No FP32 timing baseline or iPad acceptance is claimed. The
[synthetic audition](../../../assets/patch/voice/browser-fp16-synthetic.wav)
is preserved for listening; numeric PCM checks alone do not establish pronunciation.
Text: “You have one hundred dollars available. The payment is forty dollars, not
four hundred dollars. Your next payday is October fifteenth.”

## Listening correction — October 8, 2026

The user listened to the synthetic audition and reported static. FP16 is rejected.
Numeric PCM checks and synthesis timing were insufficient to select it. The exact
cause (precision, graph/runtime compatibility, or audio handling) is unverified.
No fine-tuning requirement has been established.

Source now requests `dtype: "fp32"`. The fetch script and manifest restore
`onnx/model.onnx` at revision `1939ad2a8e416c0acfeecc08a694d14ef25f2231`,
SHA-256 `8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb`.
Active model/runtime/voice assets total 347,709,986 bytes. Failed FP16 weights are
removed locally; the worker retires only that failed model's cache key on load.
The rejected audition remains as evidence. Smaller models remain eligible, with
listening acceptance required before selection.

Nine playback/chunking tests validate lifecycle and parsing, not speech quality.
Restoring source and assets does not deploy the household installation. It still
requires its normal rebuilt release; fresh browser listening and iPad acceptance
are not claimed.
