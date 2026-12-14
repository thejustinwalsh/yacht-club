# Patch speech assets

Downloaded model weights, voice embeddings, tokenizer/config files and copied ONNX
runtime bundles are excluded from Git. Fetch the pinned public artifacts after
installing workspace dependencies:

```sh
python3 scripts/patch/fetch_browser_voice.py
```

Run this command from the repository root. The script verifies the upstream model
revision and SHA-256 values and copies the runtime from installed dependencies.
`manifest.json` records the pinned provenance; `LICENSE` retains the upstream
Apache-2.0 license. The app's non-speech features do not require these downloads.

Keep operator settings, credentials and household data outside this directory.
