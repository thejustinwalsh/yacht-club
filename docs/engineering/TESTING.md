# Product verification

Done means an authorized user can complete the real workflow in the running
product and observe the durable result. Passing package tests or screenshots
alone is not completion. No fake endpoints, mocked success responses or fixture
mutations qualify as evidence of production persistence.

## Small test portfolio

Use `pnpm lint` (Oxlint) and `pnpm format:check` (Oxfmt), with
`pnpm format` to apply formatting. `pnpm check` combines typechecking, linting,
and formatting checks. Format touched files with `pnpm exec oxfmt --write <files>`
while the existing formatting backlog is being resolved; avoid unrelated mass edits.

Oxlint explicitly enables its native React hooks and Compiler analysis rules,
plus `eslint-plugin-react-you-might-not-need-an-effect` through JS plugin support.
The native rule set is not an assertion of full ESLint plugin parity. Hooks
violations fail lint; remaining Compiler/effect diagnostics are visible warnings
during migration. `pnpm lint:strict` fails on warnings. Do not suppress diagnostics
to make a check green: fix the behavior and verify it, particularly effect
lifecycle and rendering changes. Existing warnings and formatting debt mean the
repository does not yet pass the strict tooling gate.

- Domain tests own exact arithmetic, recurrence and financial invariants. Do not
  repeat every calculation in browser tests.
- Repository/service tests own real temporary SQLite, migrations, rollback,
  revision conflicts, authorization and household isolation.
- Browser journeys own rendered interactions and one representative complete
  workflow: input -> authenticated save -> reload -> persisted result, plus a
  denied/conflicting path. Use shared browser-harness.mjs for launch, URL,
  errors and artifacts. Do not create a fresh harness per feature.
- The app journey owns system theme, responsive layout and linked chart behavior.
  Patch's journey owns drawer, interaction, cancellation and optional neural
  playback. Expensive voice/model checks run when that path changes, not for
  unrelated form or database edits.
- Container verification owns clean image build, nonroot runtime, private-volume
  persistence across restart and backup restore. Host Vite success is not proof
  of Linux container behavior.

Use stable semantic roles/labels and observable results. Shared helpers should
remove repeated setup, not hide business assertions in an elaborate test DSL.
One source of synthetic fixtures, no private account records in artifacts/logs.

## macOS browser launch environment

Use the shared `tools/patch-preview/browser-harness.mjs` for browser journeys.
On macOS, Codex Seatbelt launches abort Chromium during LaunchServices application
registration, before any page exists. The harness now rejects this environment
before spawning a browser. Run the same journey through approved unsandboxed
execution; do not retry sandboxed launches or change GPU flags to address it.
If that execution is unavailable, use the existing side-panel browser for manual
verification and report any automated coverage still outstanding. Always close
the harness in `finally`. Coordinate browser runs through the lead agent.

Verified October 1: the GPU-enabled harness loaded the running app's sign-in page
and closed cleanly outside Seatbelt, with no page/console errors or new crash
report. The sandbox guard was separately checked without spawning Chromium.

## Synthetic browser targets and private review

App browser tests are confined to an explicit local HTTPS fixture origin. The
shared harness defaults to `https://yacht-club-test.localhost:1355` and rejects
non-local origins. Before it launches Chromium, it makes an unauthenticated,
no-store `GET /api/environment` and proceeds only when the response is JSON with
`{"kind":"synthetic"}`. Private, unknown, malformed, unreachable, and redirected
targets fail closed before browser actions or artifact capture. The endpoint
returns only environment kind; it must not expose household data.

`run-authenticated-app.sh` creates a disposable SQLite database and synthetic
Access identities, sets `YACHT_ENVIRONMENT=synthetic`, and confirms the app's
environment metadata before session checks or browser use. It clears inherited
provider credential file settings, and its Portless app and Access names must
not replace reserved private/live aliases. The persistent-container verification
launcher also marks its dedicated temporary fixture synthetic. Keep test cookies,
database, logs, and artifacts in those synthetic fixtures.

Staging and production are separate operating environments, not browser-test
targets. Do not point `YACHT_TEST_URL` or an authenticated browser journey at
them. A private operator inspection, if explicitly needed, must use a separately
named read-only review process; the shared mutable browser harness has no private
environment bypass. Staging release evidence follows its own deployment and
approval procedure and must use independent synthetic data.

## Authenticated browser environment

`tools/patch-preview/verify-provider-mapping.mjs` owns staged provider-account
selection and mapping persistence. It requires `YACHT_TEST_FIXTURE_DIR` from the
isolated launcher and that fixture's browser environment; it seeds independent
synthetic source observations, then saves through the real browser/API. It verifies
reload, SQLite mapping/audit, unchanged ledger accounts, and missing/read-only
session denial. It leaves append-only synthetic rows in that disposable fixture.
It never claims a provider token. The separate connection-control journey uses
intercepted synthetic claim responses and is only UI evidence, not provider linking
or durable claim evidence.

Run `./scripts/testing/run-authenticated-app.sh` to launch a real local app,
SQLite database, and Cloudflare Access-shaped issuer through Portless. It
generates an ephemeral RS256 key and synthetic owner/read-only assertions in a
mode-600 temporary directory, serves only the public JWKS at
`/cdn-cgi/access/certs`, and passes the same issuer/audience/JWKS configuration
used in production. The launcher prints URLs and the private fixture-file path,
never assertion values; keep it running during the browser journey and stop it
with Ctrl-C to delete keys, cookies, logs, and the database.
It bootstraps a synthetic owner and a separate read-only membership, so the
same running environment exercises both permitted and denied browser paths.
Assertions last five minutes. While the launcher is running, refresh them in
place with its printed `refresh-access-fixtures.mjs` command; it reuses the
ephemeral private key and updates only the mode-600 fixture file. Source that
fixture's `browser.env` before starting Node-based browser journeys; when the
Portless CA exists, the file adds it to Node's CA bundle for the metadata check.

