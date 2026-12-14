# Patch speech input and output plan

Status: implementation plan. October 8 decision: local speech-to-text and
text-to-speech are sufficient for the default experience. The existing remote
Patch agent interprets the request. D1 classification is a later optional
experiment, not a dependency or default download. No microphone, model,
dependency, or live inference changes are enabled by this document.

## Default path

```text
Microphone → local STT → editable transcript
           → authenticated Patch / Pi Durable → authorized tools
           → streamed DOM answer → normalized local TTS
```

The server agent handles interpretation, reasoning, and tool selection. The
browser handles capture, transcription, visible text, and speech playback.
Use the existing configured remote agent; do not introduce another model
endpoint, financial operation catalog, or conversation backend.

## Interaction contract

- Talk starts only after an explicit gesture. Press to speak; release ends and
  submits the transcribed turn. No second Send gate for an ordinary question.
- Stream a visible transcript while capturing where supported. Dictate can use
  the same STT pipeline with an explicit stop control for longer input; it does
  not need a second model or classifier-first path.
- Keep the submitted transcript visible and easy to correct. A correction cancels
  the stale turn and resubmits with a new request ID. Amounts, dates, and negation
  must survive transcription and existing typed tool validation.
- Starting a new voice turn interrupts TTS. Stop/cancel propagates to capture,
  workers, the pending agent turn, and playback. Cancel prevents late results from
  changing the UI; it cannot retract a transcript already submitted to the server.
- Keep text input available. Permission denial, missing WebGPU, model failure, or
  loss of connectivity must leave a usable text conversation. No silent hosted
  speech or system-voice fallback.
- Keep Patch's controls and conversation floating individually. Show microphone,
  processing, and playback states concisely; preserve keyboard/touch access,
  screen-reader labels, device mute, and default speech after interaction.

## Data and authority

Raw audio and interim drafts stay in browser memory. Do not send audio to the
remote agent, persist recordings, or log audio/transcript/financial payloads.
Final user-submitted transcripts follow the existing authenticated durable
conversation policy. They are genuine text turns, so no new voice-intent history
schema is needed for the default path.

Submit text through the existing browser HTTP/Pi Durable boundary. The agent
uses the same bounded operation services exposed to external MCP clients. The
server enforces household ownership, roles, grants, provenance, and deterministic
calculations. Voice creates no new financial permissions or approval mechanism.
Existing authorized operations keep their current validation and confirmation
requirements; no trading or money movement is added.

The private inference endpoint hold remains active. This product direction does
not authorize probes, test calls, or private-record transmission during
implementation. Use synthetic adapters until the hold is explicitly lifted.

## Existing pieces and missing work

- Capture and STT are missing. Integrate one voice-turn owner in
  [`assistant-panel.tsx`](../../app/components/assistant-panel.tsx), using the
  existing floating UI rather than a separate conversation surface.
- Pi Durable already owns authenticated conversations, durable history, and
  request receipts in
  [`pi-durable-runtime.ts`](../../packages/agent/pi-durable-runtime.ts). Reuse it.
- Local output, sentence queue, normalization, mute, and cancellation already exist
  in [`use-patch-speech.ts`](../../app/components/use-patch-speech.ts),
  [`webgpu-speech.ts`](../../packages/agent/webgpu-speech.ts),
  [`sentence-speech.ts`](../../packages/agent/sentence-speech.ts), and
  [`semantic-tokens.ts`](../../packages/agent/semantic-tokens.ts). DOM text remains
  authoritative; speech is a projection of the same answer.
- The shared fact catalog and bounded presentation controller remain in
  [`household-facts.ts`](../../packages/agent/household-facts.ts) and
  [`display-controller.ts`](../../packages/agent/display-controller.ts).
  Do not generate arbitrary selectors, routes, or executable display commands.
- Existing decision-routing and worker adapters are optional experiment seams;
  they are not part of the first speech feature.

## Model and memory budget

Evaluate ruNNtime Moonshine streaming Tiny first: its published F16 weights are
88 MB. Classic Tiny is 54 MB if the streaming candidate fails device or accuracy
acceptance. Pin runtime, model revision, precision, tokenizer, licenses, and
attribution before fetching weights. Published file sizes do not establish
browser compatibility, transcription accuracy, latency, or resident memory.

Current Kokoro FP32 weights are about 326 MB. Together with streaming Tiny,
model files total about 414 MB before tokenizer/runtime assets. That is a
transfer/cache figure, not a RAM or GPU guarantee. The rejected FP16 audition
produced static; the original FP32 voice is restored. The user prefers smaller,
faster output when intelligible: compare new candidates in actual auditions,
with amounts and negation as release gates.

Keep capture/transcription and synthesis mutually exclusive initially. Stop
playback and dispose its model session before acquiring STT; after the final
transcript, release STT resources before synthesis. Serialized computation alone
does not release resident weights. Cache pinned files on disk so unloading need
not cause another network download. Verify runtime session disposal and actual
memory reclamation; rebuild worker lifetime if necessary. Remove obsolete cached
model versions. Do not load D1 or its modality encoders in this default path.

