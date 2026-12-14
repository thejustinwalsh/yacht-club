# Active production build

The thread has an active goal to build Yacht Club through the production waves.
Do not stop after dispatching agents: review, integrate, verify, then dispatch the
next dependent packet. Do not mark the goal complete until the app's required
production outcomes are achieved.

Current integration target: W2 authorized, resumable onboarding backed by SQLite.

- Domain worker (Terra): controlled setup screen from accepted compositions and
  exact domain rules; no fake saves.
- Storage worker (Terra): migration, household memberships, versioned setup draft,
  atomic actor audit and conflict handling.
- Service worker (Terra): verified Access identity, authorized setup service and
  native Fate transport with strict input validation.
- Root: app route/client integration, browser request boundary, source/permission
  review, responsive visual verification and worker handoffs.

Already checked this pass: live system appearance changes/no theme toggle;
request origin/content type/body size/private-cache tests. Isolated domain,
vector contract, UI, storage and identity foundations exist but do not constitute
an integrated production workflow. Follow TASKS.md for remaining release gates.

Dependency follow-up: Fate 1.7.0 and react-fate 1.7.0 are installed. npm audit
reports transitive sharp/libvips advisories through browser TTS dependencies;
review resolution and production reachability before release. No financial
payloads are sent to hosted synthesis.

Current root integration additions: packages/http contains fail-closed operator
configuration, verified-token extraction (not email identity), same-origin JSON
mutation checks, actual streamed body limits, and private response cache headers.
Five boundary tests pass. The signature layer now requires token expiration and
issued-at claims explicitly. Fate 1.7 API inspected from installed source; keep
runtime DB initialization out of build-time module evaluation.

Latest integration: `/setup` now uses authenticated session discovery and the real
Fate client to persist SQLite drafts. Continue saves each step; reload restores
values; read-only users can navigate but cannot edit/save. Exact decimal MoneyField
and stale-revision messaging are integrated. Real browser journey passed with
synthetic signed owner/read-only cookies at phone/tablet/desktop widths; 82 tests
and TypeScript passed. Screenshots inspected, not merely generated.

Workers delivered the native Fate response fix and client contract test; ephemeral
JWKS browser harness; and pure confirmed-paycheck review/proposal calculations.
Remaining W2 work includes setup completion, Patch guidance, ledger/import
reconciliation, persisted review service/routes, and accepted visual composition.
Container rebuild/persistent-volume restart/backup restore are still required for
this latest app integration. `containers.local` is registered; default outbound
DNS returned EAI_AGAIN again, so explicit builder DNS remains necessary locally.

Completion integration (current): migration 3 stores immutable plans keyed by
setup revision, with source draft, dated preview and actor audit. `setup.complete`
requires write membership and a complete current draft; `householdPlan` reads the
saved snapshot. `/plan` labels this as a dated snapshot rather than a live bank
balance. `/setup` now reuses floating Patch for authored educational help; voice
is opt-in on these production routes. Browser completion/help acceptance is in
progress; production build and 92 unit/integration tests passed.
Browser completion/help acceptance now passed, including real `/plan` navigation,
correct persisted amount, read-only navigation, and voice opt-in. Root inspected
first-plan screenshot. Next integrate staged ledger/import and review persistence;
add accepted vector allocation composition before calling the W2 visual gate done.

Ledger/vector pass: migration 4 now persists immutable import observations and
cross-account reconciliation pairs with atomic audits and replay receipts.
Source timestamps preserve exact spelling for idempotence. Domain supports
pending-to-posted linkage and excludes transfers/repayments/openings from
activity totals. No authorized ledger UI/service or review trigger yet.

Allocation Flow now draws quadratic paths with actual Glyph Slug coverage in
TypeGPU. Root inspected its curved-edge screenshot. `/plan` uses this same
component with saved amounts and Koota selection; the authenticated journey
passed GPU-draw, pin, and zero additional draws after settling assertions.
98 tests and TypeScript pass; production shader build passed. Direct traversal
is bounded and not yet band-accelerated/generalized SVG; see VECTOR-RENDERING.md.

