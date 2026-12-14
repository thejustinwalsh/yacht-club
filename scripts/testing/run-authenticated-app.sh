#!/usr/bin/env bash
set -euo pipefail
# Test startup must not automatically install/reify dependencies under live apps.
export pnpm_config_verify_deps_before_run=''

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
access_name="${YACHT_TEST_ACCESS_NAME:-yacht-club-test-access}"
app_name="${YACHT_TEST_APP_NAME:-yacht-club-test}"
if [[ "$app_name" == "$access_name" ]]; then
  printf 'The synthetic app and Access fixture require distinct Portless names.\n' >&2
  exit 1
fi
for portless_name in "$app_name" "$access_name"; do
  case "$portless_name" in
    yacht-club|yacht-club-live|yacht-club-production)
      printf 'Refusing a reserved private/live Portless name for the synthetic test launcher.\n' >&2
      exit 1
      ;;
  esac
done
app_mode="${YACHT_TEST_APP_MODE:-dev}"
test_source_root="${YACHT_TEST_SOURCE_ROOT:-$repository_root}"
test_vite_cache_dir="${YACHT_VITE_CACHE_DIR:-}"
if [[ ! -d "$test_source_root" || ! -f "$test_source_root/package.json" ]]; then
  printf 'YACHT_TEST_SOURCE_ROOT must name an existing Yacht Club source checkout.\n' >&2
  exit 1
fi
case "$app_mode" in
  dev) app_script="dev" ;;
  production) app_script="start" ;;
  *) printf 'YACHT_TEST_APP_MODE must be dev or production.\n' >&2; exit 1 ;;
esac
temporary_directory="$(mktemp -d "${TMPDIR:-/tmp}/yacht-club-auth-test.XXXXXX")"
access_url=""
app_url=""
audience="yacht-club-local-browser-test"
access_pid=""
app_pid=""

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  [[ -n "$app_pid" ]] && kill "$app_pid" 2>/dev/null || true
  [[ -n "$access_pid" ]] && kill "$access_pid" 2>/dev/null || true
  [[ -n "$app_pid" ]] && wait "$app_pid" 2>/dev/null || true
  [[ -n "$access_pid" ]] && wait "$access_pid" 2>/dev/null || true
  rm -rf "$temporary_directory"
  exit "$status"
}
trap cleanup EXIT INT TERM

cd "$repository_root"
access_url="$(./node_modules/.bin/portless get "$access_name")"
app_url="$(./node_modules/.bin/portless get "$app_name")"
identity_issuer="$access_url"
if [[ "$app_mode" == production ]]; then identity_issuer="$app_url"; fi
node scripts/testing/prepare-access-fixtures.mjs "$temporary_directory" "$identity_issuer" "$audience"
portless_ca="${PORTLESS_STATE_DIR:-${HOME:-}/.portless}/ca.pem"
if [[ -f "$portless_ca" ]]; then
  test_node_extra_ca_certs="$portless_ca"
  if [[ -n "${NODE_EXTRA_CA_CERTS:-}" && "$NODE_EXTRA_CA_CERTS" != "$portless_ca" ]]; then
    test_node_extra_ca_certs="$temporary_directory/node-extra-ca.pem"
    cat "$NODE_EXTRA_CA_CERTS" "$portless_ca" > "$test_node_extra_ca_certs"
    chmod 600 "$test_node_extra_ca_certs"
  fi
  export NODE_EXTRA_CA_CERTS="$test_node_extra_ca_certs"
  printf 'export NODE_EXTRA_CA_CERTS=%q\n' "$NODE_EXTRA_CA_CERTS" >> "$temporary_directory/browser.env"
fi
# This file is mode 0600 and removed on exit. It contains synthetic assertions and local TLS config.
source "$temporary_directory/browser.env"