## Before accepting a wave

Inspect the browser yourself as well as running the relevant journey. Verify
both theme appearances through system emulation, phone/tablet widths, keyboard,
loading/empty/partial/error/read-only, reduced motion and absence of overlays
blocking actions. Read the saved screenshots critically against the mockup.
Real iPad/Safari/PWA/device tests are separately recorded; desktop viewport
emulation cannot stand in for them.

Record route, command, data provenance, observed result and remaining gaps in
the wave evidence. Keep implementation findings out of the household UI. Run
only checks affected by the change, then the integration gates when assembling
a wave. Repeat a suite only after a relevant edit, failure or unresolved concern.

## Apple Containers verification

Use `container build --dns 1.1.1.1 --progress plain -t yacht-club:wave2 .`
while the runtime's default external DNS is failing. This selects a resolver for
the builder, not the host system. The `containers.local` domain is registered;
a fresh Node container still returned EAI_AGAIN for registry.npmjs.org on the
current default configuration. Do not equate local container naming with verified
outbound resolution.

Run the image through Portless:
`./node_modules/.bin/portless run --name yacht-club-container sh ./scripts/verify-container.sh`.
The script's image can be overridden with YACHT_VERIFY_IMAGE. Stop only its named
verification container when rebuilding; Apple CLI signal forwarding can fail to
terminate it when its wrapper receives Ctrl-C.

The setup journey is `tools/patch-preview/verify-setup.mjs`. Source the live
harness's private `browser.env`, set `YACHT_TEST_URL` to its printed HTTPS app
origin, then run the script. It uses real signed cookies, Fate, and SQLite, with
no intercepted finance responses. One journey covers step saves, exact decimal
amounts, reload, read-only controls, and phone/tablet dark reflow. The client
integration test owns stale revision protocol assertions; server tests own
mutation denial. Do not duplicate those assertions in every UI suite.

2026-09-29: this journey passed at 1180/820/390 widths; root inspected saved
light review and dark phone screenshots. 82 unit/integration tests and TypeScript
passed. Setup currently saves a draft; completion, Patch-guided onboarding,
production financial overview, and real-device acceptance remain open. No claim
that the entire W2 workflow or production visual gate is complete.

The same setup journey now also completes setup, follows real navigation to
`/plan`, checks the persisted snapshot amount, and opens Patch's floating authored
setup help with voice off by default. Browser acceptance passed after correcting
a StyleX theme import and allowing Vite's first-load dependency optimization to
settle. `first-plan.png` was inspected. The allocation visualization and full W2
manual/import/paycheck workflow remain open; the snapshot screen is not the
finished dashboard.

Analytic chart acceptance: overview browser journey requires a positive draw
count from the `typegpu-slug` canvas before proceeding (SVG fallback alone cannot
pass). The setup journey now checks that the persisted plan chart draws, responds
to Koota pinning, and stops drawing after settling. Both passed and screenshots
were inspected. Full unit/integration suite: 98 tests. Real-device GPU budgets,
clipping/strokes and full SVG conformance remain unverified.

`verify-ledger.mjs` uses the same private signed-cookie fixture and shared browser
harness as setup. It owns the real `/accounts` journey: account creation, exact
manual purchase, two-account transfer matching, persisted reload and read-only
controls, then three responsive screenshots. No finance API interception. Server
and domain tests own denial/retry/currency/pair invariants rather than duplicating
those cases in every browser journey. This passed; screenshot review confirmed
mobile reflow. ISO timestamp input is explicit UTC pending the household-zone
picker; displayed dates include their zone. Full suite: 105 tests.
Mobile visual inspection caught the drawer tab overlapping row amounts. Added a
reserved edge gutter to household pages; a focused browser check confirmed rows
end before the tab. That assertion now lives in the existing ledger journey;
the temporary inspection script was removed.

The ledger journey also stages invalid and valid canonical CSV, checks that
preview does not write an activity row, confirms import, posts its pending entry
with a changed amount, and verifies both the preserved source and new posting
after reload. Run-specific account labels keep these assertions independent of
prior synthetic fixture runs. No second import browser suite was introduced.

Run the setup journey before the ledger journey in a fresh authenticated fixture:
the extended ledger journey uses the real completed synthetic household plan.
It now posts a paycheck, explicitly maps its income source, saves a savings
reservation, verifies the Slug chart and selection, saves a proposal, and opens
that exact persisted review after reload and with a read-only identity. Review
revision/security cases remain in service/domain tests. No duplicate suite.

## Manual investment decisions and operations

`verify-investments.mjs` reuses the same browser and form-control helpers. It
enters a synthetic lot, manual observed quote, and basis-multiple condition in
the actual UI. It observes unmet → met after a second saved quote; checks the
exact 3.125-unit proposal for a 12.5-unit lot at 25%; reloads saved evidence;
checks read-only controls; pins the threshold through the shared Koota behavior;
and verifies the Slug surface stops drawing once settled. Captures include
1180/820/390 widths and system light mode. Financial denial/conflict, future
quote rejection and timestamp ordering are covered at the service/Fate boundary.

