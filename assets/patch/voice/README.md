# Patch voice auditions

These are locally synthesized, fictional examples, not readings of financial
records. No paid synthesis service is used. B is the preferred base; no final rendition is selected yet.

- A / `steady.wav`: Kokoro am_michael at 0.94 speed.
- B / `warm.wav`: Kokoro am_fenrir at 0.94 speed.
- C / `whimsy.wav`: 80% am_michael + 20% am_puck at 0.96 speed.

Names describe intended audition directions, not a claim of listening quality.
Listen in the Patch preview's voice section. The transcript is `audition.txt`.
The exact model revision, durations, and local generation times are in
`manifest.json`; generation timing excludes model download and initialization.

Use a Python 3.12 virtual environment with
`scripts/patch/voice-requirements.lock.txt`, then run
`scripts/patch/audition_voice.py` from the repository root. The script downloads
pinned official weights and synthesizes on CPU. Weights stay in the local model
cache; they are not bundled in the repository or shipped to browsers.

Model: [hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M),
Apache-2.0 as declared by its publisher. See its model card and license before
redistributing model weights. Retain model attribution and this generation
provenance. [Voice guidance](../../../docs/design/voice.md) is the product contract.

B2 (`warm_calm.wav`) keeps Fenrir at 0.92 speed. B3 (`warm_even.wav`) blends
85% Fenrir / 15% Michael at 0.94. Both use `audition-calm.txt`, with direct
factual language in place of the original coaching phrasing. Reproduce using
`scripts/patch/refine_voice.py`; cached weights only, no hosted synthesis.


## Browser precision trial — October 7–8, 2026

`browser-fp16-synthetic.wav` is a rejected browser-worker audition using fictional
amounts and dates. The user heard static. Finite, unclipped samples did not prove
intelligible speech; the earlier selection was premature.

The worker and pinned assets return to original FP32 Kokoro (326 MB), with Fenrir
at 0.92 speed. No fine-tuning is required to use the original weights. The FP16
failure's cause remains unverified. Smaller models remain eligible after actual
listening acceptance. Earlier CPU auditions remain historical references.
