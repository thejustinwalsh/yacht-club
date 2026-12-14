# Container verification — 2026-09-29

Apple Containers 1.5.0 is running. Built the Linux arm64 Node 24 image
`yacht-club:wave2` with build-scoped DNS `1.1.1.1`. Verified image digest:
`sha256:6c2c30c88a8a230460884647dea87216b7ef4b7c1ea519e3847cb56ba22c9da8`.
The image runs as the Dockerfile's nonroot node user, served through Portless at
https://yacht-club-container.localhost:1355/.

Browser command from tools/patch-preview:
`YACHT_TEST_URL=https://yacht-club-container.localhost:1355 node verify-app.mjs`

Result: passed exact displayed totals, chart/table linked selection, pinned
selection precedence, Escape, period review opening, React Activity state and
behavior reconnect, live system themes, 1440/1180/820/507/320 widths, reduced
motion and no page/console errors. The initial run failed on favicon.ico 404;
a real favicon and explicit link fixed it, followed by image rebuild and rerun.
Screenshots are in docs/engineering/previews; tablet layout was visually inspected.

Limits: these journeys exercise the current synthetic overview, not completed
financial approval. The current chart's visual quality needs the selected vector
renderer work. New setup integration is still under construction. No claim yet
of authenticated production onboarding, persistent mounted-volume restart, or
backup restore. Those must pass their separate release gates.

DNS: `containers.local` registration proves only local container name routing.
A fresh default-DNS Node container still returned `EAI_AGAIN` for
`registry.npmjs.org`; explicit builder DNS succeeds. Outbound DNS is therefore
still unverified under the default container configuration.

## 2026-10-01 — connected-product package and non-root recreation

Built current host production output with `node --run build` (the package build
script, using pinned workspace binaries) and Linux arm64 image
`yacht-club:connected-product` with `container build --dns 1.1.1.1`.
Image manifest list: `sha256:3bf173a9026f7f84aa6c9a1c498c25d7416b185fb09bb657b53fa04609c4e465`.
Fixed two omitted build-context files: `vite.offline.config.ts` and
`scripts/testing/verify-worker-bundle.mjs`. A static COPY/allowlist regression
test now runs in the operations test suite.

Both host and Linux build executed the emitted worker against disposable SQLite.
Two separate final-image containers then ran as the default non-root node user
against the same synthetic mounted directory. Both loaded the packaged web
server module, verified all four font files and offline/service-worker assets,
started/stopped the durable worker, and verified the migration/engine tables.
The second container found the first container's persisted marker. No ports were
opened and no provider credentials or personal records were supplied.

Reusable one-shot check: `scripts/testing/verify-runtime-image.mjs`, supplied on
stdin to the image's Node entrypoint, with `/verification` mounted to a disposable
writable directory. Run once with `EXPECTED_PREVIOUS=0`, remove that container,
and run again with `EXPECTED_PREVIOUS=1` against the same directory. The script
uses only `synthetic-package-check.sqlite`; never mount the private household
volume for this check.

This does not prove HTTP/Access behavior, the real account setup flow, live push,
or the full private deployment. It closes current package-build/non-root worker
and container-recreation storage checks only. Existing local app browser evidence
is recorded separately in TASKS.md.