The current full suite contains 198 tests, including the single operations test
file for authenticated encryption, wrong keys, tampering, output overwrite
refusal and foreign-key corruption. `BACKUP-RESTORE.md` records the actual Apple
container restart and encrypted restore drill, with its explicit authentication
limitation. These checks do not claim real-iPad or production-Access acceptance.

The saved-decision browser flow also verifies that a subsequent quote does not
rewrite captured history, with reload and read-only checks. Pure sale-goal
coverage and holding-period helpers now have exact arithmetic, reserve-first,
unknown-evidence and calendar-boundary tests; they are not yet product-connected.

Tax metadata persistence now has migration 9, immutable revision/replay, scoped
account/lot/currency checks and authorized Fate mutation evidence. Full 176-test
suite, typecheck, standalone build, and existing investment browser regression
passed after integration. The extended browser flow creates an investment account through the real UI,
saves tax details, updates basis in a second revision, reloads the saved source,
and verifies read-only controls. Editor captures cover desktop and phone; the
existing investment checks retain iPad-width and light-theme coverage.

Sale economics adds exact independent-lot fractional basis allocation, conserved
remaining basis, fee unknowns, full-sale and oversell tests. The server derives
scenario basis only from declared metadata revisions, never from a client-supplied
amount or an original-cost fallback. Browser assertions verify the allocated and
remaining basis amounts and revision source in the real sale scenario.

Fixed-note-rate mortgage projection and baseline/extra-principal comparison
are domain foundations only. Tests cover exact decimal rates, principal/interest/
escrow conservation, final payment caps, calendar anchors, insufficient payments,
projection horizons and no escrow-as-savings claim. The full 189-test suite and
typecheck pass. Mortgage persistence, linked obligations, editor and browser
workflow remain unimplemented; no mortgage product completion is claimed.

Mortgage migration 10 and the authorized Fate API now have revision/replay,
scoped account/obligation, schedule, budget mismatch and no-double-reservation
evidence. Full 198 tests, typecheck and standalone build pass. A read-only live
HTTP check of `/api/mortgages` confirmed authenticated evidence/link arrays,
private no-store caching and unauthenticated denial. This is API evidence, not
a completed mortgage editor/browser workflow.

Mortgage statement product acceptance: `verify-mortgages.mjs` uses the shared
browser harness against the authenticated synthetic household. It creates a real
credit account and monthly obligation, saves and edits a statement, preserves an
unknown component before explicitly entering zero, reloads a budget mismatch,
and checks read-only controls. Captures at 1180/820/390px and light/reduced-motion
phone cover the editor and saved result. Latest suite: 199 passing tests and
typecheck. Original terms, imports and payoff scenario UI remain open.

The mortgage browser flow now rejects inconsistent known component totals before
saving and confirms the corrected amount persists. Editor captures exclude other
statement cards while editing. Pure scenario-readiness tests distinguish explicit
model confirmation, missing components and rate mismatch; `inputs-ready` still
means `reconciliation: not-assessed`, not permission to show a payoff projection.
Latest full suite: 203 passing tests; typecheck passes.

## Post-restart StyleX and product entry verification

The home route redirects to `/plan`; the development-only visual workshop lives
at `/design-preview`. Existing workshop/assistant checks explicitly use that path.
`verify-local-signin.mjs` covers the opt-in synthetic dev login, secure HttpOnly
cookie, cross-origin rejection, product entry and StyleX dev runtime attachment.
The App Router layout explicitly imports the documented virtual runtime through
a small development-only client shim; it refreshes collected CSS as modules load.
Do not infer App Router behavior from Vinext's Pages Router HTML transform hooks.

The refreshed Linux image `yacht-club:stylex-current` built successfully. Browser
inspection found the production emitted CSS (568 rules), expected Inter family,
no horizontal overflow, no dev runtime, and 404 for local dev sign-in. That
container had no household auth configuration: its expected `/api/session`503
is not proof of a fully configured production deployment. The authenticated main
and test app flows remain separately verified. Latest209 unit tests and typecheck
pass; mortgage browser acceptance includes stale statement links and read-only
terms inspection without silently relinking saved evidence.

After the desktop crash, Vite/identity child servers survived but Portless's
parent process records were stale. Routes were recovered only after inspecting
live listeners, using Portless aliases to those existing listeners. Do not launch
duplicate servers solely because a task handle or route record was lost.

Mortgage eligibility is now connected through the authorized Fate view and the
statement composition. The shared mortgage browser workflow checks a persisted
unknown penalty disclosure and read-only stale-statement reasons, alongside the
existing save/reload/responsive checks. The captured disclosure is scoped to one
statement card so repeated synthetic runs do not make its screenshot unreadable.
Service coverage verifies the saved Detroit date across local midnight using an
injected UTC clock; eligibility never returns a projection. Latest full suite:
214 passing tests; typecheck and mortgage browser workflow pass. This is not
evidence of completed balance reconciliation or payoff comparisons.

The mortgage journey now also edits an exact zero-rate synthetic loan through
the real UI, verifies a matching original schedule after reload, then changes the
statement and reviews its terms link to expose a signed balance difference.
The phone light-mode capture was visually inspected. Domain checks cover month-end
clamping, statement cutoff boundaries, stale evidence, completed schedules and
unsupported schedules. The comparison does not verify historical payments or
enable payoff scenarios yet.

The read-only payoff scenario is now browser-verified for a matching synthetic
schedule: authorized query, exact payoff dates, two accelerated schedule rows,
read-only member access, Koota pin/Escape, real TypeGPU/Slug draws, stopped drawing
after settlement, and 1180/820/390px captures. Phone layout was inspected after
fixing final-zero geometry and common x scaling. Both statement and schedule
details collapse for the matching comparison. No personal source data is used.