if [[ "$app_mode" == dev ]]; then
  export YACHT_TEST_JWKS_PATH="$temporary_directory/jwks.json"
  ./node_modules/.bin/portless --name "$access_name" node scripts/testing/identity-server.mjs >"$temporary_directory/access.log" 2>&1 &
  access_pid=$!

  for attempt in {1..60}; do
    if curl --silent --connect-timeout 3 --max-time 5 --fail "$access_url/cdn-cgi/access/certs" >/dev/null; then break; fi
    if ! kill -0 "$access_pid" 2>/dev/null; then cat "$temporary_directory/access.log" >&2; exit 1; fi
    sleep 0.25
    if [[ "$attempt" == 60 ]]; then
      cat "$temporary_directory/access.log" >&2
      exit 1
    fi
  done
fi

export YACHT_DATABASE_PATH="$temporary_directory/household.sqlite"
export YACHT_ENVIRONMENT=synthetic
export YACHT_LOCAL_FIXTURE_KEY="$temporary_directory/private.jwk.json"
export YACHT_DISABLE_PROVIDER_CLAIMS=1
node scripts/operations/create-offline-key.mjs "$temporary_directory/offline-signing.json" >/dev/null
export YACHT_OFFLINE_KEY_FILE="$temporary_directory/offline-signing.json"
export YACHT_DEV_PASSKEY_DATABASE="$temporary_directory/dev-passkeys.sqlite"
export YACHT_APPLICATION_ORIGIN="$app_url"
export YACHT_ACCESS_ISSUER="$identity_issuer"
export YACHT_ACCESS_AUDIENCE="$audience"
export YACHT_HOUSEHOLD_ID="synthetic-household"
export YACHT_BOOTSTRAP_OWNER_SUBJECT="$YACHT_TEST_OWNER_SUBJECT"
# Never inherit an operator's private inference configuration into a test app.
unset YACHT_MODEL_BASE_URL YACHT_MODEL_ID YACHT_MODEL_REASONING_EFFORT YACHT_MODEL_API_KEY_FILE YACHT_MODEL_ALLOW_PRIVATE_HTTP YACHT_MODEL_CONFIG_FILE
unset YACHT_PROVIDER_KEY_FILE YACHT_ALPACA_KEY_FILE
unset YACHT_LOCAL_AUTH_KEY_FILE YACHT_LOCAL_AUTH_DATABASE YACHT_LOCAL_AUTH_BOOTSTRAP_FILE
if [[ "$app_mode" == production ]]; then
  export YACHT_LOCAL_AUTH_KEY_FILE="$temporary_directory/private.jwk.json"
  export YACHT_LOCAL_AUTH_DATABASE="$temporary_directory/local-auth.sqlite"
  export YACHT_LOCAL_AUTH_BOOTSTRAP_FILE="$temporary_directory/enrollment.code"
  node --input-type=module -e 'import { open } from "node:fs/promises"; import { randomBytes } from "node:crypto"; const file = await open(process.argv[1], "wx", 0o600); try { await file.writeFile(`${randomBytes(32).toString("base64url")}\n`); await file.chmod(0o600); } finally { await file.close(); }' "$YACHT_LOCAL_AUTH_BOOTSTRAP_FILE"
  export YACHT_TEST_ENROLLMENT_CODE_FILE="$YACHT_LOCAL_AUTH_BOOTSTRAP_FILE"
  printf 'export YACHT_TEST_ENROLLMENT_CODE_FILE=%q\n' "$YACHT_TEST_ENROLLMENT_CODE_FILE" >> "$temporary_directory/browser.env"
