#!/bin/sh
set -eu
: "${PORT:?Run this script through Portless}"
container_name="yacht-club-verify-${PORT}"
cleanup() { container stop "$container_name" >/dev/null 2>&1 || true; container delete "$container_name" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
container run --name "$container_name" --publish "127.0.0.1:${PORT}:3000" "${YACHT_VERIFY_IMAGE:-yacht-club:wave2}"