233 tests, typecheck and standalone production build pass. Added service checks
cover no storage/audit/budget mutation, scoped reads, stale revisions and unavailable
facts. A separate regression protects original payment-day anchoring when a
scenario starts after a month-end clamp. Historical adjustments, real device
performance and authenticated Linux-container acceptance remain open.

## Authenticated production-container recovery

The shared mortgage browser workflow now passes against the current Linux
production image. `verify-container-recovery.mjs` is the small complementary
recovery gate: saved statement/balance difference, owner/reader controls,
anonymous 401, dev-login 404, production fonts and overflow. It passed after
container recreation and again against a separately launched encrypted restore.
Canonical fingerprints matched across all 33 tables / 1,141 synthetic records;
integrity and foreign keys passed. Phone payoff and restored tablet card captures
were visually inspected. The fixture uses guest-loopback Portless HTTPS and a
trusted ephemeral certificate, with no JWT signing key mounted and no verifier
bypass. See BACKUP-RESTORE.md for the repeatable drill. This closes the local
authenticated container/recovery gap, not real Cloudflare or real-device gates.

## Tax assumption API foundation

`scripts/testing/verify-tax-assumptions.mjs` targets only an existing synthetic
HTTPS `.localhost` app. It creates a dedicated synthetic investment account and
unknown-rate policy, saves/approves through the real API, reads as a read-only
member, and checks forbidden writes, retries, stale revisions and origin denial.
It never launches a server and uses the private access fixture cookies. This
is API evidence, not editor/browser acceptance. Unit coverage includes inclusive
overlap boundaries, actual foreign-account rejection, immutable history and the
finite-source/open-ended-policy regression. A populated schema-11 upgrade to 12
also preserved all existing application rows and foreign keys.

### Responsive composition check

`YACHT_LOCAL_SIGNIN=1 YACHT_CAPTURE=1 node tools/patch-preview/verify-responsive.mjs`
uses the shared harness and an explicitly enabled synthetic local sign-in. Omit
`YACHT_LOCAL_SIGNIN` to inspect only the development workshop. It checks page and
control-to-surface overflow, visible touch navigation, TypeGPU drawing after
scrolling into view, and the mobile calendar interaction. Captures cover 390,
507, 820, 1180 and 1440 CSS pixels in both system themes for workshop and plan.
The September 29 pass succeeded for all 20 combinations. This is Chromium
viewport verification, not real iPad Safari, keyboard or installed-PWA evidence.

### Patch saved-plan read tool

With the private authenticated fixture sourced, run
`node tools/patch-preview/verify-plan-assistant.mjs`. This shared-harness journey
exercises the actual floating first-question path, verifies response amounts
against the visible saved summary, asserts voice defaults on and a user-selected mute survives reload, and checks
read-only access plus rejected household injection, unsupported intents,
cross-origin and anonymous requests. The existing `verify-assistant.mjs` owns
expensive neural voice checks and now explicitly enables voice before speaking.

### Public market chart

`tools/patch-preview/verify-market-data.mjs` uses the same authenticated browser
harness with synthetic household access and **real public** Gemini/backup Coinbase
observations. It waits through one 60-second update cycle, verifies Slug GPU draws
and Koota inspection, checks settled/offscreen drawing, and captures responsive
market cards. It intentionally fails when the public feed cannot be reached;
unit provider fixtures cover deterministic failures and failover separately.
No private account data or provider credential is needed. Card-level control
bounds are checked in addition to document overflow, which can miss clipping by
an ancestor. Do not edit app modules during this live verification run.

### Local session recovery

With the existing Portless app and synthetic local issuer running, execute
`node tools/patch-preview/verify-session-recovery.mjs`. Uses the shared harness
and no pre-injected token: signed-out Investments -> Sign in -> local household
form -> authenticated Plan -> Investments. The initial session 401 is expected;
other browser errors fail. The live side-panel browser was also signed in and
confirmed to render Investments with the public market feed. Production Access
re-authentication remains a separate deployment check.

Market shader follow-up: the browser harness verified real Gemini refreshes at
03:36:54Z and 03:37:54Z, TypeGPU/Slug rendering, finite reveal/update draws (70 then
134 total, settled afterwards), keyboard inspection, reduced motion, and 1180/
820/390 layouts with the cadence badge/pause control removed. All chart text is
DOM content; OHLC uses the reusable candle readout.

Fast Refresh exposed a disposed Koota world during effect replay. The chart now
retains its scope across re-acquisition and releases it after true unmount; its
trait definition is separate from the React module. A temporary shared-harness
check exercised two real source hot updates (temporary comment then restoration),
keyboard selection after each, and asserted zero browser errors. Fresh-load
checks alone did not establish this lifecycle fix.

Hero amount motion: `node tools/patch-preview/verify-amount-motion.mjs` uses the
shared browser harness and the workshop's synthetic amount controls. It covers
up/down changes, interrupting an in-flight tween, exact settled text, immediate
reduced-motion behavior, and a 390px layout. The reusable AnimatedNumber uses the
app demand scheduler and updates only an aria-hidden DOM span; accessible text
always contains the authoritative formatted value. A 560ms glyph-only blur peaks
at 1px, is cancelled on settle, visibility loss, or reduced-motion changes, and
never filters a card or backdrop. Desktop Chromium verification passed; actual
iPad/phone GPU and raster performance remains a device acceptance check.

