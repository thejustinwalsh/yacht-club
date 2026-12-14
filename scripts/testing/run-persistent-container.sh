#!/bin/sh
set -eu
: "${PORT:?Run through Portless}"
: "${YACHT_VERIFY_DATA:?Dedicated synthetic data directory is required}"
case "$YACHT_VERIFY_DATA" in /tmp/yacht-persistence-*|/private/tmp/yacht-persistence-*) ;; *) echo 'Use a dedicated synthetic verification directory.' >&2; exit 1;; esac
name="yacht-persistence-${PORT}"
cleanup() { container stop "$name" >/dev/null 2>&1 || true; container delete "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
# Optional isolated issuer lives on guest loopback. Only public JWT verification
# keys enter this fixture; signing keys and browser assertions stay on the host.
set --
if [ -n "${YACHT_VERIFY_IDENTITY:-}" ]; then
  case "$YACHT_VERIFY_IDENTITY" in /tmp/yacht-persistence-*|/private/tmp/yacht-persistence-*) ;; *) echo 'Use a dedicated verification identity directory.' >&2; exit 1;; esac
  set -- --mount "type=bind,source=${YACHT_VERIFY_IDENTITY},target=/verification,readonly" \
    --env NODE_EXTRA_CA_CERTS=/verification/cert.pem
fi
container run --name "$name" --uid "$(id -u)" --gid "$(id -g)" \
  "$@" \
  --mount "type=bind,source=${YACHT_VERIFY_DATA},target=/data" \
  --publish "127.0.0.1:${PORT}:3000" \
  --env YACHT_DATABASE_PATH=/data/household.sqlite \
  --env "YACHT_APPLICATION_ORIGIN=${PORTLESS_URL:?Portless origin is required}" \
  --env "YACHT_ACCESS_ISSUER=${YACHT_VERIFY_ISSUER:-https://yacht-club-test-access.localhost:1355}" \
  --env YACHT_ACCESS_AUDIENCE=yacht-club-local-browser-test \
  --env YACHT_ENVIRONMENT=synthetic \
  --env YACHT_HOUSEHOLD_ID=synthetic-household \
  "${YACHT_VERIFY_IMAGE:-yacht-club:wave2}"
