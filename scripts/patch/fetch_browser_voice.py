#!/usr/bin/env python3
"""Fetch the pinned, self-hosted Kokoro WebGPU assets for Patch.

The model source is public and Apache-2.0 licensed. This script deliberately
contains no application, account, or financial data. It verifies the Hugging
Face repository head before downloading and writes a content-hash manifest for
the exact browser assets used by the local runtime.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import tempfile
from pathlib import Path
from urllib.request import Request, urlopen


MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX"
REVISION = "1939ad2a8e416c0acfeecc08a694d14ef25f2231"
HF_API = f"https://huggingface.co/api/models/{MODEL_ID}"
HF_TREE = f"{HF_API}/tree/{REVISION}?recursive=true&expand=true"
HF_RESOLVE = f"https://huggingface.co/{MODEL_ID}/resolve/{REVISION}"
MODEL_SHA256 = "8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb"

REMOTE_FILES = (
    "config.json",
    "tokenizer.json",
    "tokenizer_config.json",
    "onnx/model.onnx",
)
ORT_FILES = (
    "ort-wasm-simd-threaded.jsep.mjs",
    "ort-wasm-simd-threaded.jsep.wasm",
)


def repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def request_bytes(url: str) -> bytes:
    request = Request(url, headers={"User-Agent": "yacht-club-model-fetch/1"})
    with urlopen(request) as response:
        return response.read()


def request_json(url: str) -> object:
    return json.loads(request_bytes(url))


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(url: str, destination: Path, expected_sha256: str | None = None) -> None:
    if expected_sha256 is not None and destination.is_file() and sha256(destination) == expected_sha256:
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as temporary:
            temporary_path = Path(temporary.name)
            request = Request(url, headers={"User-Agent": "yacht-club-model-fetch/1"})
            with urlopen(request) as response:
                shutil.copyfileobj(response, temporary)
        actual_sha256 = sha256(temporary_path)
        if expected_sha256 is not None and actual_sha256 != expected_sha256:
            raise RuntimeError(
                f"Checksum mismatch for {destination.name}: expected {expected_sha256}, got {actual_sha256}"
            )
        temporary_path.replace(destination)
    finally:
        if temporary_path is not None:
            temporary_path.unlink(missing_ok=True)


def copy_checked(source: Path, destination: Path) -> None:
    if not source.is_file():
        raise FileNotFoundError(f"Required installed asset is missing: {source}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, destination)
    if sha256(source) != sha256(destination):
        raise RuntimeError(f"Copy checksum mismatch for {destination}")


def tree_metadata() -> dict[str, dict[str, object]]:
    tree = request_json(HF_TREE)
    if not isinstance(tree, list):
        raise RuntimeError("Unexpected Hugging Face file tree response")
    return {
        entry["path"]: entry
        for entry in tree
        if isinstance(entry, dict) and isinstance(entry.get("path"), str)
    }


def asset_entry(
    path: Path, destination: Path, source: str, upstream: dict[str, object] | None = None
) -> dict[str, object]:
    entry: dict[str, object] = {
        "path": path.relative_to(destination).as_posix(),
        "sha256": sha256(path),
        "sizeBytes": path.stat().st_size,
        "source": source,
    }
    if upstream is not None:
        entry["upstreamObjectId"] = upstream.get("lfs", {}).get("oid", upstream.get("oid"))
    return entry


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--include-ort",
        action="store_true",
        help="Copy the matching onnxruntime-web WebGPU loader and JSEP WASM runtime.",
    )
    parser.add_argument("--destination", type=Path, default=repo_root() / "public/models/patch")
    args = parser.parse_args()

    metadata = request_json(HF_API)
    if not isinstance(metadata, dict) or metadata.get("sha") != REVISION:
        actual = metadata.get("sha") if isinstance(metadata, dict) else None
        raise RuntimeError(f"Pinned model revision changed: expected {REVISION}, got {actual}")
    upstream = tree_metadata()

    destination = args.destination.resolve()
    for remote_file in REMOTE_FILES:
        target = destination / remote_file
        expected = MODEL_SHA256 if remote_file == "onnx/model.onnx" else None
        print(f"Downloading {remote_file}...", flush=True)
        download(f"{HF_RESOLVE}/{remote_file}", target, expected)

    root = repo_root()
    voice_source = root / "node_modules/kokoro-js/voices/am_fenrir.bin"
    license_source = root / "node_modules/kokoro-js/LICENSE"
    copy_checked(voice_source, destination / "voices/am_fenrir.bin")
    copy_checked(license_source, destination / "LICENSE")

    local_assets: list[tuple[Path, str, dict[str, object] | None]] = [
        (destination / remote_file, f"{HF_RESOLVE}/{remote_file}", upstream.get(remote_file))
        for remote_file in REMOTE_FILES
    ]
    local_assets.extend(
        [
            (
                destination / "voices/am_fenrir.bin",
                "npm:kokoro-js@1.2.1/voices/am_fenrir.bin",
                upstream.get("voices/am_fenrir.bin"),
            ),
            (
                destination / "LICENSE",
                "npm:kokoro-js@1.2.1/LICENSE (Apache-2.0 text)",
                None,
            ),
        ]
    )

    if args.include_ort:
        ort_source = root / "node_modules/onnxruntime-web/dist"
        for filename in ORT_FILES:
            copy_checked(ort_source / filename, destination / "ort" / filename)
            local_assets.append(
                (
                    destination / "ort" / filename,
                    f"npm:onnxruntime-web@1.22.0-dev.20250409-89f8206ba4/dist/{filename}",
                    None,
                )
            )

    manifest = {
        "formatVersion": 1,
        "model": {
            "id": MODEL_ID,
            "revision": REVISION,
            "variant": "fp32",
            "recommendedDevice": "webgpu",
            "modelPath": "onnx/model.onnx",
            "voicePath": "voices/am_fenrir.bin",
        },
        "license": {
            "spdx": "Apache-2.0",
            "modelCard": f"https://huggingface.co/{MODEL_ID}/tree/{REVISION}",
            "localText": "LICENSE",
        },
        "assets": [
            asset_entry(path, destination, source, upstream_metadata)
            for path, source, upstream_metadata in local_assets
        ],
    }
    manifest_path = destination / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    # Keep only the active verified weights, not the rejected FP16 variant.
    (destination / "onnx/model_fp16.onnx").unlink(missing_ok=True)
    print(f"Wrote {manifest_path} ({sum(path.stat().st_size for path, _, _ in local_assets)} bytes of assets).")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"fetch_browser_voice: {error}", file=sys.stderr)
        raise SystemExit(1)
