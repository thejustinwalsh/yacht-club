#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
temporary_directory="$(mktemp -d "${TMPDIR:-/tmp}/yacht-patch-durable-test.XXXXXX")"
stub_name="${YACHT_TEST_MODEL_APP_NAME:-yacht-patch-synthetic-model}"
stub_url=""
stub_pid=""

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  [[ -n "$stub_pid" ]] && kill "$stub_pid" 2>/dev/null || true
  [[ -n "$stub_pid" ]] && wait "$stub_pid" 2>/dev/null || true
  rm -rf "$temporary_directory"
  exit "$status"
}
trap cleanup EXIT INT TERM

cd "$repository_root"
isolated_source="$temporary_directory/source"
mkdir -p "$isolated_source"
rsync -a --delete \
  --exclude='.git/' --exclude='node_modules/' --exclude='.pnpm-store/' \
  --exclude='.vinext/' --exclude='.next/' --exclude='.cache/' \
  --exclude='.env*' --exclude='*.sqlite*' --exclude='*.log' \
  --exclude='.codex/' --exclude='.agents/' --exclude='.aws/' \
  "$repository_root/" "$isolated_source/"
ln -s "$repository_root/node_modules" "$isolated_source/node_modules"
export YACHT_TEST_SOURCE_ROOT="$isolated_source"
stub_url="$(./node_modules/.bin/portless get "$stub_name")"
synthetic_key="synthetic-patch-$(node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))')"
umask 077
printf '%s' "$synthetic_key" > "$temporary_directory/model-api-key"
export YACHT_STUB_API_KEY="$synthetic_key"
export YACHT_TEST_MODEL_BASE_URL="$stub_url/v1"
export YACHT_TEST_MODEL_ID="yacht-patch-synthetic"
export YACHT_TEST_MODEL_API_KEY_FILE="$temporary_directory/model-api-key"
unset synthetic_key

./node_modules/.bin/portless --name "$stub_name" node scripts/testing/openai-compatible-stub.mjs \
  >"$temporary_directory/model-stub.log" 2>&1 &
stub_pid=$!
for attempt in {1..60}; do
  if curl --silent --connect-timeout 3 --max-time 5 --fail "$stub_url/health" >/dev/null; then break; fi
  if ! kill -0 "$stub_pid" 2>/dev/null; then cat "$temporary_directory/model-stub.log" >&2; exit 1; fi
  sleep 0.25
  if [[ "$attempt" == 60 ]]; then
    cat "$temporary_directory/model-stub.log" >&2
    exit 1
  fi
done

export YACHT_TEST_APP_NAME="${YACHT_TEST_APP_NAME:-yacht-patch-durable-test}"
export YACHT_TEST_ACCESS_NAME="${YACHT_TEST_ACCESS_NAME:-yacht-patch-durable-access}"
printf 'Synthetic Patch model fixture: %s (local only)\n' "$stub_url"
printf 'Synthetic model state endpoint: %s/test-state\n' "$stub_url"
printf 'The app receives a mode-600 temporary key file; no key is printed or sent to the browser.\n'
bash scripts/testing/run-authenticated-app.sh
