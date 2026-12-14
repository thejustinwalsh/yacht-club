#!/bin/sh
# Run with `container exec` only in the isolated synthetic verification container.
# The production process, image, permissions, and JWT verifier are unchanged.
set -eu
export PORTLESS_STATE_DIR=/tmp/yacht-identity-portless
export PORTLESS_PORT=1355
export PORTLESS_SYNC_HOSTS=0
export YACHT_TEST_JWKS_PATH=/verification/jwks.json
node /verification/portless/cli.js proxy start --cert /verification/cert.pem --key /verification/key.pem
exec node /verification/portless/cli.js run --name yacht-club-test-access node /verification/identity-server.mjs
