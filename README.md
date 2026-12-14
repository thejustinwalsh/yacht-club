# Yacht Club

Yacht Club is a self-hosted household finance app for planning mortgage payoff,
debt reduction, savings and investing. The app now has authenticated household
access, server-authorized workflows, SQLite persistence, manual and CSV ledger
imports, paycheck reviews, and read-only SimpleFIN account linking. Synthetic
test fixtures are separate from operator data; never put personal records,
credentials, keys or backups in this repository.

## Local development

Use Node 24 or newer and the pinned pnpm version (11.15.1):

```sh
pnpm install --frozen-lockfile
./node_modules/.bin/portless --name yacht-club pnpm run dev
```

Open the HTTPS `https://yacht-club.localhost` URL reported by Portless. Keep
development servers behind the shared Portless proxy. The authenticated browser
fixture launcher is `scripts/testing/run-authenticated-app.sh`; it creates
temporary synthetic identity and database files, disables real SimpleFIN claims,
and removes its temporary state when stopped. Do not point it at household data.

Install [Git LFS](https://git-lfs.com/) before cloning, or run `git lfs pull`
afterward, to obtain the versioned artwork, fonts and 3D assets. Downloaded speech
weights and ONNX runtime bundles are deliberately not committed. To enable Patch's
local speech after installing dependencies, run:

```sh
python3 scripts/patch/fetch_browser_voice.py
```

This fetches pinned public assets and verifies checksums. See the
[speech asset instructions](public/models/patch/README.md). Caches, builds, browser
profiles and full test-run captures remain local; approved mockups and selected
synthetic screenshots are versioned.

Run checks and create the production build with:

```sh
pnpm check
pnpm test
pnpm build
```

`pnpm build` builds the offline shell, PWA assets, vinext standalone app, and
durable-workflow worker. `pnpm start` runs `scripts/start-server.mjs`, which
starts the shared worker before the HTTP server. The generated standalone server
by itself does not start durable jobs.

## Container and runtime

For real household data during local iteration, use the separate persistent
[local production installation](docs/engineering/LOCAL-PRODUCTION.md). Automated
tests and staging keep their own synthetic databases and identities.

Build the Linux production image from the repository root:

```sh
docker build -t yacht-club:local .
```

The image runs as the non-root `node` user. Run one application instance against
a persistent local SQLite volume, behind Cloudflare Tunnel and Access. Provide
runtime configuration outside the image and repository:

- Required: `YACHT_DATABASE_PATH` (absolute path on persistent storage),
  `YACHT_APPLICATION_ORIGIN` (HTTPS origin), `YACHT_ACCESS_ISSUER` (HTTPS
  Cloudflare Access issuer), `YACHT_ACCESS_AUDIENCE`, and `YACHT_HOUSEHOLD_ID`.
- Provision `YACHT_BOOTSTRAP_OWNER_SUBJECT` explicitly for initial owner setup;
  identity is never inferred from the first visitor.
- Mount the provider encryption key privately and set
  `YACHT_PROVIDER_KEY_FILE` to its path. Set `YACHT_OFFLINE_KEY_FILE` only when
  configuring encrypted offline snapshots. Keep keys and the data volume out of
  the application image, source control and build context.
- The container entrypoint is `node scripts/start-server.mjs`. It listens on
  `HOST`/`PORT` (defaults `0.0.0.0:3000`) and starts the durable worker. Allow at
  least 45 seconds for graceful shutdown so active work can drain.

Use the operator utility in
[BACKUP-RESTORE.md](docs/engineering/BACKUP-RESTORE.md) for encrypted SQLite
backups and restore drills. Do not copy a live SQLite database file without its
online snapshot procedure.

## Product and release status

This is an active production build, not a completed production acceptance. Real
Cloudflare Access/Tunnel deployment, real household account-linking acceptance,
full connected-plan and investment-trigger workflows, real-device iPad/PWA and
push checks, and production backup retention/recovery remain release gates.
Synthetic authenticated browser and container exercises do not establish those
real-world gates. See the [production plan](docs/engineering/PRODUCTION-PLAN.md),
[active wave](docs/engineering/ACTIVE-WAVE.md),
[testing guide](docs/engineering/TESTING.md), and
[container evidence](docs/engineering/CONTAINER-EVIDENCE.md) for current scope
and evidence.

## Structure

- `app`: routes and application composition.
- `packages/domain`: exact monetary rules and validated data contracts.
- `packages/storage` and `packages/server`: SQLite repositories and authorized
  application services.
- `packages/http`: authenticated request boundaries and runtime wiring.
- `packages/ui` and `packages/behaviors`: accessible compositions and transient
  presentation behavior.
- `docs/engineering`: implementation contracts, production waves, and evidence.
- `assets/patch`: preserved Patch source assets and previews.

## Behavior library

The reusable Koota-backed component and interaction package lives in
[`packages/behaviors`](packages/behaviors). It exposes typed traits, behavior
composition, per-target subscriptions, chart inspection and demand scheduling.
The workspace package is experimental and is not published to npm.

Run its focused tests with `pnpm --filter @yacht-club/behaviors test`. Build the
interactive showcase with `node tools/ecs-report/build.mjs`; the generated HTML
is not checked in. See [`tools/ecs-report/README.md`](tools/ecs-report/README.md)
for the showcase and [`COMPOSABLE-BEHAVIORS.md`](docs/engineering/COMPOSABLE-BEHAVIORS.md)
for the composition contracts.

## License

Original Yacht Club code and the behavior library are licensed under
[Apache-2.0](LICENSE). Third-party source, fonts and downloaded models retain their
own licenses; see [NOTICE](NOTICE) and the accompanying license files.
