#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
temporary_directory="$(mktemp -d "${TMPDIR:-/tmp}/yacht-patch-planning-app.XXXXXX")"
stub_name="${YACHT_TEST_MODEL_APP_NAME:-yacht-patch-planning-model}"
app_name="${YACHT_TEST_APP_NAME:-yacht-patch-planning-test}"
access_name="${YACHT_TEST_ACCESS_NAME:-yacht-patch-planning-access}"
stub_url=""
app_url=""
stub_pid=""
app_pid=""
browser_env_file=""

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  [[ -n "$app_pid" ]] && kill "$app_pid" 2>/dev/null || true
  [[ -n "$stub_pid" ]] && kill "$stub_pid" 2>/dev/null || true
  [[ -n "$app_pid" ]] && wait "$app_pid" 2>/dev/null || true
  [[ -n "$stub_pid" ]] && wait "$stub_pid" 2>/dev/null || true
  rm -rf "$temporary_directory"
  exit "$status"
}
trap cleanup EXIT INT TERM

cd "$repository_root"
stub_url="$(./node_modules/.bin/portless get "$stub_name")"
app_url="$(./node_modules/.bin/portless get "$app_name")"
synthetic_key="synthetic-planning-$(node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))')"
umask 077
printf '%s' "$synthetic_key" > "$temporary_directory/model-api-key"
export YACHT_STUB_API_KEY="$synthetic_key"
export YACHT_TEST_MODEL_BASE_URL="$stub_url/v1"
export YACHT_TEST_MODEL_ID="yacht-patch-synthetic"
export YACHT_TEST_MODEL_API_KEY_FILE="$temporary_directory/model-api-key"
unset synthetic_key

"$repository_root/node_modules/.bin/portless" --name "$stub_name" node scripts/testing/openai-planning-stub.mjs \
  >"$temporary_directory/model-stub.log" 2>&1 &
stub_pid=$!
for attempt in {1..60}; do
  if curl --silent --connect-timeout 3 --max-time 5 --fail "$stub_url/health" >/dev/null; then break; fi
  if ! kill -0 "$stub_pid" 2>/dev/null; then cat "$temporary_directory/model-stub.log" >&2; exit 1; fi
  sleep 0.25
  if [[ "$attempt" == 60 ]]; then cat "$temporary_directory/model-stub.log" >&2; exit 1; fi
done

export YACHT_TEST_APP_NAME="$app_name"
export YACHT_TEST_ACCESS_NAME="$access_name"
bash scripts/testing/run-authenticated-app.sh >"$temporary_directory/app.log" 2>&1 &
app_pid=$!
for attempt in {1..120}; do
  if curl --silent --connect-timeout 3 --max-time 5 --fail "$app_url/api/environment" >/dev/null; then break; fi
  if ! kill -0 "$app_pid" 2>/dev/null; then cat "$temporary_directory/app.log" >&2; exit 1; fi
  sleep 0.25
  if [[ "$attempt" == 120 ]]; then cat "$temporary_directory/app.log" >&2; exit 1; fi
done

for attempt in {1..60}; do
  browser_env_file="$(sed -n 's/^Synthetic browser cookies are in \(.*\)\/browser.env .*$/\1\/browser.env/p' "$temporary_directory/app.log" | head -1)"
  if [[ -n "$browser_env_file" && -f "$browser_env_file" ]]; then break; fi
  if ! kill -0 "$app_pid" 2>/dev/null; then cat "$temporary_directory/app.log" >&2; exit 1; fi
  sleep 0.25
  if [[ "$attempt" == 60 ]]; then cat "$temporary_directory/app.log" >&2; exit 1; fi
done

printf 'Synthetic Patch planning app: %s\n' "$app_url"
printf 'Synthetic model state: %s/test-state\n' "$stub_url"
printf 'Private browser cookie fixture: %s\n' "$browser_env_file"
source "$browser_env_file"
fixture_directory="$(dirname "$browser_env_file")"
node scripts/testing/seed-patch-planning-browser.mjs \
  "$fixture_directory/household.sqlite" "synthetic-household" "$YACHT_TEST_ACCESS_ISSUER" "$YACHT_TEST_OWNER_SUBJECT"
printf 'Source checkout is used directly; app and model fixture are routed through Portless. Ctrl-C stops both and removes temporary state.\n'
tail -f /dev/null &
wait "$!"