Accounts integration: `/accounts` now uses real session discovery, native Fate
ledger procedures and SQLite. Reusable controlled AccountEditor,
ManualEntryEditor and TransferMatchEditor compose the page from the
accounts/activity image reference (09). Stable request/source identities survive
retries; read-only controls and server authorization agree. Account creation
includes actor audit and duplicate payload checks. Manual entries require
explicit currency/account/direction/classification/posting state/date. Matching
posted transfer/card-payment legs persists pairs without fabricating activity.
Floating Patch supplies authored ledger education with voice opt-in.

Browser acceptance passed for account creation, purchase recording, two-account
transfer matching, reload, read-only controls and 1180/820/390 layouts. Root
inspected screenshots. 105 tests pass. This is recorded activity, not a current
bank balance; pending-to-posted linking UI, CSV staging, memo editing/corrections,
account reconciliation and automatic persisted paycheck reviews remain open.

CSV and posting integration: `/accounts` now stages canonical CSV locally, blocks
invalid rows, and commits confirmed normalized entries through the authorized
Fate/SQLite path. Pending entries expose Record posting, preserving the original
observation and explicitly linking the posted amount/date. Reconciliation now
rejects multiple replacements and reversed-direction postings. Shared ledger
browser journey passed invalid staging, confirmed import, posting, reload,
read-only and responsive checks; phone screenshot inspected. Current suite:
116 tests passed. Canonical CSV is supported, not arbitrary provider exports.
Migration 5 atomically enqueues posted paychecks and backfills older sources;
review configuration/completion storage is being built, not yet a shipped UI.

Review storage integration: migration 6 now stores explicitly configured paycheck
reviews, editable unfinished revisions, idempotent actor-bound receipts, and
allocation-only proposals. Confirmation date derives in the saved household time
zone. Current completed-plan, inbox and review revisions are checked; callers can
read the actual inbox revision. Completion does not change accounts or ledger
entries. Strict public configure/complete parsers reject injected identity and
unknown fields. Storage lifecycle tests passed; total suite is now 121/121 and
TypeScript passes. This is backend readiness, not yet a user-completable review:
authorized Fate service, review UI and real browser review acceptance remain next.

CSV visual gate: inspected final light tablet and dark phone previews. Narrow
rows now stack all fields, including amount, rather than concealing it behind
horizontal scrolling. The existing browser journey checks amount visibility.

Paycheck route integration: `/paycheck-reviews` now reads the authenticated
collection, explicitly maps a posted paycheck to a configured income source,
saves known/estimated/missing savings choices, and completes a ready review into
a persisted allocation proposal. It exposes the same saved proposal after
reload and to read-only members. The request boundary, strict native Fate
procedures and verified actor checks are wired through the real runtime. New
service/Fate tests use real SQLite. A lifecycle integration bug (initial review
revision zero rejected by the public parser) was corrected and covered using an
actual domain-created review. Setup and paycheck previews now agree on explicit
next due dates even for otherwise empty irregular schedules.

The shared ledger browser journey now covers the deposit-to-review-to-proposal
path and real TypeGPU draw/selection, not a second duplicated suite. It scrolls
the chart into view before asserting draws (offscreen canvases correctly sleep),
and uses the saved review ID after reload rather than list ordering. Initial
functional run passed; summary visual polish and final acceptance are underway.

User direction clarified: investment understanding and user-defined sell/rebalance
triggers are central to the app, in service of mortgage freedom, debt reduction,
savings, and investing goals. Generic finance/dashboard feature expansion is
excluded. Floating Patch conversation mockups are saved under
`docs/design/patch-floating/` with exact built-in generation prompts and review
caveats. The literal drawer cavity was removed; the edge tab summons the cat.

Real React Aria primitives now compose setup dates/frequency, review income
selection, and ledger date+time entry. CalendarDateField retains YYYY-MM-DD
without time-zone conversion; InstantField adds an explicit UTC time input.
Browser checks found and fixed a duplicated clear/calendar trigger context and
an oversized popover. Both persisted setup and ledger/review journeys pass.
Composition examples and exact source/evidence links are in COMPONENT-COMPOSITION.md.
125 tests and TypeScript pass. Investment trigger UI, grounded agent streaming,
expanded vector craft, and the full production gates are still unfinished.