Market interaction follow-up: the shared market journey now clicks a candle,
then moves the mouse and presses an arrow key, asserting that both move the
selection instead of remaining pinned. It checks the exact decimal crosshair
label. The current-price horizontal guide and the erroneous horizontal glow bar
are removed. The Slug fragment shader dims the future side and adds a bounded
selection light; short wider vector segments follow the actual price path for
the local rim. Axis labels are whole numbers; hero/selected/OHLC values preserve
decimals. Hero quote formatting pads to at least two decimal places without
rounding provider precision.

### Passkey authentication

Run `tools/patch-preview/verify-passkeys.mjs` once against a dedicated synthetic
Portless instance, never the household's main dev hostname: it registers a virtual
authenticator. `verify-local-signin.mjs` is a compatibility alias, not a second
suite. The browser journey checks actual WebAuthn registration/authentication,
secure cookie issuance, logout and return navigation. Other feature verifiers
use `setAccessCookie` with the private synthetic fixture instead of repeating
registration. `verify-session-recovery.mjs` checks the return-path/session UI only.

The test launcher accepts `YACHT_TEST_APP_NAME` and `YACHT_TEST_ACCESS_NAME` so its
issuer cannot collide with the main dev issuer. Its passkey database is isolated
in the fixture directory; ordinary development stores public credentials in
`~/.local/share/yacht-club/dev-auth/<hostname>.sqlite` (0600). No private passkey
key material is stored by the app. Production middleware does not include this
local sign-in flow.

### Fate route-intent prefetch

The mortgage route owns one authenticated Fate client per current household
session. Mortgage, ledger-account, and household-plan roots compose into one
`POST /api/mortgages`; pointer or keyboard focus on the Mortgage navigation link
may prefetch that same request. The retained snapshot is eligible for route reuse
for 15 seconds, then the route uses `network-only`. Statement and terms mutations
invalidate the retained snapshot. Session checks on visibility and a 60-second
interval include household and role; failed or changed sessions dispose retained
data. Do not persist this cache or share it across household identities.

## Built MCP boundary

After `pnpm build`, `scripts/testing/verify-mcp-app.ts prepare` creates a new
mode-700 synthetic fixture directory and prints only its path. Its mode-600
fixture JSON contains a disposable grant-bound token; never print or commit it.
Launch `pnpm start` through Portless with that directory's `household.sqlite`,
`YACHT_HOUSEHOLD_ID=synthetic-mcp-household`,
`YACHT_ACCESS_ISSUER=https://synthetic-access.example.test`, a synthetic audience,
`YACHT_WORKFLOWS_ENABLED=0`, and the chosen HTTPS origin. This test uses no human
Access assertion and makes no requests to its synthetic issuer.

Run `verify-mcp-app.ts verify <new-fixture-directory>` with `YACHT_TEST_URL` set
to that origin and Node configured to trust the Portless CA. It exercises actual
`/api/mcp` HTTP negotiation, saved facts/provenance, strict tools, private response
headers, then revokes the synthetic credential and verifies 401. Revocation is
performed directly in this marked disposable fixture, so this test proves read
transport/revocation enforcement, not the owner UI revocation journey. Stop the
owned server and remove its fixture afterward. Never point this verifier at a
personal database. It does not prove Cloudflare perimeter or ChatGPT OAuth access.

The same built-agent verifier also prepares a separate owner-backed write grant
and exercises `/api/agent/goal-policy` over HTTPS: initial read, read-only denial,
policy save/readback, unchanged replay, changed-payload conflict, and revoked
write denial. It checks the durable revision and exact agent/grant/credential
audit metadata. This uses the application's real write route; only credential
provisioning and revocation use the marked fixture directly.

The built-agent verifier now also checks MCP policy-tool discovery for read-only
and write grants, guessed-tool denial, a real MCP save to revision 2, replay,
conflict and readback. It verifies both HTTP and MCP writes produce one attributed
audit apiece and that revocation prevents any further revision.

### Built settings acceptance

Set `YACHT_TEST_APP_MODE=production` on `run-authenticated-app.sh` to use the
current production build instead of Vite. The selected build runs from
`YACHT_TEST_SOURCE_ROOT`, which must be an existing source checkout. Build first;
this avoids conflicting with a shared vinext dev-server lock. The launcher uses
Portless for both the issuer and app and bounds readiness probes; it reports an
exited child promptly. Production mode provisions disposable local-passkey
database and enrollment files in its temporary fixture and uses the same
synthetic RSA identity and subject as the Access issuer. Use distinct
`YACHT_TEST_APP_NAME` / `YACHT_TEST_ACCESS_NAME` for an isolated run.

`verify-agent-grants-persistence.mjs` uses that fresh fixture's browser environment,
`YACHT_TEST_URL`, and `YACHT_TEST_FIXTURE_DIR`. It exercises the actual `/setup`
route and APIs: create/reload, masked one-time token handoff, inventory after
reload, token/grant revocation, then exact SQLite/audit verification. It does not
intercept APIs or mount components outside their product route. The fixture now
generates its own synthetic offline signing key; `/api/offline/key` must succeed.
Unexpected response/browser errors fail. Captures contain synthetic metadata
and masked/dismissed credentials only. Native device/PWA acceptance is separate.

### Paycheck-to-plan acceptance

For a fresh authenticated synthetic fixture, run
`node --experimental-strip-types scripts/testing/seed-paycheck-browser.ts <fixture-directory> <fixture-issuer>`
before the existing `tools/patch-preview/verify-ledger.mjs` journey. The seed
creates independent pay-frequency and obligation configuration only; the journey
creates ledger activity through the real app and scoped import API. Source the
fresh fixture's private `browser.env` and set `YACHT_TEST_URL` to its Portless app.