Measure whole-page steady and peak memory, including Patch animation, charts,
model loading, CPU copies, GPU allocations, and inference scratch buffers. There
is no guaranteed universal Safari tab allowance; do not derive a safe budget
from phone RAM or a single GPU buffer limit. Physical iPhone/iPad measurements
remain a release gate; simulators can verify flows, not physical memory budgets.

## Implementation waves

Deliver in W5/W6, with a working end-to-end slice and polish in each wave.

| Wave | Work | Acceptance |
| --- | --- | --- |
| **1. Capture and turn lifecycle** | Typed idle/permission/listening/transcribing/submitting/playback/error/cancel states. Request `getUserMedia` only on interaction. Capture mono PCM at the STT format; resample browser audio when needed. Use a 30-second initial capture bound as our resource policy, with explicit stop/cancel and optional local silence detection. | Synthetic PCM covers silence, resampling, clipping, bounds, interruptions, and stale results. Permission-denied/no-device paths work. Tracks, worklet, audio context, and buffers release on cancel/close/hide/teardown. No server receives audio. |
| **2. Local streaming STT** | Worker-owned Moonshine, lazy model loading, partial and committed transcript, finalization on release/stop, visible correction. Use one transcript reducer for Talk and Dictate. | Synthetic utterances cover amounts, decimal currency, dates, negation, noise, and revisions. Test exact slot errors, cancellation, timeout, late load, and worker disposal. Text input remains available. |
| **3. Existing remote Patch integration** | Submit finalized text to the current authenticated durable conversation with a request ID. Reuse existing tool and streaming contracts. Correction replaces stale UI work and creates a fresh turn. | Synthetic agent/backend tests cover household scope, denied access, retries/receipts, persistence, transcript correction, disconnect, and interrupted answers. A custom mortgage question retains its recognized amount. No live inference endpoint call during the hold. |
| **4. Local response speech** | Feed streamed answer text through existing semantic normalization and sentence queue to TTS. Start only after STT releases its model resources. Keep DOM text, interruption, stop, and persistent mute. | Listen to generated speech for currency, dates, negation, and intelligibility. Test stale turn suppression, split tokens, queue bounds, mute/unmute, new capture interruption, and speech-disabled operation. |
| **5. Memory and model cache** | Single resource owner for STT/TTS eligibility, real session disposal, versioned file cache, retired-version cleanup. Profile loading peaks and chart contention. Smaller TTS trials remain separate auditions. | Measure download/cache size, cold/warm timing, resident/peak memory where observable, and released resources. No inference while hidden. Repeated turns do not accumulate models, buffers, or workers. |
| **6. Device and accessibility** | Desktop Chromium plus iPad/phone Safari/PWA, portrait/landscape/Split View, keyboard, touch, safe areas, and reduced motion. Keep controls clear of charts and primary actions. | Shared browser harness uses synthetic state. Inspect real permission/control flows and microphone indicators. Record physical-device memory, latency, sustained interaction, and speech quality separately from simulator evidence. |

## Optional later experiment

D1 can be reconsidered for a measured local shortcut to a bounded saved-fact read
or typed presentation action. It must demonstrate a worthwhile latency/offline
benefit over STT plus the existing agent, within device budgets. It must not add
another financial authority, lose spoken amounts, fabricate a transcript, or
become a prerequisite for voice input.

The public
[ONNX Community D1 export](https://huggingface.co/onnx-community/d1-omni-600M-ONNX)
provides a browser path independent of the unpublished ruNNtime implementation.
Its proposed Q8 audio stack is about 0.67 GB of files; its browser timings and
parity are publisher results, not Yacht Club measurements. Do not download or
keep it resident as part of the first speech feature. Preserve earlier research
in [the model review](reports/PATCH-BROWSER-VOICE-MODEL-REVIEW.md).

## References

- [ruNNtime speech-to-text](https://docs.swmansion.com/runntime/zoo/speech-to-text/) — Moonshine formats, batch/streaming lifecycle, and model sizes.
- [Apple memory-pressure guidance](https://developer.apple.com/documentation/xcode/identifying-high-memory-use-with-jetsam-event-reports) — process termination under memory pressure.
- [WebKit memory-limit discussion](https://bugs.webkit.org/show_bug.cgi?id=268816#c10) — distinct process/allocation limits; the 2024 iPhone figure is not a current device guarantee.
- [`DECISIONS.md`](DECISIONS.md), [`PRODUCTION-PLAN.md`](PRODUCTION-PLAN.md), [`BUILD-WAVES.md`](BUILD-WAVES.md), [`TESTING.md`](TESTING.md), and [`voice.md`](../design/voice.md) — settled product and release constraints.
