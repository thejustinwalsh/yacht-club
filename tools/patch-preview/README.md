# Browser verification

These scripts attach to an already-running HTTPS preview; they never start a server.
Set `YACHT_TEST_URL` for the app or `YACHT_PATCH_TEST_URL` for the Patch studio.

- `verify-app.mjs` covers the dashboard, system themes, responsive widths, and reduced motion.
- `verify-assistant.mjs` covers the floating assistant and render settling.
- `verify.mjs`, `verify-face.mjs`, `verify-tail.mjs`, and `verify-voice.mjs` cover the standalone Patch asset.

Shared browser setup, error capture, URLs, and preview paths live in `browser-harness.mjs`.