fi
if [[ -n "${YACHT_TEST_MODEL_BASE_URL:-}" ]]; then
  : "${YACHT_TEST_MODEL_ID:?Set the synthetic model ID with a model base URL.}"
  : "${YACHT_TEST_MODEL_API_KEY_FILE:?Set the private synthetic API key file with a model base URL.}"
  if [[ "$YACHT_TEST_MODEL_ID" != "yacht-patch-synthetic" || ! "$YACHT_TEST_MODEL_BASE_URL" =~ ^https://[a-z0-9-]+\.localhost(:[0-9]+)?/v1$ ]]; then
    printf 'Authenticated app tests only accept the local Portless synthetic model fixture.\n' >&2
    exit 1
  fi
  [[ -f "$YACHT_TEST_MODEL_API_KEY_FILE" ]] || { printf 'Synthetic model key file is missing.\n' >&2; exit 1; }
  export YACHT_MODEL_BASE_URL="$YACHT_TEST_MODEL_BASE_URL"
  export YACHT_MODEL_ID="$YACHT_TEST_MODEL_ID"
  export YACHT_MODEL_API_KEY_FILE="$YACHT_TEST_MODEL_API_KEY_FILE"
  export YACHT_MODEL_ALLOW_PRIVATE_HTTP=false
fi
# Owner-managed settings use disposable synthetic storage, never an operator file.
# Legacy durable-stream fixtures retain their explicit environment-only connection.
if [[ -z "${YACHT_TEST_MODEL_BASE_URL:-}" ]]; then
  export YACHT_MODEL_CONFIG_FILE="$temporary_directory/patch-model.json"
fi
unset YACHT_STUB_API_KEY
if [[ "$test_source_root" != "$repository_root" && "$app_mode" == "dev" ]]; then
  if [[ -z "$test_vite_cache_dir" ]]; then
    test_vite_cache_dir="$temporary_directory/vite-cache"
  fi
  export YACHT_VITE_CACHE_DIR="$test_vite_cache_dir"
  (cd "$test_source_root" && "$repository_root/node_modules/.bin/portless" --name "$app_name" "$test_source_root/node_modules/.bin/vite" dev) \
    >"$temporary_directory/app.log" 2>&1 &
else
  (cd "$test_source_root" && "$repository_root/node_modules/.bin/portless" --name "$app_name" pnpm run "$app_script") \
    >"$temporary_directory/app.log" 2>&1 &
fi
app_pid=$!

for attempt in {1..120}; do
  status="$(curl --silent --connect-timeout 3 --max-time 5 --output /dev/null --write-out '%{http_code}' "$app_url/api/environment" || true)"
  if [[ "$status" == 200 ]]; then break; fi
  if ! kill -0 "$app_pid" 2>/dev/null; then cat "$temporary_directory/app.log" >&2; exit 1; fi
  sleep 0.25
  if [[ "$attempt" == 120 ]]; then
    cat "$temporary_directory/app.log" >&2
    exit 1
  fi
done

environment_kind="$(curl --silent --connect-timeout 3 --max-time 5 --fail "$app_url/api/environment" | node --input-type=module -e 'let body = ""; for await (const chunk of process.stdin) body += chunk; try { const metadata = JSON.parse(body); if (metadata?.kind === "synthetic") process.stdout.write("synthetic"); } catch {}')"
if [[ "$environment_kind" != synthetic ]]; then
  printf 'Authenticated browser launcher refused an app without synthetic environment metadata.\n' >&2
  exit 1
fi

for attempt in {1..120}; do
  status="$(curl --silent --connect-timeout 3 --max-time 5 --output /dev/null --write-out '%{http_code}' --cookie "$YACHT_TEST_OWNER_COOKIE" "$app_url/api/session" || true)"
  if [[ "$status" == 200 ]]; then break; fi
  if ! kill -0 "$app_pid" 2>/dev/null; then cat "$temporary_directory/app.log" >&2; exit 1; fi
  sleep 0.25
  if [[ "$attempt" == 120 ]]; then
    cat "$temporary_directory/app.log" >&2
    exit 1
  fi
done

node scripts/testing/seed-read-only-member.mjs \
  "$YACHT_DATABASE_PATH" "$YACHT_HOUSEHOLD_ID" "$YACHT_ACCESS_ISSUER" "$YACHT_TEST_READ_ONLY_SUBJECT"

printf 'Authenticated Yacht Club test running at %s\n' "$app_url"
printf 'Test identity issuer: %s\n' "$identity_issuer"
printf 'Synthetic browser cookies are in %s/browser.env (mode 0600; removed on exit).\n' "$temporary_directory"
printf 'Refresh the synthetic assertions with: node scripts/testing/refresh-access-fixtures.mjs %s %s %s\n' \
  "$temporary_directory" "$identity_issuer" "$audience"
printf 'Keep this process running while the browser journey runs; Ctrl-C removes all temporary state.\n'
wait "$app_pid"