The journey imports and replays one paycheck, reviews it, saves the plan, reloads
Reviews, and then opens and reloads Plan to verify the exact flexible remainder.
It captures the connected review and plan at desktop, tablet, and phone widths
and verifies read-only controls. This extends the shared ledger suite rather
than duplicating a second setup or transaction suite.

## Component composition journey

`tools/patch-preview/verify-workshop.mjs` uses the shared browser harness against
an existing development app. It checks system theme changes, 390/820/1440px
layouts, local review state, linked allocation selection, mortgage money input,
and account-editor save. It captures the component bento for direct inspection.
These synthetic local transitions are not evidence of server persistence.

### Local preview identity

Open the connected app at the configured `YACHT_APPLICATION_ORIGIN` (normally
`https://yacht-club.localhost:1355/plan`), not an agent-specific alias pointing
at the same server. Passkey RP IDs, cookies, and the local auth Origin check are
bound to that hostname. A working workshop on another alias does not prove
sign-in will work there. Restore the canonical Portless route rather than
weakening the Origin check or registering replacement credentials.

`scripts/testing/seed-demo-household.ts` adds an idempotent connected walkthrough
to an existing synthetic household through storage and service APIs. Supply its
private `YACHT_DATABASE_PATH`, local `YACHT_ACCESS_ISSUER`, and
`YACHT_DEMO_SEED_CONFIRM=synthetic-household`. It preserves existing setup and
records, configures/completes its paycheck review, and adds matched transfers
and an independently synthetic investment lot/observation. Mortgage creation
requires a matching obligation and no existing statement. Run it twice to
verify replay; this is development data, never a household-budget import.

September 30 verification: canonical local Plan displayed the seeded completed
paycheck review and reconciled remaining amount. An isolated phone browser
check simulated a failed sign-in request and verified identical heading Y
coordinates before/after the error. This proves error-layout stability, not a
native passkey ceremony or full application visual acceptance.

## Investment production journey — September 30 design pass

`pnpm build` passed after the connected investment layout, selector and lighting
changes, including the PWA build and worker start/stop against SQLite.
`verify-investments.mjs` then passed against an isolated production server at
`yacht-investment-verify.localhost` using the Portless authenticated launcher and
a disposable synthetic household. That server and fixture were cleaned up;
the user's canonical development app was not stopped or modified by the test.

Verified: sourced tax-assumption revisions; account-linked tax details and basis
revision; lot/quote/rule saves; exact 3.125-unit proposal; USD 45.54 tax and
USD 579.46 net; saved decisions/comparisons and reload; goal allocations;
read-only controls; shared Slug selection and settled draw behavior; phone,
tablet and desktop layouts. Existing shared verifier was maintained rather than
adding a parallel suite. Its assertions now distinguish the current sale result
from collapsed historical results, locate inline revision metadata, and await
loaded goal-policy state before branching. Exact calculation assertions were
retained. This is production-browser workflow evidence, not native iPad/PWA/push
acceptance or a claim of complete mockup fidelity.

September 30 sign-in follow-up: replayed the guarded synthetic household seed
without duplicating financial records. Browser checks at 320, 390, and 820 px
confirmed identical card bounds before, during, and after a simulated rejected
passkey request. Pending state keeps focus and avoids disabled-opacity flashing;
error space is reserved. Added these assertions to the existing passkey journey,
not a separate suite. Native device authentication was not repeated in this pass.

The existing offline-storage browser regression also passed virtual WebAuthn PRF
enrollment/unlock, recovery unlock, cross-tab lock, expiration, deletion, and
ciphertext persistence. Its session-loss check now uses Plan, which actually owns
session polling, instead of the deliberately excluded workshop route.

## Accounts composition production regression — September 30

`pnpm build` passed with the shared ActivityRow and account summaries. The existing
`verify-ledger.mjs` passed against the isolated Portless production app
`yacht-ledger-design.localhost`: account/entry persistence, matching, staged CSV,
pending posting, scoped agent paycheck replay, saved reviews, payment assignment
and removal, rolling spending, responsive layouts, and read-only controls.
Additional browser checks at 390/820/1180px verified ActivityRow fit and return of
focus to Add account after closing its editor. That focus assertion is now part
of the existing ledger journey. Screenshots `activity-production-390.png` and
`activity-production-1180.png` were visually reviewed against board09: compact
aligned desktop rows and stacked phone rows. No native device claim is made.

September 30 review hierarchy: connected browser checks at 390/820/1180px opened
completed-history reviews, verified active-panel focus, returned to the inbox,
and verified focus on the remounted originating button. Screenshot review caught
and corrected summary amount/label overlap caused by viewport-based styles inside
a narrow Bento column. Summary now uses a named container; active review uses equal
columns. The existing ledger helper now opens completed history when necessary and
checks active-panel focus. Full persisted regression after this latest hierarchy
change remains to be rerun; previous Accounts regression is not evidence for it.

September 30 review acceptance follow-up: a fresh production build passed and the
updated `verify-ledger.mjs` completed against disposable `yacht-review-design`
storage. This closes the pending full persistence regression for the inbox/history
and focus changes above: saved review/reload, assignments/removal, reconciliation,
agent import replay, responsive states and read-only controls all passed. The
shared household development database was not mutated by this verification.

## Mortgage selected-statement acceptance — September 30

