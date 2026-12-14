#!/usr/bin/env bash
set -euo pipefail

unset YACHT_TEST_MODEL_BASE_URL YACHT_TEST_MODEL_ID YACHT_TEST_MODEL_API_KEY_FILE
unset YACHT_MODEL_BASE_URL YACHT_MODEL_ID YACHT_MODEL_API_KEY_FILE
export YACHT_TEST_APP_NAME="${YACHT_TEST_APP_NAME:-yacht-patch-local-fallback}"
export YACHT_TEST_ACCESS_NAME="${YACHT_TEST_ACCESS_NAME:-yacht-patch-fallback-access}"
repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repository_root"
temporary_source="$(mktemp -d "${TMPDIR:-/tmp}/yacht-patch-fallback-source.XXXXXX")"
cleanup_source() { rm -rf "$temporary_source"; }
trap cleanup_source EXIT INT TERM
rsync -a --delete \
  --exclude='.git/' --exclude='node_modules/' --exclude='.pnpm-store/' \
  --exclude='.vinext/' --exclude='.next/' --exclude='.cache/' \
  --exclude='.env*' --exclude='*.sqlite*' --exclude='*.log' \
  --exclude='.codex/' --exclude='.agents/' --exclude='.aws/' \
  "$repository_root/" "$temporary_source/"
ln -s "$repository_root/node_modules" "$temporary_source/node_modules"
export YACHT_TEST_SOURCE_ROOT="$temporary_source"
bash scripts/testing/run-authenticated-app.sh