Fresh production build passed. The existing mortgage browser journey was extended
with a second independent loan/account/monthly bill, then passed end to end against
a disposable Portless production fixture: statement saves/revisions, mismatched
payment totals, terms revision/stale linkage, two-loan selection, latest-date default
after reload, responsive layouts, read-only controls and session loss. An initial
attempt to create a second mortgage using the same account/bill was correctly
rejected; that is revision history, not another mortgage. The test fixture was
corrected rather than loosening this invariant. Tablet light-mode capture was
visually inspected and confirmed one selected detail card. The fixture/server were
cleaned up. A subsequent display-order tie breaker (date, recorded time, stable ID)
passed typecheck; same-date browser coverage remains outstanding.

September 30 shared mortgage summary: `MortgageStatementSummary` now composes the
same exact principal, source, date, revision, rate, payment and next-payment facts
in the page and workshop. Browser checks at 390/820/1180px passed disclosure access,
viewport fit and clean console; phone/desktop captures were visually inspected.
A small-container rule collision was fixed with disjoint query ranges and the
390px single-column metric layout was asserted in the browser. Typecheck passed.
Financial write paths did not change in this composition pass. Full statement
breakdown remains available through its disclosure; unknown total is preserved.

September 30 financial composition refinement: extracted `HeroMoney` for shared
currency/Anton numeric hierarchy in mortgage summaries and investment decisions.
Exact formatted values remain intact; only the numeric presentation animates.
Workshop columns now respond to their container and align cards at the top.
Browser captures at 390/820/1440px passed runtime checks; phone and desktop
compositions were inspected. Screenshot review caught a clipped mobile payoff
axis despite viewport-fit passing. Constraining its grid row and removing the
conflicting minimum height fixed it; all axis label bottoms were then asserted
inside the 390px chart and the result visually inspected. The connected persisted
holding decision was separately inspected at 820px in light mode after waiting
for its content (the initial loading-state capture was rejected). Typecheck and
targeted lint passed. No financial write logic changed; native-device acceptance
and the broader production design pass remain outstanding.

September 30 Plan review composition: replaced bespoke prompt markup with the
shared ReviewCard, using board05's icon/title/action hierarchy. Browser captures
at 1440 and 390px were inspected. The current plan's action now includes its exact
paycheck source; the completed-review deep-link handler opens that saved review
instead of dropping the user into the inbox. Live browser checks at both widths
confirmed selected review, completed status and return-to-inbox behavior with no
runtime errors. Extended the existing ledger journey to assert the Plan action
opens its saved review; that full journey has not been rerun for this change.
Typecheck passed. Targeted lint reports existing effect/state warnings in the
review page; these are not treated as a clean lint result. Screenshot inspection
also caught an invented midnight time for a calendar-date-only deposit; the prompt
now renders the actual calendar date with a semantic time element.

September 30 review navigation production acceptance: the source query is now
reactive through vinext's navigation hook and is consumed once per URL change,
not reapplied on every returned record. This preserves user selection/edit state
and request receipts during data refresh. Completion copy derives from the saved
review status; editor-to-summary replacement refocuses the active review.
Production verification caught the search hook's required Suspense boundary
(SSR 500), which was added before acceptance. A fresh build and the full existing
ledger browser journey then passed on a disposable Portless production fixture:
account entries, transfers, staged CSV, pending posting, scoped paycheck replay,
review save/reload, Plan deep-link selection, payment assignment/removal while
linked, rolling spending, responsive states and read-only permissions. The first
fixture lacked its required pay-schedule seed and was discarded; that run was
not an app success/failure claim. Final verification used seed-paycheck-browser.
The production tablet Plan capture was visually inspected. Native device
verification and remaining effect-lint cleanup are still outstanding.

September 30 allocation-key acceptance: connected Plan checked at 390/820/1440px
with synthetic persisted records. Hover and click pin were asserted against chart
selection state and aria-pressed; console and viewport checks passed. Phone and
desktop captures were inspected. First desktop capture exposed a split legend
word; compact padding/gap fixed it, followed by a browser text-range assertion
that Commitments occupies one line and a fresh desktop capture. The same shared
AllocationKey was clicked/pinned in the workshop. Typecheck and targeted lint
passed. No ledger or allocation arithmetic changed. Spending rhythm remains
unconnected: the legacy overview repository is synthetic and cannot be used as
household evidence. This is browser viewport acceptance, not native-device proof.

September 30 recorded spending rhythm: optional dailyActivity extends the existing
pay-period activity read model (computed snapshots always populate it), grouping
exact effective posted purchases/refunds by household calendar date. 11 focused
domain/geometry tests passed, including timezone filtering, superseded/pending
exclusion, refund-only negative net, huge integer amounts, totals conservation,
and final-day/single-day vector bounds. Eleven existing storage/Fate/service tests
also passed, preserving permissions, receipts, reconciliation and audit rollback.
The real authorized Plan route renders the new chart. Browser checks at
390/820/1440px asserted TypeGPU/Slug readiness, date-keyboard pinning, selected
readout, no page overflow/runtime errors, and stable draw counts after the finite
pulse; reduced motion returned zero lighting strength. Phone/desktop captures
were visually inspected. Extended the existing ledger journey with date selection;
its full production rerun passed on a fresh isolated household. The chart has not
received native iPad/Safari acceptance. Spending-rhythm seed data remains outside
the repository; the public screenshots use only the existing synthetic household.
Production build for the spending-rhythm slice passed, including the shared-SQLite
worker start/stop check. The existing production ledger journey now verifies
daily purchases/refunds (18.06/12.50), date selection, a new purchase updating
purchases to 38.06, and persistence after reload, alongside its existing review,
reconciliation and read-only checks. An expired fixture identity and an incorrectly
scoped test row locator failed earlier attempts; the fresh corrected run passed.
Native-device checks remain outstanding.

Native iPad follow-up (September 30): Mobile MCP discovered the local iPad Pro
11-inch M4 simulator on iOS18.5 and opened the canonical HTTPS /plan route.
Safari reached the unauthenticated reconnect screen, then the app passkey button
opened iOS's native security-key request for yacht-club.localhost. No certificate
bypass or synthetic browser-cookie injection was used on the simulator. User
sign-in is pending; authenticated touch/GPU layout checks are not yet accepted.

Selected-lot sale coverage foundation: portfolio-sale-coverage composes existing
full-lot economics, quote freshness/asset validation, and approved per-lot tax
assumptions. Five focused tests cover exact aggregate totals, all-or-nothing
blocking, duplicate and currency rejection, no credited loss benefit, and missing
quote/assumptions/fees plus invalid dates/asset mismatch. The 11 existing lot-sale
and tax-estimate tests also passed. This is not yet wired into an authorized
composite Plan read or convergence chart, and does not project asset growth.
Native iPad workshop follow-up: Safari iOS18.5 on the running iPad Pro 11-inch M4
simulator loaded /workshop#plan-composition with synthetic records. Tapping the
Savings ribbon selected its matching control and exact readout; tapping Flexible
selected that ribbon/readout and deselected Savings. Clear pinned selection
returned both controls to unselected. The screenshot was inspected and saved as
ipad-native-allocation-selection.png. This verifies native Safari touch behavior
for the shared workshop renderer, not authenticated Plan, PWA installation/push,
or GPU backend availability. The workshop still uses its original 240px specimen;
the compact connected Plan requires separate authenticated native acceptance.
Convergence domain foundation: six tests pass for exact large signed gaps, strict
calendar ordering, incomplete evidence, later loss of coverage, currency/negative
rejection, bounded unique provenance and zero-debt coverage. This function only
compares explicit dated after-tax samples; it generates no returns, interpolated
crossover or future tax assumptions. Persisted scenario inputs, authorized
composite reads, and the connected convergence visualization remain required.

### September 30 — clean production ledger and native convergence touch

The existing ledger journey passed against a fresh synthetic household in a
uniquely named Portless production fixture after `pnpm build`. Coverage included
manual entries, transfers, CSV staging, pending posting, scoped agent paycheck
replay, saved review/reload, payment assignment/clear, spending and read-only
controls. An initial Chromium process abort occurred before page launch; the
unchanged retry passed. The temporary fixture was removed after verification.
Root inspected `previews/paycheck-plan-390.png`; this does not establish full
visual parity or Linux-container acceptance.

Native Safari on iPad Pro 11 M4, iOS 18.5, device
`87D99A1B-9912-4773-BE01-EA483718EE4C`, displayed the synthetic workshop
convergence composition. Touch changed the inspected date from October 1, 2026
to July 1, 2027 and the exact mortgage/assets amounts from USD 46,402.92 /
USD 21,000.00 to USD 31,657.33 / USD 30,000.00. Clear selection restored
the initial values. Evidence: `previews/ipad-native-convergence-selected.png`.
The screenshot exposed an aspect-ratio-stretched selection marker; its fix uses
a screen-space marker, with native visual recheck still pending. This test does
not prove the native GPU backend, authenticated Plan, installed PWA or push.

Native iPad marker follow-up: reloaded Safari, touched the convergence plot and
inspected `previews/ipad-native-convergence-round-marker.png`. The selection
marker is circular with a restrained rim at the tablet aspect ratio; selected
July 1, 2027 values remain USD 31,657.33 / USD 30,000.00. The same capture
revealed distorted payoff dash stroke geometry, tracked in the next repair.

Accounts design follow-up: refreshed the private synthetic Access fixture and
rendered `/accounts` at 390/820/1180 through the existing shared harness.
Account form open/close and focus return passed without browser errors. Captures
are `previews/accounts-design-{390,820,1180}.png`; root inspected the desktop
capture against board 09. The reused fixture has dozens of test accounts, so its
list density is stress evidence rather than a representative household screenshot.

### September 30 — high-density GPU payoff verification

Extended the existing workshop journey with payoff GPU readiness and captures,
then ran the unchanged broader flow at 1440/820/390 widths with 2× device scale.
All controls, convergence inspection, responsive themes, mortgage input and
account specimen checks passed. Root inspected `previews/payoff-gpu-820.png`.
The shared harness now accepts `deviceScaleFactor`; no second browser suite was
introduced. Payoff paths convert backing-store dimensions to CSS pixels before
constructing dash and stroke geometry, matching SVG sizing on Retina displays.
Typecheck passes after this correction.

### Pending presentation

`verify-pending-feedback.mjs` uses the shared harness and delays a synthetic
unauthenticated session response. It checks that loading has no immediate DOM
placeholder, shows the persistent indicator after five seconds, removes it after
resolution, and leaves heading geometry unchanged. The only expected browser
resource errors are the deliberately returned 401s. The pure presentation tests
cover overlapping requests, fast resolution, duplicate cleanup, and restart during
exit; this does not claim all page layout shifts have been eliminated.

### Synthetic provider boundary

The authenticated test launcher disables real SimpleFIN setup-token claims with
`YACHT_DISABLE_PROVIDER_CLAIMS=1`. Runtime also disables claims whenever
`YACHT_LOCAL_FIXTURE_KEY` is present, including existing local-sign-in fixtures.
The connection screen identifies this mode; direct POSTs are rejected server-side
before any claim side effects. Browser connection tests intercept synthetic
claims explicitly. Never enable real claims against the temporary fixture database;
use the private persistent household installation for in-app account linking.
