# Yacht Club execution backlog

Statuses: `open` needs work, `active` is under implementation, `blocked` waits
on an accepted dependency, and `verified` means the integration lead recorded
evidence. Only the integration lead may move a wave gate to `verified`.

## Production review and cache containment — October 5, 2026

- Unique navigation icons **verified October 6** in scoped release
  `55ec03b2-dea3-47f1-846e-aa5bbc0f3192`: all seven destinations have distinct
  SVG geometry in the existing 24px/1.6-stroke outline family. Compiled synthetic
  Accounts checks at 390/820/1456px in light/dark verify unique paths, in-frame
  icons and preserved accessible labels. Desktop detail, tablet dark and phone
  light captures inspected; formatting and full production build pass. Published
  locally; current plus `da9d8420` rollback retained. No dependencies changed.
- Accounts title clarification **verified October 6** in scoped release
  `da9d8420-1fc5-4523-8190-012a7278925d`: desktop/mobile navigation and page heading
  use Accounts, superseding the Activity destination name below. Transaction
  Activity labels and `/accounts` remain unchanged. Compiled synthetic navigation
  and page-heading check, inspected dark capture and production build pass.
  Published locally; current plus `5ddcc603` rollback retained.
- Activity title **verified October 6** in scoped release
  `5ddcc603-4f9b-40cb-954e-c9470b5ac595`: navigation, destination heading and
  product references use Activity; `/accounts` remains unchanged. Compiled
  synthetic Reviews navigation/click/heading check and inspected dark screenshot
  pass, as does the production build. Published locally; current plus `80a78717`
  rollback retained. No data or behavior changes.
- Patch Budget regression **verified October 6** in scoped release
  `80a78717-50a4-4880-ac0d-1e119ea50d0c`. Chat preserves pet/return-tab anchors;
  three ranked recommendations remain nearby, with More on small screens.
  Local speech now loads after interaction and survives the production worker
  build; failures are visible and retryable. Compiled synthetic Budget checks
  at 390/820/1440px verify visible recommendations, stable anchors, non-silent
  speech, Stop, mute persistence and settled charts. Native iPad iOS 18.5 Safari
  verifies bubbles and unchanged anchors; its unsupported WebGPU voice is stated
  clearly. Fifteen focused tests, TypeScript and production build pass; scoped
  lint has zero errors and existing warnings. Full overlay clearance, physical
  performance and model-backed conversation remain open; inference hold stays.
  [Evidence](../design/PRODUCT-VISUAL-REPAIR.md#patch-budget-coherence--october-6).
  Current plus `8868d4f0` rollback retained; owned temporary build removed.
- Native Patch conversation entry **verified** in scoped release
  `8868d4f0-1f8f-400f-b634-9296fa4b99a3`. Tapping Patch opens chat directly,
  including during emergence; closing restores suggestions. Native iPad iOS
  18.5 simulator Safari/PWA verified direct entry, pet/outside dismissal,
  reopen, unsent-draft retention and Safari keyboard clearance; PWA light/dark
  captures inspected. Six behavior checks, TypeScript, scoped lint/format,
  production build and shared compiled Patch journey pass. Luna updated the
  existing affected test flows; explicit Open chat CTA coverage remains.
  No live inference or native message submission. Original appearance restored,
  SimDeck remains visible and synthetic state remains separate from live data.
  Physical iPad performance **deferred by the user**: no device available now,
  simulators only. Full overlay clearance, hardware GPU/thermal performance,
  voice contention, offline/push and model-backed conversation acceptance stay
  open. Current plus `1660755e` rollback retained; owned duplicate build removed.
- Saved order drafts and native iPad touch inspection published as scoped release
  `1660755e-531f-402a-8b56-4b7eac29e9e0`. Explicit limit and lot choice snapshot
  the saved comparison; save/reload/copy have immutable receipts, household
  authorization and read-only denial. The server reloads trusted evidence and
  rejects contradictory or stale inputs. Unknown broker scope, tick rules and
  position/open-order coverage keep every current order a draft. Actual
  broker-ready instructions and external-order reconciliation remain blocked
  on those sources; no execution or order submission was added.
  Native iOS 18.5 iPad simulator Safari and installed PWA verified passkey
  sign-in, portrait/landscape, actual Split View, touch chart inspection,
  keyboard editing, native draft copy and both system themes. Physical iPad
  GPU/performance, offline/push and full Patch conversation acceptance remain
  open. [Evidence and limits](../design/PRODUCT-VISUAL-REPAIR.md#broker-instructions-and-native-ipad-pass--october-5).
  Thirty-five focused checks, TypeScript, touched-file formatting, scoped order
  lint, final production build and compiled shared browser persistence/copy/
  expiry/reader journey pass. Anonymous live environment/sign-in and order API
  authorization checks pass. `16412339` retained as rollback; duplicate owned
  builds and obsolete release removed. Synthetic native review storage stays
  outside the repo and uses the accepted release. Inference hold remains active.
- Investment order worksheet and Patch chart clearance published as scoped
  release `16412339-d776-49fc-9936-018f8f143db3`. Copied instructions retain the
  captured comparison's facts/provenance; broker support, tax gaps and open-order
  availability remain explicit. Patch clears protected charts and controls,
  keeps nearby ranked orbits and uses a compact list when space is insufficient.
  Luna implementation/review plus lead visual corrections; [evidence and limits](../design/PRODUCT-VISUAL-REPAIR.md#order-worksheet-and-patch-clearance-contract--october-5-2026).
  Final compiled worksheet persistence/copy/expiry/reader and responsive
  320–1456px both-theme journeys pass; normal-motion desktop/phone checks passed
  before the final canvas-background correction. No inference calls or Patch
  financial writes. TypeScript, formatting, eighteen domain/placement checks,
  production build and live health pass; existing lint warnings remain.
  Current plus `213778af` rollback retained. Broker-ready instructions/open-order
  reconciliation, native iPad, private Setup save and full visual fidelity remain
  open; inference hold remains active. Owned builds/fixtures/logs and obsolete
  release removed; disk reports 62GiB free.
- Secondary Plan grouping and compact unavailable Investments state published
  as scoped release `213778af-c6fe-416e-9020-bf724df4960b`. Three Luna agents
  prepared presentation, shared acceptance and integration review. Budget now
  shares aligned desktop/tablet space with month-end/reserves; phone keeps an
  ordered stream. Reserve details waits for authorized content before fragment
  scroll. Missing/stale prices hide the comparison editor; recorded results and
  history remain available. [Inspected evidence and limits](../design/PRODUCT-VISUAL-REPAIR.md#secondary-plan-and-blocked-investments-contract--october-5-2026).
  Compiled synthetic responsive, reserve API/SQLite persistence, GPU/keyboard,
  missing/fresh/stale price and reader journeys pass. TypeScript, formatting,
  eight domain/geometry checks and production build pass; existing lint warnings
  remain. Current+verified rollback retained, owned builds/fixtures removed,
  disk 56GiB free. Next: investment order instructions and Patch suggestions
  covering charts. Native iPad/private Setup save remain unaccepted; inference
  hold remains active.
- Compact Plan card payoff published as scoped release
  `0e5eb208-fe6a-432c-8adc-f5806bab5a86`. Three Luna implementors prepared
  presentation, shared browser coverage and accurate mortgage what-if copy.
  Reuses the authorized saved-budget projection and Koota/TypeGPU line; editing
  and schedules remain on Budget. Lead rejected the first empty half-row and
  clipped dates, then corrected asynchronous fragment navigation so Budget
  controls are brought into view. Final compiled persistence/GPU/fallback/CSV/
  reader journey passed across phone/tablet/desktop in both themes; inspected
  full Plan captures against boards 05/07. Twenty-nine domain/service/geometry
  checks, TypeScript, formatting and production build pass; four existing lint
  warnings remain. [Evidence and limits](../design/PRODUCT-VISUAL-REPAIR.md#card-payoff-composition-contract--october-5-2026).
  Current plus verified rollback retained; synthetic fixture/build/cache and
  intermediate release removed. Live anonymous health passes; disk 56GiB free.
  Private Setup save, multi-card visual packing and native iPad remain unaccepted.
  Next: secondary Plan density, blocked Investments/order instructions and Patch
  suggestions overlapping protected chart content. Inference hold remains active.
- Follow-up responsive repair published as scoped release
  `95fbe18d-e23f-478b-bdff-95094a0d54a0`. Fixed disagreement between viewport
  grid columns and content-width card spans. Section/Bento now share the nearest
  container; tablet Plan retains paired lead/activity cards and full-width
  mortgage. Navigation expansion preserves the active grid profile.
  [Contract and inspected evidence](../design/PRODUCT-VISUAL-REPAIR.md#responsive-repair--october-5-2026).
  The compiled synthetic app passed 19 resize widths up/down, both themes,
  nested paycheck grids and navigation; TypeScript, scoped lint/format and build
  passed. Prepared Budget resume/Cancel/reload/explicit Save/read-only denial
  passed the existing synthetic persistence journey. Private Save-draft success
  remains unconfirmed; no user plan was activated.
- Live anonymous page health/environment checks passed. Current+known rollback
  retained; obsolete release and owned disposable source/fixture removed.
  Server-only worker is now about 812KiB without copied browser models; disk
  reports 56GiB free. Historical review below describes the preceding release.
- Restarted existing private release `d46fab55-b41a-4bb0-93fd-c167ca4b64c4`
  through its supported production launcher and shared Portless URL. Preserved
  household records and the unsaved Setup preview; no new release was built.
- Three Luna agents audited cache size, connected product outcomes and fresh
  visual evidence. Reviewed the exact production bundle on isolated synthetic
  storage across nine routes / three widths, plus opened editors/reviews/Patch.
  No overflow/runtime/HTTP failure in the final capture pass. Saved mortgage
  persistence, projection parity, what-if return, CSV and responsive journey
  passed. Line-anchored inspection changed exact month/amount and cleared on exit.
- Current findings and screenshots supersede obsolete historical scenario-picker
  and holdings-rail critique: [production review](../design/PRODUCT-VISUAL-REPAIR.md#current-production-review--october-5-2026).
  Priority gaps: private Setup save + prepared-budget resume; missing card-debt
  Plan summary; tablet/phone density; blocked Investments and external order
  instructions; Patch suggestions covering charts. Full product acceptance stays
  open, including real feeds, native iPad and held Patch generation.
- Cleared the measured uv cache (95,128 files / 3.1GiB); disk reports 57GiB free.
  Preserved current+rollback releases, private data/backups, dependencies, model
  sources and QA browsers. Disabled public-directory copying in the server-only
  worker build; isolated temporary build passed (about 812KiB, no browser asset
  tree), with changed-file formatting passing. Saves about 339MB per future
  release; source-only, not yet published or reclaimed from existing releases.

## Active tooling: SimDeck input compatibility

- **SIMDECK-INPUT-01 — active (resumed October 1, 2026).**
  Fork SimDeck and extend [PR 87](https://github.com/NativeScript/SimDeck/pull/87)
  beyond its Xcode 27 SimulatorKit framework-path fix. The installed pinned build
  streams video, but the user reports manual iPhone input failing and iPad input
  working slowly. The exact input failure is not yet established; inspect native
  HID dispatch and runtime compatibility before changing packet handling.
- Preserve the current pairing, simulator data, and working viewer. Reproduce
  with SimDeck alone on iPhone/iOS 26.2 and iPad/iOS 18.5; record browser input,
  transport, native dispatch and resulting device state. Verify taps, drags,
  scrolling, toolbar controls, orientation and latency on both devices. Mobile
  MCP success alone is not SimDeck acceptance.
- Deliver a reproducible pinned fork/build, regression coverage, and an upstream
  PR; update the SimDeck skill's installation/run recipe after verification.
  Initial source inspection identified a possible browser pointer/touch
  arbitration issue, but the reported phone/iPad failures refer to the
  desktop viewer driving iOS simulator targets. That hypothesis is therefore
  insufficient and is not being shipped as the native fix. The fork retains
  the Xcode 27 framework-path repair plus the WebRTC capability fallback while
  native HID dispatch is reproduced against both targets. Client
  typecheck/tests and production build pass; real phone/iPad viewer evidence
  remains required before this item can move to verified.

## Current integration: W2 authorized records, with the manual investment slice

W1 remains unclosed: its production device, performance, asset, and container
gates still apply. W2 is nevertheless active as an integrated local slice:
authenticated setup, immutable plan snapshots, account/manual/CSV ledger import,
reconciliation, paycheck inbox/review/proposals, and real browser journeys all
exist. Local authenticated container recreation and restore are now verified
(see the latest recovery evidence below); real deployment gates remain open.

Latest recorded foundation evidence: 430 tests, TypeScript and production build
pass. After extracting the shared Slug surface lifecycle, the authenticated setup
journey passed again, including actual GPU draws and settled rendering. The shared
authenticated browser journey covers setup, plan, accounts/CSV, paycheck review,
responsive widths, React Aria date/select controls, and demand-rendered chart
settling. It does not replace the W1 device/performance checklist or W2 restart
and restore evidence.

Investment integration now includes exact fractional lot/quote arithmetic,
per-lot price and basis-multiple sell-rule evaluation, explicit missing/stale
evidence, strict public request parsing, and migration 7 for immutable lots and
quote observations with versioned rules and actor-bound replay receipts. The
decision composition and price-ladder renderer are connected at `/investments`.
`verify-investments.mjs` passed real authenticated lot/quote/rule saves, threshold
evaluation, exact fractional proposal, reload, read-only controls, GPU inspection,
and responsive screenshots. Tax/net proceeds and goal comparisons remain
unimplemented; this is not W3 completion. Reference:
`docs/design/10-investment-decisions.png`.

The proposed automatic Plan coverage contract is documented in
[`SAVED-INVESTMENT-COVERAGE.md`](SAVED-INVESTMENT-COVERAGE.md). It separates
settled no-scenario behavior from the policy schema still requiring
implementation review; no current after-tax Plan coverage is claimed.

Apple container storage evidence: rebuilt image served through Portless as a
non-root UID; container recreation retained 25 tables / 427 synthetic records.
Encrypted backup/restore matched the original canonical fingerprint, including
reads inside the recreated container. See `BACKUP-RESTORE.md`. The host-loopback
test issuer is not reachable from the guest, so full authenticated container
workflow and production Access acceptance remain open.

Investment understanding and user-defined sell/rebalance triggers are the next
product vertical slice. Accounts, imports, and paychecks support that outcome;
generic dashboard expansion does not displace it. Isolated W3 investment/domain
integration uses the existing W2 role and versioned persistence boundaries; production acceptance remains gated by W2.

| ID     | Status   | Owner            | Work item                                                                                                   | Acceptance evidence                                                                                                                                            |
| ------ | -------- | ---------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1-G01 | open     | integration lead | Verify the synthetic disclosure, period switching, totals, and chart/table conservation in the running app. | Recorded desktop, phone, Split View, and tablet checks using only checked-in synthetic fixtures.                                                               |
| W1-G02 | open     | integration lead | Verify responsive, keyboard, touch, focus, screen-reader, light/dark, and reduced-motion states.            | Checklist with defects fixed or explicitly deferred; no inaccessible chart-only information.                                                                   |
| W1-G03 | open     | integration lead | Profile scheduler and TypeGPU behavior while visible, hidden, off-route, resized, and settled.              | Trace/count evidence of no hidden submissions and no idle application frames.                                                                                  |
| W1-G04 | verified | integration lead | Verify Patch drawer state, 3D visibility lifecycle, local model loader, and local-audio failure path.       | Root confirmed WebGPU local playback, stop, and settled draw-idle behavior with 75,000 samples; retain the recording and fallback checks with the W1 evidence. |
| W1-G05 | open     | integration lead | Reconcile asset licenses/provenance and review generated/reference assets for synthetic-only content.       | Manifest review and LFS tracking verified before release.                                                                                                      |
| W1-G06 | open     | integration lead | Resolve container DNS/build verification without interpreting a network failure as a product pass.          | Reproducible container build/run evidence or a documented blocker with a retry plan.                                                                           |
| W1-01  | active   | domain/data      | Maintain exact synthetic pay-period fixture, DTO, cancellation, and ordered snapshot tests.                 | Domain/data tests pass; fixture source is marked synthetic.                                                                                                    |
| W1-02  | active   | presentation     | Finish only working Overview interactions and truthful error/empty states.                                  | Every rendered control has a tested consequence or is removed.                                                                                                 |
| W1-03  | active   | Patch            | Integrate local asset/model loading with explicit offline/unsupported/error fallback.                       | No external model request in the supported local path; no fabricated speech success.                                                                           |

## W2: authorized transactional pay-period workflow

W2 implementation is active in the local integrated app. Its **closure remains
blocked** until W1-G01 through W1-G06 and the W2 production gates are verified;
W2 must not be called complete before that point.

| ID    | Status | Role             | Exact work item                                                                                                                                     | Dependency / acceptance                                                                                                                                    |
| ----- | ------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W2-01 | active | backend          | SQLite migrations through setup, ledger, paycheck inbox/reviews/proposals, receipts, and audit are implemented.                                     | Unit/integration persistence plus local recreated-volume and encrypted-restore evidence exist; final deployed-volume and production recovery gates remain. |
| W2-02 | active | backend          | Short SQLite transactions enforce exact text minor units, household scope, retry receipts, and rollback for setup/ledger/reviews.                   | Exercise concurrent and failed writes through the deployed runtime; record audit consistency.                                                              |
| W2-03 | active | security         | Cloudflare Access JWT verification and household-role denial run at service/Fate boundaries.                                                        | Verify configured production issuer/JWKS, grants, expiry, cross-household and read-only paths in the deployed boundary.                                    |
| W2-04 | active | backend          | Native Fate views/mutations serve setup, plans, accounts, ledger import/reconciliation, and paycheck review/proposals.                              | Add authorized production transport coverage and preserve version/error semantics.                                                                         |
| W2-05 | active | backend/UI       | Manual and canonical CSV staging/import, duplicate detection, explicit classification, pending-to-posted linkage, and pair matching are integrated. | Provider-specific adapters and full reconciliation/retry evidence remain W4.                                                                               |
| W2-06 | active | domain           | Exact setup, ledger reconciliation, schedule, confirmed-paycheck, review, and proposal rules are covered in pure tests.                             | Continue property/serializable boundary coverage when investment rules join the model.                                                                     |
| W2-07 | active | UI               | Authenticated `/setup`, `/plan`, `/accounts`, and `/paycheck-reviews` use versioned Fate/SQLite records; demo data remains labeled separately.      | Broaden real loading/expired/offline/error accessibility acceptance.                                                                                       |
| W2-08 | active | UI               | Authorized account/import/reconciliation/paycheck review controls persist through reload and deny read-only writes.                                 | Verify restart persistence, cancellation/retry, assistive-tech, and device matrix before W2 closure.                                                       |
| W2-09 | open   | integration lead | Containerize the real Fate + SQLite runtime with persistent volume, configured Access, backup and restore drill.                                    | Required for W2 closure; default-container DNS evidence is not a product pass.                                                                             |

## Later backlog

| ID     | Status                                 | Role             | Work item                                                                                                                 | Dependency / acceptance                                                                                                                                                    |
| ------ | -------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W3-I01 | active (manual slice verified locally) | domain/product   | Manual lots, observed quotes, exact sell conditions and explanatory proposals are connected.                              | Browser save/reload/read-only and GPU evidence recorded. Persisted decision inbox, rebalance rules, tax and goal comparisons remain open; release still requires W2 gates. |
| W3-01  | open                                   | domain/backend   | Goals, reserves, scenarios, tax lots, month-end surplus proposal rules, and investment-trigger persistence.               | W2; proposals and triggers cannot move money, execute trades, or bypass exact conservation/provenance.                                                                     |
| W3-02  | blocked                                | UI/GPU           | Review inbox and observed/projected scenario visualizations with DOM fallback.                                            | W3-01; accessible comparison and no GPU work while hidden.                                                                                                                 |
| W4-01  | blocked                                | backend          | Provider adapter interface, credential boundary, cursors, imports, and reconciliation queue.                              | W2; idempotent retries and full provenance.                                                                                                                                |
| W4-02  | active (public market slice verified)  | backend/UI       | Gemini/backup Coinbase sampled BTC-USD history is connected; durable ingestion and holding mapping remain open.           | Source/observed-at labels, exact transport, browser GPU/selection/idle checks; finish W4-01 import provenance and review jobs.                                             |
| W5-01  | blocked                                | backend/security | Scoped API, event stream, MCP capability model, audit, revocation, and rate/cost budgets.                                 | W2/W4; denied and revoked calls prove no data leak or mutation.                                                                                                            |
| W5-02  | blocked                                | agent/UI         | Grounded assistant with typed display commands and Patch highlight integration.                                           | W5-01; no scripted financial advice presented as fact; interruption and authorization tests.                                                                               |
| W6-01  | blocked                                | client/security  | PWA installation, encrypted offline snapshot, unlock/recovery, and logout/session-expiry handling.                        | W2/W3; real iPad and phone validation.                                                                                                                                     |
| W6-02  | active                                 | operations       | Server-evaluated push, authenticated deep links, container hardening, backup/restore drills, and runbook.                 | W6-01; permission-denied and recovery paths verified.                                                                                                                      |
| W6-03  | blocked                                | voice            | Default-on local Patch voice adapter with saved mute, selection, interruption, rendering budget, and capability fallback. | W5-02; speech cannot block controls or disclose unauthorized records.                                                                                                      |

## Immediate milestones and assignment order

1. Root records the remaining W1-G01–06 evidence and does not call W1 or W2
   complete from the current browser journeys.
2. Root closes W2-09 with a persistent-volume restart and restore drill, then
   finishes the W2 device/accessibility/error matrix.
3. In parallel, the investment slice starts with pure holdings/provenance and
   user-authored sell/rebalance trigger rules and explanatory UI compositions.
   It must not read provider credentials, execute trades, or present estimates
   as live market facts.
4. W3/W4/W5/W6 production work still follows the dependency gates in
   `BUILD-WAVES.md`; isolated preparation is not a waived dependency.

## Current parallel assignments

These are bounded implementation packets, not completed production features.

| ID                 | Status | Owner            | Files / acceptance                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------ | ------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W2-INTEGRATION     | active | integration lead | Finalize W2 persistence/restore, authorization, accessibility and error-state gates across the integrated authenticated routes.                                                                                                                                                                                                                                                                                                                                                         |
| W3-INVESTMENT-PREP | active | domain/product   | Manual investment flow is integrated; Optional persisted decision history is integrated. Next connect goal-aware sale comparisons and tax metadata to real product flows; Account-linked tax metadata now has a connected editor and browser save/revision/reload/read-only evidence. Exact goal coverage and evidence-based holding-period helpers still need sale-scenario integration; tax rates and order recommendations remain unimplemented. Keep all actions advisory/proposed. |
| VECTOR-INTEGRATION | active | presentation     | Apply the tested Glyph/Slug scene contract where it improves the investment and allocation explanation; retain DOM text/fallback and demand rendering.                                                                                                                                                                                                                                                                                                                                  |

The existing isolated storage and security packages have worker test evidence;
they still require integration review and do not close W2-01/02/03 wholesale.

## Mortgage slice — current evidence and next packet

- Statement capture is connected at `/mortgages`, reachable from Plan. Authorized
  SQLite revisions, credit/liability account links, monthly obligation links,
  source dates, unknown components and budget mismatch status are implemented.
- Shared browser acceptance covers save/edit/reload, incorrect-total rejection,
  unknown-to-explicit-zero edits, read-only controls and responsive widths.
- Next: persist versioned contractual terms and reconciliation against a specific
  statement revision before enabling payoff comparisons. Record fixed rate,
  full monthly amortization, interest convention, original schedule evidence,
  principal-only extra application and prepayment-penalty evidence. Unknown or
  unsupported terms keep the comparison unavailable; do not infer them from a
  statement's rate. A rate or scheduled-P&I mismatch requires reconciliation.
- Then connect the exact engine through authorized scenario queries, followed by
  the mockup-backed comparison components and demand-rendered principal paths.
  Property costs and mortgage insurance must not become invented payoff savings.

Mortgage terms packet is now integrated: migration 11, strict sourced facts,
authorized Fate save/read, a controlled editor based on image reference 14, and
statement-revision pinning. Next packet is reconciliation and scenario eligibility,
then actual comparison controls/paths; saving terms alone never enables a forecast.

# Mortgage evidence eligibility integration

Completed: strict pure eligibility assessment, authorized server evaluation using
the household calendar date, Fate selection, and a reusable statement disclosure
for missing/unsupported/conflicting facts. Complete evidence reports balance
reconciliation needed, never a forecast. Luna added the trusted-date/read-only/
stale-pin service test; root integrated and verified the running browser workflow.
214 tests and typecheck pass. Next: original-schedule versus statement-boundary
reconciliation, explained differences and evidenced historical principal changes,
then exact baseline/extra-principal scenarios and chart composition.

Original-schedule comparison is now integrated through the authorized read and
statement composition. Luna implemented the pure comparison; root reviewed it,
added unsupported-schedule cases and verified matching/reloaded and differing
balances in the running mortgage workflow. Next remains historical adjustments,
scenario authorization/calculation, then the comparison chart and controls.

Payoff scenario query and UI now work for supported schedule-matching evidence.
Reference 15 is saved with its prompt and LFS rule. Luna workers delivered the
service/parser and chart; root corrected payment anchor preservation and final-zero
geometry, integrated Koota inspection and exact schedule disclosure, and verified
the read-only browser journey. 233 tests, typecheck and standalone build pass.
This does not close mortgage historical adjustments or W3 as a whole.

## Production container recovery evidence

Current production image passes the existing mortgage browser journey and the
shared-harness recovery check after recreation and encrypted restore. Verified
owner/read-only behavior, anonymous denial, dev-login exclusion, StyleX, real GPU
chart behavior, and exact persistence of 33 tables / 1,141 synthetic records.
The isolated issuer now runs on guest loopback through Portless with validated
TLS; JWT signing material stays host-only. See BACKUP-RESTORE.md. Real
Cloudflare deployment, unattended backup retention and real-device gates remain.

## Tax assumptions foundation

Luna packets delivered strict assumption/source DTOs and migration-12 immutable
storage. Root reviewed interval boundaries, added owner-only approval service,
Fate/HTTP boundary and typed client, and verified the running synthetic API.
Draft/approval persistence, readers, retry receipts, stale conflicts and origin
denial pass. A populated 11→12 migration preserved all existing application rows.
This is a foundation packet; the source review editor, tax coverage/evaluation,
scenario snapshots and after-tax goal comparison remain open. No tax estimate
or product UI is claimed complete from these API checks.

## App composition and responsive continuation

The root runtime now retains navigation/providers across Plan → Investments →
Plan navigation; browser identity checks passed without a document reload. The
React namespace import avoids vinext's named-import canary rewrite. pnpm is the
workspace package manager. Workshop and plan passed 20 Chromium viewport/theme
combinations plus the mobile calendar interaction using the shared harness.

SavedPlanSummary now composes the persisted remaining balance, reserved amount,
expected payday, source status and snapshot limitations. Allocation and
commitments share a responsive grid. This improves the selected hierarchy but is
not acceptance of full mockup fidelity or completion of the overview. Remaining
work includes real-time authorized data, goal-aware overview composition, full
Patch guidance, remaining workflow pages and real-device verification. Figma is
excluded by explicit user direction; use direct reference-image comparisons.

## Patch saved-plan facts

Plan questions now use a strict read-only endpoint that reauthorizes Access and
household membership for each request. Only bounded intents leave the browser;
responses cite the saved snapshot date/revision and preserve exact amounts,
estimates, incomplete inputs and expected-pay limitations. No hosted model sees
records and no financial write is exposed. This is a factual read tool, not the
completed general reasoning/streaming assistant.

The real floating first-question journey caught and fixed a conditionally mounted
assistant-ui provider, and a speech default that enabled voice before route help
registered. Provider/runtime stay mounted; voice begins off until explicitly
chosen. Browser verification passed owner/read-only reads, displayed exact facts,
no-store responses, denied scope injection/unknown intents/cross-origin requests,
and anonymous denial. Six focused narration tests pass. Broader agent reasoning,
scoped agent grants/MCP, display guidance on production targets and mobile overlay
placement remain open.

## W5 private inference streaming slice — September 29, 2026

Integrated server-only model configuration from a private key file, a bounded
Chat Completions SSE adapter, authenticated read-only saved-plan NDJSON route,
and client streaming into assistant-ui/local sentence speech. The route verifies
household access before inference and before each emitted delta; it has no write
or display execution tools. Unconfigured inference retains the existing explicit
saved-plan facts fallback. Prompt instructions are versioned separately in
`packages/server/patch-prompt.ts`. ZeroTier connectivity is operator-managed.

Evidence: typecheck and 31 focused agent/HTTP/transport tests passed. These cover
fragmented streams, termination/cancellation, secret-error redaction, authorization
and revocation, deterministic facts and speech queue behavior. Real endpoint/model
quality, VPN routing, first-token latency, live streamed voice and expanded tools
remain unverified; see PRIVATE-INFERENCE.md. This does not close W5.

The running authenticated browser journey also passed after stream integration:
model-unconfigured fallback reads the exact saved-plan amount, voice defaults on,
user mute survives reload, and reader/denial checks remain intact. Provider effort
is now an explicit server setting with request-contract coverage. The alternate
System One API is not wired: its schema and deployed availability require separate
verification. No live endpoint request or key loading has occurred.

### W5 conversation continuity

Added completed-pair conversation context (six pairs / 24,000 Unicode characters),
strict server validation, fresh authorized facts per request, and scope-limited
client history. Incomplete replies and forged system roles are excluded. No chat
history is persisted by the app. Typecheck and nine focused history/route tests
passed; the shared running-browser journey verified an actual follow-up preserves
original case and the prior completed answer, alongside mute persistence and auth
denials. The real model endpoint remains untested without the private key file.

### W5 inference capacity and cleanup

The app route now admits one active generation per process, rejects overlap with
429/Retry-After, and performs idempotent cleanup on completion, errors, client
cancellation and a 65-second route deadline. Provider transport retains its own
60-second deadline. Tests include a stalled synthetic provider and release without
consumer cancellation; ten focused route/capacity tests and typecheck pass.
No endpoint requests were made. Live validation is explicitly on hold until the
user releases it. Multiple app processes still require shared admission control;
the process-local gate must not be represented as a distributed session lock.

## W3 tax assumption editing — September 29, 2026

Connected the existing SQLite/Fate assumption book to Investment decisions through
Tax assumptions. Added a controlled reusable editor composing calendar/select/field,
account scope, repeatable sources and tax components, exact percentage entry, and
DecisionActions. Draft/review states preserve expected revisions and idempotent
request identities. Owners approve; readers inspect disabled controls. It does not
compute sale taxes yet. No model endpoint calls are involved.

The extended shared investment browser journey passed: synthetic draft persisted
across reload, source-backed 22.35%/15.50% inputs survived save/read, owner approval
created revision 2, and read-only access disabled writes. Existing lot/quote/rule,
GPU inspection and history checks passed too. Inspected 1180px dark and 390px light
captures; captured 820px tablet and checked page overflow at all three widths.
Removed duplicate heading, bounded the long synthetic account list and switched
field layout to container queries. Reference and intentional differences are in
`docs/design/TAX-ASSUMPTIONS-COMPOSITION.md`. This is an evidence editor, not the
mockup's lot-summary view; no full-page pixel-equivalence claim. Real iPad Safari
and additional keyboard/error visual states remain outstanding.

Typecheck plus 12 domain/service/Fate/storage tax tests passed. Live tax law
validation, scenario/sale computation integration and W3 closure remain open.

## W4 public market slice — September 29, 2026

A real public BTC-USD series is connected to the authenticated Investments page.
Gemini supplies trades and five-minute candles; Coinbase provides a coherent
whole-snapshot fallback. Client refresh is 60 seconds, server quote cache 55
seconds, candles five minutes. Offscreen/hidden-tab fetching pauses. No keys or
private account contents were needed. No feed is implicitly mapped to a household
holding or persisted as an investment quote used by a sell rule.

Shared chart composition uses timestamp-based geometry, Koota selection and finite
arrival state, TypeGPU with Glyph/Slug analytic vector coverage, and the shared
demand scheduler. DOM inspection/table/labels preserve source values. Source
changes remount the chart so they cannot animate as a move on one exchange.
Fallback remains SVG and is labeled in runtime diagnostics; it is not GPU proof.

Unit verification: provider precision/OHLC checks, coalescing/caches, full-source
failover/recovery, streamed response bounds; chart geometry and shared scheduler
invariants. Browser verification lives in the existing harness via
`tools/patch-preview/verify-market-data.mjs` (real public data, no private account
fixtures in captures). Live runtime acceptance is recorded after that check.

Still open: server background collection and durable observation provenance,
configurable instruments/provider mapping to saved lots, stock/fund/FX licensing,
quote-to-review jobs, real-device Safari/PWA performance and shared-device GPU
resource profiling. Account linking research is in ACCOUNT-CONNECTIONS.md; no
private provider account has been connected.

## Sale estimate integration follow-through

The existing investments browser journey passed the read-only dated sale estimate:
missing holding-period evidence remains blocked; importing declared synthetic
policy evidence enables exact upward-rounded tax and after-tax proceeds. The
source policy revision and quote/lot provenance accompany the estimate. This is
an estimate only. Manual holding-period evidence editing and statutory tax-rule
validation remain open; synthetic rates in tests are not real legal guidance.

Market runtime evidence: the authenticated browser observed Gemini snapshot
receipts at `2026-09-30T02:57:33.010Z` and `2026-09-30T02:58:33.224Z`.
Both contained 300 five-minute candles. Runtime reported `typegpu-slug`, two
initial canvas draws and 26 total after inspection/arrival; counts stopped after
settlement. Keyboard pin/clear, offscreen sleep, reduced-motion pause, and
1180/820/390 CSS-width views passed without browser errors. A separate public
Coinbase request succeeded with 300 candles under simulated Gemini outage.
Production build passed. Phone screenshot review found a SectionHeading action
wrapper overflow that document-wide overflow assertions missed; the shared
primitive now permits wrapping and the browser harness checks card-level button
bounds. Final captures are in `previews/market-live-*.png`.

The original reported workshop `useMemoCache` crash did not reproduce in a fresh
browser session. The existing in-app tab inspection connection timed out, so do
not claim its original failure's root cause has been established. A separate
market-chart Fast Refresh disposal race was observed and corrected during this
slice; fresh product verification passed afterward.

Next W4 account-linking slice: SimpleFIN is selected. Follow the bounded workflow
in ACCOUNT-CONNECTIONS.md; implement owner-controlled hosted linking, encrypted
server token storage, staged account matching/reconciliation and daily durable
sync. No Plaid/Teller implementation is needed for the initial path. The public
market feed does not satisfy this private-account integration milestone.

### SimpleFIN backend foundation — integration in progress

Transport now validates one-shot Base64 claim URLs, plaintext access responses,
credential origins/Basic-auth fields and bounded response bodies. V2 account
connection IDs are preserved; requests carry explicit <=90-day windows. Exact
amount staging remains unclassified and connection-scoped.

New server-only credential encryption and owner-only connection orchestration
persist a claim marker before the external POST, reject duplicate token claims,
and require relinking after uncertain outcomes. Synthetic service tests verify
that denied identities and invalid encryption keys cannot consume setup tokens.
The credential key loader reads a bounded private file outside the app directory.

Provider connection storage now participates in central migration 13 and the
server runtime. State changes and actor audits commit atomically; an injected
audit failure rolls back the claim. Required next gates: durable daily workflow/request budget, staged
imports and explicit account matching, authenticated HTTP/UI and browser reload
verification. OpenWorkflow SQLite is the operator-preferred candidate to inspect.
No real setup token has been read or claimed; no private account requests made.

SimpleFIN verification follow-up: full suite ran 322 tests, with 321 passing and
one outdated expected migration list. Updated that assertion for migration 13;
both affected paycheck-inbox tests pass. Typecheck and 23 focused storage/service
tests passed. This is backend evidence, not browser linking acceptance.

### Durable workflow review and skill

OpenWorkflow 0.10.1 is pinned. Added shared backend/client/worker factory against
the existing SQLite file (separate library migration tables, concurrency one),
SimpleFIN workflow definition, and enqueue projection before persisted input.
Real SQLite tests verify application schema preservation, a future scheduled run
across close/reopen, no extra input persistence, and sanitized persisted failure.
The repo skill `skills/yacht-durable-workflows/SKILL.md` records API and crash-window
contracts, reviewed against installed source and independently scenario-tested.

Provider sync storage is still isolated (not yet central migration/runtime):
rolling 24-hour reservations, expiring leases, successful logical run receipts
beyond the engine TTL, and completion that can join the financial transaction.
Five tests pass, including two handles to a real file, reopen, exact-expiry stale
worker rejection, budget cap, disconnect, and outer-transaction rollback.
Replaced an agent's misleading in-memory “reopen” test with actual file evidence.

Remaining before enablement: immutable run payload/window conflict receipts,
staging/reconciliation commit, durable dispatch outbox/schedule, migration hookup,
container-start worker lifecycle and restore recovery gates, plus linking UI.
No private token has been used. No production workflow worker is started yet.

### Durable SimpleFIN ingestion — 2026-09-30 integration checkpoint

Migration 14 and the real OpenWorkflow executor are integrated at the storage /
server boundary. The current suite passes 348 tests and TypeScript. New evidence:
source identities include institution conn_id; canonical snapshot receipts and
independent revisions survive restart; exact strings and structured partial errors
remain in SQLite; stale/disconnected workers cannot commit; audit failure rolls
back observations, attempt, checkpoint and schedule; engine re-dispatch recovers
the permanent application receipt without a second GET; unknown read outcomes
consume their attempt and retry with the same request window. Engine records
contain opaque IDs/outcomes only. All provider traffic in these tests is synthetic.

| ID       | Status   | Work                                                                                               | Acceptance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------- | -------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W4-SF-01 | verified | Immutable provider observation staging and fenced atomic receipt/audit/progress boundary           | File-backed correction, overlap, partial, isolation, stale-worker and audit-rollback tests; migration 14                                                                                                                                                                                                                                                                                                                                                                                                              |
| W4-SF-02 | verified | Server executor through actual OpenWorkflow worker and SQLite                                      | Synthetic HTTP transport, encrypted credential loading, permanent business replay, failure budget and privacy tests                                                                                                                                                                                                                                                                                                                                                                                                   |
| W4-SF-03 | active   | Durable dispatch outbox, daily due/coalescing/backoff, container startup/shutdown and restore hold | SQLite/real-worker acknowledgement-loss, missed-day, backoff/reopen, disconnect and restore-hold tests pass. Host production startup before HTTP and SIGTERM verified; recreated Linux volume and encrypted restore now pass. Final production-image freshness and deployment acceptance remain.                                                                                                                                                                                                                      |
| W4-SF-04 | active   | Owner connection UI/HTTP, account mapping, reviewed classification and reconciliation              | Owner-only connection boundary verified. Mapping service, filtered HTTP API and real account picker are wired into the app. Migration16 integrates immutable mapping with atomic audit; write-time freshness fences and receipt-first replay pass tests. Full server suite369 passes. Real browser map/save/reload plus SQLite audit/unchanged balances and loaded reader denial verified against synthetic source fixtures. Responsive/theme acceptance, real provider claim and reviewed ledger import remain open. |

These verified boundaries do not close W4 or prove production linking/scheduling.
No real SimpleFIN setup token has been consumed. UI repair proceeds from an
image-based component rollout audit while the remaining durable integration is
finished; isolated chart polish does not count as the full visual pass.

### Durable dispatcher and production bootstrap checkpoint

Migration 15 adds the durable dispatch outbox and restore gate. Daily missed work
coalesces; bounded retries retain the same permanent business run. The shared
production worker starts before HTTP through `scripts/start-server.mjs`, drains on
SIGTERM, and waits through the persisted 24-hour encrypted-restore hold. Direct
provider reservations and completion also enforce the hold. Host startup was
verified without a preceding page request using an isolated synthetic connection;
missing credentials failed before provider I/O (zero outbound reservations).

The full suite passed 351 tests before the additional direct restore-fence test;
that focused seven-test suite and typecheck subsequently passed. Host capacity
was recovered, and the later provider-review image exported successfully. The
recreated Linux volume and independent encrypted restore now have authenticated
browser evidence; final-artifact freshness and deployment acceptance remain open.

### Connection boundary and Patch verification follow-up

Owner-only SimpleFIN list/claim/disconnect HTTP routes now use one testable
browser boundary: exact origin, media type, streamed size, strict fields and
server-derived household scope. Response metadata is explicitly projected;
authentication, denied role, duplicate token, invalid token and uncertain claim
have distinct sanitized errors. Unknown errors remain generic. Typecheck and six
focused HTTP/service tests pass. UI linking, staged account mapping and real
provider acceptance remain open; no private setup token was used.

Patch's semantic hit area is visually transparent (no border, fill or shadow).
Authenticated browser checks observed head attention after pointer input, a
scheduled blink, reduced-motion attention reset and model removal on dismissal.
The visible synthetic capture is `previews/patch-idle-authenticated.png`.

After user authorization, the unhealthy BuildKit builder/cache was stopped and
deleted. Host free space increased from 8.8 GiB to 51 GiB. Existing app images and
running verification containers were retained. The builder is not running; a
fresh builder and bounded cache policy are needed before further Linux builds.

### Development passkey sign-in

Replaced the one-click fixture login with a `/sign-in` component using the shared
Surface/Stack/Button primitives and SimpleWebAuthn registration/authentication.
The Vite-only middleware requires the synthetic household and HTTPS localhost;
production Access remains unchanged. Browser-bound five-minute challenges are
single-use, verification requires user verification and exact origin/RP ID, and
additional credentials require an authenticated local owner. Public credentials
are persisted outside the repository in a private per-host SQLite file. Dev
sessions use Secure/HttpOnly/SameSite=Strict cookies with a seven-day lifetime;
no production session policy was extended.

An isolated Portless app and virtual authenticator verified actual registration,
logout, authentication and return to Investments. No virtual credential was
registered in the user's main dev household. Main-host status confirms it is
ready for first registration. Physical device/passkey prompt acceptance remains
user-driven. The old `/__local/sign-in` now redirects to the real sign-in page.
Legacy browser scripts that clicked “Open local household” need migration to
fixture-cookie setup or the shared passkey verification flow.

### Mapping integration review

Migration 16 connects immutable provider-account mappings to the application
storage facade. Source currency and observation time are checked against the
canonical staged snapshot, including accounts unchanged since an earlier
snapshot. Mappings require a request ID and expected revision; replay preserves
the original server timestamp. Mapping does not write ledger transactions or
balances. The facade binds the server actor and audit in the same transaction.
Focused mapping/storage/connection tests pass (21); the dedicated audited
rollback/reopen integration test is under review. Source-review API/UI and
explicit ledger reconciliation still need implementation before this slice is
accepted end to end.

### Transaction review preparation — September 30

Explicit refunds are integrated through domain validation, ledger storage and
manual entry selection. They reduce spending without increasing income or
creating paycheck reviews. Migration17 rebuilds the classification constraint
using SQLite's documented sequence, checks references before commit, and restores
foreign-key enforcement on failure. Tests cover upgrade with transfer/paycheck
references, failed-upgrade rollback, durable import/replay and reopen. A real
browser refund save/reload passed; the longer ledger/paycheck journey still needs
its synthetic household setup prerequisite completed before full acceptance.

The read-only staged transaction projection retains omitted source records,
exposes latest immutable revisions and exact amounts, and binds pagination to
source snapshot and mapping revision. Continued pages reject changed review
context. These are storage tests, not a released transaction-review UI. The next
boundary must derive provider financial facts server-side and atomically persist
provenance plus reviewed canonical imports. Full suite:378 passed; typecheck
passed. No provider token or private AI endpoint was used.

### Reviewed provider import integration — September 30

Migration18 registers immutable reviewed-import receipts and provenance with
foreign keys to source observations, mappings, snapshots and ledger sources.
The storage facade wraps the review commit and existing ledger importer in one
write transaction. Explicit approvals reference staged revisions; amounts and
posting facts come from storage. Stale revisions, duplicate revision imports,
and unsupported posted-to-posted corrections fail closed. Pending-to-posted
replacement requires an explicit source reference. Read projection now exposes
whether the exact revision was already imported.

Root verification:391 tests passed and typecheck passed. Added tests force an
error after an actual ledger write to prove rollback of ledger and receipts;
verify pending replacement and duplicate-posted rejection. HTTP/runtime and
connected review UI integration are in progress. This is not browser acceptance
of the provider import workflow. Setup harness repair and full paycheck journey
remain assigned; no private provider or AI endpoint was contacted.

Large-list architecture proposal is preserved in COMPOSABLE-BEHAVIORS.md:
headless virtualization, independent record identity/drafts, temporary DOM
bindings, Koota coordination. No virtualization dependency has been selected by
the user or installed in this slice.

### Connected import browser verification — September 30

The shared provider-mapping journey now covers explicit transaction classification,
real HTTP commit, exact persisted amount/provenance, reload and Refresh. Runs
62118,18206 and35770 completed successfully on the existing isolated HTTPS host.
Root inspected captures from mapping-2aaeba8e at390dark and820light after fixing
an actual title-squeezing defect: ReviewRow now receives a Surface container and
its trailing controls span the available narrow row. A scrollWidth-only check
had missed this visual defect; screenshots remain required. Synthetic previews
cover1180/820/390 and both themes; this is not physical iPad Safari acceptance.
Further transaction401/403 assertions were added after35770 and await rerun.

The setup harness now matches current labels and completed setup through the UI;
the assigned verifier completed the full ledger/paycheck journey afterward.
Pending replacement UI remains in progress using explicit prior-source context.
Fate tuning and navigation/network measurement are parallel bounded Luna tasks,
not a replacement for this provider milestone. Focused lint has no errors but
reports intentional-control-character-regex warnings in three boundary modules.

### Plan feedback and import pagination — September 30

Plan freshness badge now renders relative age from persisted plan.completedAt,
with exact UTC title/accessibility text and minute updates suspended while the
page is hidden. Estimated plans retain the estimate marker. The user's live
614px screenshot confirms the new relative label is visible; dedicated browser
assertion is assigned alongside chart verification.

Root replaced the review UI's accumulating100-row cap (which made later rows
unreachable) with bounded cursor pages and previous/next navigation. Selection
is keyed by record across pages; commits contain only the current page's explicit
approvals. Scope-keyed mounting clears state when household/source context
changes, without effect-driven selection resets. Browser pagination acceptance
beyond100 records remains outstanding.

New feedback is parallel work, not a redirection: Luna allocation renderer lane
owns bidirectional graph/legend inspection and finite shader lighting; Luna
navigation lane owns removing mobile active-tab edge stripe plus pending-import
browser verification; Luna Fate lane owns composed authorized mortgage reads and
prefetch. Root integrates and reviews all three.

### Integration build checkpoint — September 30

Root production build completed successfully (`pnpm build`, terminal60750;
/tmp/yacht-production-build.log), including vinext client/server standalone,
PWA build step and durable worker bundle. This is host compilation evidence,
not a replacement for the outstanding Linux container restart/restore gate.
Provider review now blocks replacing a prior source from another mapped ledger
account. Typecheck passed after that change. Three Luna lanes remain active:
Fate composition, allocation shader/interactions, and browser import/nav checks.

### Linux image and authenticated runtime — September 30

Image yacht-club:provider-review built and exported successfully (terminal81550).
Default guest DNS failed with EAI_AGAIN; recreating only this run's fresh builder
with explicit DNS resolved public pnpm package downloads. Builder config allowed
32GiB cache; root removed that temporary builder after success. Existing app
containers/data were retained.

New production container yacht-persistence-4179 serves through Portless at
https://yacht-club-provider-container.localhost:1355 with a private synthetic
volume and public-JWKS issuer on guest loopback using validated TLS. Clone-only
provider connections are disconnected to prevent provider requests. The existing
mortgage browser journey passed against this Linux runtime (terminal71804):
real account/bill links, statement/terms revisions, mismatch persistence,
stale-link protection, responsive states and read-only controls. Recreation and
encrypted-restore verification of this new image is next; image build time
preceded ongoing chart/Fate/push edits, so this is not final-artifact acceptance.

### September 30 — persistence recovery and push integration

- Production `provider-review` image: recreated volume matched 53 tables/693 rows;
  independent encrypted restore matched all prior rows and added the recovery hold.
  Authenticated recovery browser journey passed for recreated and restored images.
  See BACKUP-RESTORE.md for the bounded evidence and image freshness limitation.
- Push registration migration 19, encrypted credential adapter, authenticated
  `/api/push`, and `/api/push/config` are integrated. VAPID identity is loaded from
  a private mounted file, validated as a matching P-256 key pair, and never generated
  during startup. Only the public key reaches the client. Web Push sender dependency
  pinned with pnpm. Setup controls and delivery receipts are undergoing integration.
- Push is not complete: production workflow dispatch, server review-event producers,
  real OS delivery/click behavior, and iPad installed-PWA acceptance remain gates.
- Root full suite caught four stale migration-version expectations after version19;
  corrected them and reran all four affected test files: 12 passed.

### September 30 — shared-worker push delivery

- Migration 20 registers permanent notification intents and per-device delivery
  receipts. Push delivery is registered in the existing OpenWorkflow runtime and
  dispatched through the existing container tick, with no second cron process.
  The restore hold blocks dispatch and direct receipt claiming.
- Actual SQLite/OpenWorkflow tests prove slot deduplication, sanitized persisted
  output/error records, retry after storage/runtime reopen, and no resend of a
  completed receipt after 25 hours. Sender tests use injected transport; these
  are not proof of external OS delivery.
- Production runtime startup with synthetic mounted encryption/VAPID keys and
  both workflow/application schemas passes, including startup during recovery hold.
- Device controls are available to read-only household members: notification
  preferences are not financial writes. Browser evidence covers authenticated
  unconfigured Setup at 390/820/1180 and read-only Setup. Configured permission,
  real subscription, delivery, click-through and actual iPad PWA gates remain open.
- Fate mortgage requests are composed into one authorized batched request.
  Intent-prefetch lifecycle, freshness and session invalidation are being verified;
  early cache-first behavior required correction before acceptance.

## W3 implementation packets — next bounded work

These are the next three non-overlapping W3 slices. They build on the connected
tax-assumption editor, tax-aware sale context, lot metadata, observed quote/rule
evaluation, and existing investment decision persistence. They remain advisory
and require the W2 authorization and persistence gates.

| ID         | Scope and current entry points                                                                                                                                                                                                                                 | Concrete deliverable                                                                                                                                                                                                                                                 | Acceptance evidence                                                                                                                                                                                                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W3-TAX-01  | Tax coverage and holding-period evidence; `packages/domain/src/sale-tax-estimate.ts`, `packages/server/sale-estimate-context.ts`, `app/components/tax-assumptions-panel.tsx`, and `app/components/sale-estimate-panel.tsx`.                                    | Add the explicit holding-period evidence editor and version-pinned sale-tax evaluation inputs. Preserve blocked states for missing/ambiguous assumptions, basis, quote, profile, or evidence; never embed statutory rates or present legal guidance as verified.     | Domain/service tests cover boundaries, policy/source revision pinning, exact upward rounding, stale evidence, and unsupported profiles. Authenticated owner/read-only browser evidence shows save/revision/reload and a clearly labeled hypothetical estimate or blocked explanation. |
| W3-GOAL-01 | Goal and reserve comparison; exact allocation/pay-period rules in `packages/domain/src/paycheck-review.ts`, goal coverage helper `packages/domain/src/sale-goal-coverage.ts`, and investment decision records.                                                 | Define versioned household goal targets/reserve constraints and a read-only scenario comparison that reports coverage and remaining shortfall without changing plans, balances, lots, or transfers.                                                                  | Pure invariants cover currency, period boundaries, conservation, missing goals, and stale snapshots. Authorized Fate/storage tests prove household and role scope, idempotent reads, and explicit proposed-versus-confirmed labels.                                                   |
| W3-SALE-01 | Reviewable sale proposal composition; `packages/server/sale-estimate-context.ts`, `packages/server/investment-service.ts`, `packages/domain/src/investment-decisions.ts`, `app/components/investments-page.tsx`, and `app/components/sale-estimate-panel.tsx`. | Connect one saved, user-authored sale consideration to lot/quote/rule/tax/goal provenance, showing gross proceeds, tax/after-tax values when eligible, and goal comparisons as a proposal. It must never place an order, mutate holdings, or infer a recommendation. | Owner can save/review/reload a decision; read-only users can inspect but not write. Browser and SQLite evidence preserves source revisions, blocks stale/missing inputs, and distinguishes proposed from confirmed activity.                                                          |

### W3 sale result integration review — September 30

Root inspected `docs/design/10-investment-decisions.png` outcome region and the
agent's workshop capture. Composition contract: named sale outcome reuses Surface,
Text and Status; quantity/gross/fees/tax/net remain compact parallel metrics with
16–24px gaps and card-width reflow to two columns. Hypothetical outcome and missing
evidence are explicit; no reference filler or invented calculation. Exact tax
rounding and excluded loss benefit remain visible. The existing authenticated
sale-estimate form now mounts this composition rather than a second estimate path.
Root corrected a missing-estimate false success state and viewport-based reflow.
Connected browser/persistence acceptance is pending the investment agent's run;
workshop screenshots alone do not close this packet.

### W3 goal policy integration — September 30

Migration 21 stores immutable household goal/reserve snapshots in the existing
SQLite file. Owner authorization, revision fencing, actor-bound replay receipts,
and atomic audit rollback have real SQLite tests. The bounded API rejects unknown
nested fields and preserves separate allocation/reserve sources. Fate now exposes
`/api/goal-policy`; Investments mounts the shared controlled editor behind Goals.
The existing sale estimate computes goal alternatives server-side from the saved
revision and after-tax result; it never accepts client-calculated proceeds.
Alternatives protect reserves first, retain exact remainder and explicit unknowns,
and are separate possible uses of the same proceeds, not additive allocations.

Root integration checks: 444 tests passed before the final UI mount; explicit
Fate nested selection round-trip preserves large exact money and unknowns.
Connected goal editor/alternative browser acceptance remains open. Production
build passed, including standalone, PWA, and durable worker bundles. Physical device push and iPad Safari gates remain open.

The allocation interaction packet is not visually accepted: prior active captures
showed a blue filled area despite changing shader counters. A follow-up shader
change requires synthetic visual verification. Do not use counters alone to close
this visual gate.

### Integration follow-up — September 30

- Goal comparisons now expose exact remaining goal and reserve shortfalls. Unknown
  proceeds remain unknown; already-covered amounts remain zero. Seven focused
  coverage/context tests pass. Full connected comparison acceptance is still open.
- Sale estimate provenance includes the planned sale date; editing a rule revision
  invalidates its mounted estimate. Dates before lot acquisition are blocked with
  a clear correction. Four focused context tests and TypeScript pass.
- GPU readiness now waits for the first successful draw; initialization, draw, and
  device-loss failures retain the SVG fallback and expose bounded diagnostic codes.
  The synthetic workshop surface drew 51 frames after scrolling into view and
  stopped when settled. Root inspected the rendered orange/violet/yellow ribbons;
  pointer/touch rim-light acceptance remains open. Offscreen zero draws were expected
  visibility suspension, not proof of a broken renderer.
- Workshop blanket overflow clipping was removed; fresh responsive browser evidence
  is still required. Mortgage intent-prefetch freshness and expired-session cleanup
  have a separate active fix; cached reads must not renew network freshness.

### Exact comparison and push recovery checks — September 30

Root ran the existing authenticated investment browser journey against the
isolated synthetic host after normalizing the goal evidence through the UI.
The comparison allocated USD 100.00 to reserves, USD 479.46 toward the goal,
USD 0.00 remainder, with USD 9,520.54 still needed for the goal and USD 0.00 for
reserves. Exact rendered amounts, saved policy reload, and reader controls passed.
This run predates generated-comparison persistence and does not verify that new path.

Push enable now validates the public-key format before touching subscriptions,
reuses matching browser subscriptions, and replaces a subscription bound to an
old server key. A registration retry uses a new request identity if browser
subscription credentials changed. Four focused browser-adapter unit tests pass;
these use synthetic APIs and do not prove OS push delivery.

Workshop allocation now wires graph hover/focus/activation into its shared Koota
selection. Root inspected the synthetic pinned GPU capture: selected orange ribbon
stays bright and the other ribbons dim. Agent measured five rendered paths and
light decay to zero. Direct graph hover/touch and local rim visual acceptance are
still open; legend activation alone does not close those gates.

### Generated comparison transaction and HTTP boundary — September 30

Migration 22 is registered. The runtime calculator reuses authorized investment,
tax, and goal services and the existing exact calculation functions. The new
comparison endpoint derives household identity server-side, rejects extra inputs,
retains writer results automatically, and returns transient reader results.
Blocked calculations preserve their specific evidence reason without saving.

Root ran HTTP boundary and actual openStorage integration tests: three passed.
Evidence includes same-request replay after source edits, stale-source rejection,
audit-trigger failure rollback, successful retry, and history after database reopen.
The facade compares full source snapshots in the save transaction. UI integration
is in progress; no browser acceptance is claimed for the new endpoint yet.

### Comparison lifecycle and authorization integration — September 30

Recorded comparisons remain available when a rule no longer produces a current
proposal. The panel filters history by rule/lot, merges saved results with delayed
history responses, exposes a history retry, and cancels calculations when source
inputs change. Browser acceptance of this revised endpoint remains open.

Comparison services recheck authorization after calculation before disclosure or
retention; HTTP responses preserve 403 for downstream investment/tax/goal access
failures. Revocation regression and focused comparison/storage/push tests passed
(10 tests). Full typecheck and production build passed, including PWA, standalone,
and durable worker outputs. The build emitted vinext dynamic-import warnings.
Application-to-SQLite exact-result integration and native installed-PWA/push
verification remain in progress; these checks do not close those gates.

### Exact persisted calculation and workshop verification — September 30

The in-process HTTP/application integration now uses actual authorized investment,
tax and goal services plus SQLite. Synthetic owner calculation produced USD 20.00
gross, USD 10.00 basis, USD 1.50 estimated tax and USD 18.50 after-tax goal
allocation. GET returned the retained result; replay returned the same snapshot;
reader calculation created no record and nonmembers were denied. Root ran the
integration successfully. This is not browser acceptance of the household flow.

Live synthetic workshop inspection at 820×1180 found and fixed Replay failing to
restart its CSS animation. Two repeated clicks each produced a running reveal
and settled successfully. The inspected light-mode screenshot is
[workshop-replay-820.png](previews/workshop-replay-820.png). The unauthenticated
session endpoint returned expected 401; no private cookies or records were used.
Native iPad Safari shell evidence is in [iPad notes](previews/ipad-pwa-evidence.md);
home-screen installation and push still require verification.

### Production bootstrap regression — September 30

A real `pnpm start` launch failed despite the earlier successful build: bundled
web-push CommonJS code required Node `crypto` from the ESM durable-worker bundle.
The worker build now supplies Node's native createRequire in its output banner.
A build-time artifact import smoke check prevents this class of startup regression;
Docker copies that check into its build stage. The rebuilt worker imports and the
production entrypoint starts through Portless at the isolated `yacht-pwa-shell`
host. Background workflows are explicitly disabled for this credential-free
static-shell check; this is not evidence of production job execution.

Full suite before the subsequent advisory-validation slice: 461/461 tests passed.
SaleEstimatePanel now uses a keyed inner composition for source identity changes,
with abort cleanup on unmount; touched-file lint is clean without effect warning
suppression. New broker/advisory validation is under review, not accepted yet.

### Advisory parameter validation — September 30

Pure domain quantity availability now subtracts advisory reservations and imported
open sells with exact bigint scale conversion; unknown external-order coverage
remains unavailable. The advisory capability validator checks sourced field
coverage, scope, increments, prices and fractional support. Root review added
fail-closed checks for negative/zero values, bounded scales, currency mismatch,
missing prices, malformed evidence and unmodeled trailing parameters. Four
validator tests pass. Success is only `capability-valid`, not review-ready;
quote freshness, tax, deadline and persisted reservations remain separate gates.
No real broker capability profile or execution path is enabled. Gemini official
source research is recorded in GEMINI-ORDER-CAPABILITIES.md for later review.

The worker artifact smoke check now also starts and stops the real durable runtime
against a disposable empty SQLite database, verifies application and workflow
tables coexist, and verifies that no runs were enqueued. This passed with the
built artifact and no credentials or external jobs. It supplements, rather than
replaces, the pending container scheduler and restore acceptance.

### PWA registration diagnosis and explicit updates — September 30

The earlier 20-second production registration timeout did not establish missing
registration. A fresh credential-free browser with a bounded 45-second event wait
observed automatic `registered` and `update-found` events and one registration.
Manual registration also succeeds; no certificate bypass was added. The isolated
shell's unconfigured household API returns expected 503. Controlled offline
navigation remains pending the shared PWA journey; startup latency remains open.

A typed waiting-worker activation helper and exact same-origin window message
handler now support explicit updates without automatic reload. Root verified
message/source rejection, waiting-worker targeting, cancellation and listener
cleanup on post failure. Two focused tests and typecheck pass. Setup's visible
update control is being integrated and has not yet passed browser acceptance.

The credential-free production PWA journey now passes automatic registration,
activation, controller ownership, public cache allowlist and real offline
navigation. This establishes the static offline shell on desktop Chromium only;
it does not verify encrypted financial snapshots, installed iOS/Android behavior,
or push delivery. The Setup update control still needs lifecycle cleanup and
browser acceptance before its update flow is accepted.

### Rebuilt PWA verification and encrypted offline start — September 30

The rebuilt production shell passed the shared credential-free PWA journey again
(exit 0), including offline navigation; its expected unconfigured session 503s
and offline prefetch failure were observed. This does not accept the signed-in
Setup update UI. Update controls additionally hide an update consumed by another
client, and touched lint/typecheck pass.

The offline envelope and strict plan projection are being implemented as separate
layers. Root review is correcting timestamp/key policies and ensuring legitimate
negative remaining balances survive projection. Neither is connected to device
storage or claimed as usable offline financial access yet. Synthetic sign-in
browser acceptance is awaiting the explicit approval requested after the earlier
automatic-review rejection; independent work continues.

### Encrypted envelope boundary — September 30

Root reviewed the browser AES-GCM envelope and added a ciphertext-only structural
validator for the IndexedDB boundary. Authenticated context includes the independent
household/device binding, snapshot/revision, source instant and expiry. The active
key must be a non-exportable AES-256-GCM key with exactly encrypt/decrypt usages.
Strict shared instant validation rejects missing zones, rolled calendar dates and
out-of-range time fields. Tests also alter both stored and expected metadata and
confirm AEAD authentication still rejects the change. Five focused crypto tests
and typecheck pass. IndexedDB integration, enrollment/unlock UI, signed-in snapshot
issuance, lock lifecycle and real-device acceptance remain open.

### Offline projection and key enrollment review — September 30

The strict plan projection now preserves signed remaining balances and rejects
mixed currencies, reversed dates, malformed UTF-8 and unexpected nested fields.
The key enrollment primitive derives a wrapping key from exactly 32 bytes of
PRF/recovery material, generates fresh salt/nonce, and returns a non-exportable
operational key. Root review required copying caller-owned wrapped records before
async work and removing untracked temporary secret copies. Envelope encryption
also clears its owned plaintext buffer after Web Crypto completes. The combined
repository test suite passed 480 tests; typecheck and diff whitespace checks
passed at this checkpoint. Storage reload and session cancellation work is still
under review, and authenticated enrollment/offline rendering plus real-device
acceptance remain incomplete. These checks do not establish a shipped offline UI.

### Offline session and cross-tab locking — September 30

A memory-only plan session now fences asynchronous unlocks by generation,
rechecks expiry on display reads, returns defensive copies, and clears decrypted
byte buffers even when unlock is superseded. The operational key stays local to
the unlock operation rather than being retained unnecessarily. A separate bounded
BroadcastChannel adapter sends only an exact versioned lock/binding signal;
receiving a lock never echoes or transfers keys/data, and transport failure does
not prevent local locking. Four session tests and one lock-channel test pass,
along with touched lint and typecheck. These are integration primitives; product
logout/inactivity hooks and UI wiring remain open.

The agent's credential-free IndexedDB journey proved an encrypted record survives
reload, scoped access, duplicate rejection, deletion, and raw encrypted storage.
Root subsequently tightened corrupt-record validation and fixed the string-key
range boundary; the same harness is being extended to cover those regressions.
The authorized snapshot issuance service is the next connecting layer, with
server-side permission rechecks and a bounded display lifetime.

### Signed offline authorization — September 30

The shared offline authorization adapter signs a domain-separated canonical plan
and envelope context with ECDSA P-256/SHA-256. Verification takes an independently
trusted public key and expected context, rejects metadata/plan/key-ID tampering,
and enforces a maximum 24-hour lifetime. The server binding adapter uses keyed
HMAC-SHA-256 over actor, household, role and device; only its opaque digest leaves
that boundary. Three focused signature/binding tests pass. The snapshot service
and signed-bundle session integration are under review; private key configuration,
HTTP wiring, enrollment and product-device acceptance are still required.

The expanded credential-free IndexedDB browser harness also passes Unicode
snapshot-key listing and rejection of corrupt stored formats, in addition to
reload persistence and deletion. This is storage evidence, not acceptance of the
yet-unconnected offline product flow.

### Offline issuance API wired — September 30

The runtime now lazily loads persistent offline signing configuration from an
explicit private file; absent configuration disables this capability without
inventing keys. POST `/api/offline/snapshot` uses the bounded same-origin handler,
server household scope, current membership checks and signed allowlisted plan.
GET `/api/offline/key` returns only public verification metadata after household
authorization. Both use no-store responses. The signed-bundle session rejects
unsigned legacy projections and verifies signatures after decryption before
publishing a view. Twenty-nine focused offline crypto/service/HTTP tests and
workspace typecheck pass. The real SQLite composition test and key-provisioning
CLI are in progress; no browser enrollment or offline display claim is made.

### Persisted-plan offline round trip — September 30

A real temporary SQLite integration now completes setup, issues a signed snapshot
through the HTTP handler, encrypts the signed bundle and unlocks it through the
signature-verifying session. Owner and read-only users succeed; a nonmember is
rejected. The explicit key-generation CLI uses exclusive owner-only file creation
and rejects repository destinations through symlinked parents; it never runs at
startup or prints key material. The full suite passes 505 tests at this checkpoint.
Device enrollment persistence/controller work continues before UI integration.

### Offline UI and production shell — September 30

Setup now includes recovery-key enrollment controls, backed by encrypted IndexedDB
device records and signed snapshot verification. The independent offline React
entry is bundled and precached with its CSS; the strict production browser check
(`YACHT_PWA_PRODUCTION=1`, shell-only synthetic context) passed offline navigation
and verified the actual Offline plan controls render with networking disabled.
This proves the cached application shell, not authenticated enrollment or native
device acceptance. No private fixture was used.

The adapter now rejects stale initialization completions after lock/unmount and
replaces its scoped cross-tab lock channel when the household binding changes.
Workspace typecheck passes. Recovery-key browser interactions and enrollment
commit/cancellation review are in progress; passkey PRF enrollment, real iOS and
Android push, and signed-in setup acceptance remain open.

The commit/cancellation review found and fixed an enrollment race: a completed
IndexedDB write can no longer be reported as rolled back when a lock arrives
during commit. A real-crypto regression verifies that the session stays locked
and the committed snapshot remains recoverable. Confirmed deletion also cleans
up its matching pointer after cancellation. The offline bundle rebuild passes;
the expanded browser journey is being corrected to use runtime-relative signed
grant timestamps rather than a fixed fixture instant.

The expanded credential-free browser check now passes: real signed/encrypted
synthetic records unlock through the public offline controls, wrong recovery
material is rejected, exact amounts render, cross-tab locking removes decrypted
amounts, reload stays locked, and deletion removes the device pointer. The shared
browser harness explicitly supports one context with multiple tabs; the receiver
is asserted unlocked immediately before the other tab sends its lock. This does
not stand in for signed-in enrollment or native PWA acceptance.

Passkey PRF work now includes a browser-local encryption credential adapter and
authenticated RP/credential/salt metadata in wrapped keys. Sixteen focused
wrapping/session/controller/SQLite tests pass, including metadata tampering and
defensive copies. Passkey UI integration and actual authenticator verification
remain in progress; the tests using supplied PRF bytes are not hardware evidence.

The local PRF adapter now also passes real Chromium WebAuthn ceremonies with a
disposable virtual authenticator: creation followed by pinned unlock yields the
same 32-byte material. The UI uses that adapter for passkey setup/unlock, keeps
recovery setup explicit, and shares the durable enrollment commit path. PRF
material never goes to the server and is cleared on cancellation. The offline
entry rebuild, typecheck, touched lint and the full 519-test suite pass. Actual
passkey-button browser acceptance and native authenticators remain separate gates.

The actual public offline UI now passes both recovery and passkey journeys with
independently signed synthetic data: exact amount rendering, locked reload,
unlock after reload, and deletion. Recovery coverage retains wrong-key rejection
and two-tab UI locking. PRF uses Chromium's target-scoped virtual authenticator;
its cross-tab receive check sends the bounded lock message from the second page,
not a pretend second-device credential. The shared test logs both method results.
Phone dark and tablet light captures were inspected. They expose a remaining
craft issue: raw ISO metadata and uncomposed unlocked amounts. A bounded UI pass
is addressing those before visual acceptance. Native devices and authorized
setup enrollment remain open.

Offline visual follow-through now reuses `SavedPlanSummary`, formats semantic
timestamps with the local timezone, and distinguishes source date from save
time. Updated phone dark and tablet light captures were inspected after rebuild.
Both browser journeys pass automatic expiry, clear displayed amounts, and delete
expired records. A browser-only Intl option error found during this pass was
corrected before acceptance; these are synthetic desktop-browser captures, not
native iPad/phone proof.

Push delivery now rechecks current review/device state after provider completion
or transport failure, preserving lease fencing and suppressing stale retries.
SQLite integration tests complete the review during each outcome and verify no
success/retry receipt. An already accepted OS delivery cannot be retracted.

The full production build was rerun after the passkey, expiry, summary and push
changes. It passed the standalone/PWA bundles and shared-SQLite worker startup
check. The owned credential-free Portless production server was restarted with
outbound workflows disabled, and the strict production PWA browser check again
passed cached offline navigation and React controls with networking disabled.
Expected unconfigured-session 503s are not authenticated-product acceptance.

Backup/restore validation now rejects missing durable/push tables implied by
applied migrations and partial initialized OpenWorkflow schemas. Six focused
backup tests pass. The compatibility regression builds a genuine version-1
database, restores it, migrates it to the current application schema, and proves
the outbound recovery hold survives. No shared container images or volumes were
changed; current-image container restore acceptance remains distinct.

The central session provider now sends the existing scoped offline lock signal
on explicit 401/403 or an established household/role change. It ignores stale
responses and does not broadcast for network failure/503. The helper carries
only the validated opaque device binding; unavailable storage/channel cannot
interrupt session clearing. Three focused helper tests pass and are included
in the standard data-test glob. The synthetic browser journey proves a 503 poll
leaves each recovery/PRF snapshot unlocked and a 403 locks it and removes amounts.
This is observed authorization-loss handling, not a product logout flow or
instant revocation while disconnected.

### Scoped agent access implementation packet

W5 now has migration-23 SQLite grants with atomic audits, immutable revocation,
strict timestamps, and replay conflict handling. The reusable authorization
policy is integrated with the production Access verifier in the new scoped
`POST /api/agent/plan` read route. It checks identity, membership, and the grant
before reading and again before returning bounded deterministic facts. Grant
IDs are references, never credentials; caller-supplied household fields are
rejected. See [agent access](AGENT-ACCESS.md).

Four real-SQLite service tests cover authorized facts, denied scopes, revocation
during reads, and mutation of caller input during authentication. HTTP tests
cover bounded exact inputs, server-owned household scope, cookie-only rejection,
and sanitized errors. Independent read-only review found no concrete bypass.
The full suite passed 538 tests before the final strict calendar-date regression;
the five grant tests and typecheck passed after that addition. Grant management,
MCP transport, approved writes, and deployed Access journeys remain required;
this does not close W5. No agent may execute trades or transfers.

Owner grant management is now wired into runtime and `POST /api/agent/grants`.
Ownership and target membership are checked inside the SQLite write transaction;
read-only targets cannot receive write capabilities. Same-input retries preserve
existing grants (including revoked state), and repeated revoke preserves its
original timestamp/audit. Browser requests require same-origin JSON and reject
client-supplied household/actor fields. Three real-SQLite service tests and three
HTTP boundary tests pass; the full suite now passes 545 tests. Typecheck and
focused Oxlint/Oxfmt pass. No deployed/browser grant-management acceptance is
claimed: the settings composition remains to be designed and connected.

Next UI packet: create an agent-settings image reference, then compose a typed
`packages/ui/agent-grants.tsx` with existing FieldGroup/ReviewRow/DecisionActions
and a connected `app/components/agent-grants-settings.tsx` in `/setup`. Reference
the accounts/activity mockup and paired iPad direction. Include owner/non-owner,
empty, creating, conflict, expiry, revoked, and failed-request states. Verify real
create/reload/revoke persistence once the authorized synthetic browser fixture
can be used; unit tests do not close that gate.

The agent settings composition is implemented and connected under `/setup`.
Reference/prompt/measurements live in `docs/design/agent-settings-contract.md` and
`24-approved-agents.png` (LFS). The pure UI composes existing fields, rows, status,
actions, and the real calendar. The connected wrapper aborts abandoned reads,
clears denied records, and preserves creation IDs across retries; no grant data
is persisted in browser storage. The data client validates bounded responses.

`verify-agent-grants.mjs` uses the shared browser harness with intercepted,
independent synthetic API responses and no credentials. It verifies failed-create
retry identity, successful creation, revoke state, and viewport fit at 390/820/1440
in both themes. Root inspected phone light and desktop dark captures against the
reference, correcting cramped rows, unnecessary nested panels, and native
fieldset borders. Captures are `previews/agents-{light,dark}-{width}.png`.
Eleven focused client/service/HTTP tests, typecheck, and focused lint pass.
These are connected-component checks, not signed-in SQLite browser persistence
or real iPad acceptance. Those gates, MCP authentication, and scoped writes remain.

### Grant-bound credentials

The production agent read route now requires a separate opaque bearer credential,
not a human Access session token. Migration 24 stores only SHA-256 digests of
256-bit random tokens. Authentication binds each token to one exact grant,
agent, household, and principal; matching principal identity alone cannot select
a different grant. The service rechecks the credential and current grant policy
after the read. Owner issuance uses the same-origin
`POST /api/agent/credentials` boundary, transaction-local ownership checks, and
atomic credential/audit persistence. Raw tokens appear only in the one-time
no-store issuance response, never database/audit rows. Issuance is not auto-retried.
Credential handoff UI, individual credential revoke controls, and MCP transport
remain pending. The outer Cloudflare Access gate remains independent.

Credential storage/security/HTTP tests and real-SQLite issuance-to-read tests
pass, including audit rollback and denied membership/grant states. The integrated
suite passes 561 tests; typecheck and focused Oxlint pass. No live credentials
were issued, no inference endpoint contacted, and no deployed Access acceptance
is claimed by these isolated tests.

The settings token handoff is now connected: explicit issuance, masked input,
copy, dismissal, and individual token revoke. The secret exists only in component
memory and clears after two minutes, on hide/pagehide, or dismissal; issuance
is never automatically retried. Root review caught and repaired issuance being
lost during revoke-handler integration; a regression now tests both operations
and the full issuance DTO. Real-SQLite individual revoke denies the token and
preserves one audit on retry. The suite passes 569 tests and typecheck/lint pass.
The shared synthetic browser journey verifies masked type, no local/session
storage token, dismissal, individual revoke, timeout, pagehide clearing, and
responsive compositions. Root inspected the masked phone handoff capture.
Actual signed-in persistence, clipboard/device acceptance, credential inventory,
MCP transport, and OAuth remain open.

### MCP read transport — September 30, 2026

Added `/api/mcp` using official MCP server SDK 2.2.0 and Zod 4.6.5,
stateless fetch handling, strict `read_saved_plan` input, grant-bound bearer
credentials, host/Origin validation, and bounded private responses. The runtime
checks configured household, membership and grant before protocol access;
plan reads recheck credential and grant before returning facts. Runtime shutdown
awaits MCP closure before closing SQLite.

Evidence: actual SDK transport tests and a temporary SQLite runtime integration
prove saved-plan provenance, immediate credential revocation, and cross-household
denial. Full suite **575/575**, TypeScript, focused Oxlint, and production build
passed (`/tmp/yacht-mcp-tests.log`, `/tmp/yacht-mcp-build.log`). The build also
started/stopped the emitted durable worker with its temporary SQLite file.

These are in-process protocol/persistence checks and a bundle check, not deployed
MCP client acceptance. ChatGPT OAuth discovery/consent/PKCE, scoped writes,
credential inventory, Access deployment acceptance, and native device PWA/push
verification remain open. No private inference endpoint was contacted.

### Agent credential inventory — September 30, 2026

Owner settings now exposes paginated metadata-only token inventory within each
agent row, allowing individual revocation after the one-time handoff disappears.
SQLite list queries resolve grant and cursor within the household, select no
secret/digest, and return up to 100 records. The service checks owner membership
in the read transaction; HTTP/client schemas reject extra fields and invalid
pagination. UI reuses existing rows, timestamps and confirmation controls,
aborts stale requests, and clears inventory on permission loss or pagehide.

Full suite **582/582**, typecheck, focused lint and formatting passed
(`/tmp/yacht-inventory-tests.log`). Synthetic connected-browser checks cover
pagination and revoke-after-dismissal; phone imagery was inspected against the
agent-settings reference. These intercepted UI checks remain distinct from real
signed-in deployed persistence acceptance; the latter and ChatGPT OAuth remain
open. No private credentials, account data, or inference endpoint were used.

### Built MCP HTTPS acceptance — September 30, 2026

The current production build passed and ran through Portless at
`https://yacht-mcp-proof.localhost:1355` with a newly generated synthetic database.
`scripts/testing/verify-mcp-app.ts` verified the actual `/api/mcp` route: protocol
initialization, tool discovery, saved amount and provenance, strict invalid tool
arguments, no-store responses, and immediate HTTP 401 after persisted credential
revocation. No mocked HTTP responses were used. The owned server was stopped
when verification finished. This closes the local built-route acceptance gap,
not Linux container, Cloudflare Access, owner UI, or ChatGPT OAuth acceptance.

Next scoped-write integration must reuse existing revision/receipt stores, but
must add synchronous current credential/grant/membership checks inside the commit
transaction. Goal-policy storage already supplies request receipts and revision
conflicts; its current human service authorizes before the transaction, and its
actor role is trusted, so it must not be treated as an agent commit-time guard.

### Scoped goal-policy API — September 30, 2026

Added `/api/agent/goal-policy` for authorized reads and owner-backed `budget:write`
saves through existing goal-policy revision/request receipts. A shared synchronous
agent guard checks credential, grant binding, expiry, role and capability inside
the same transaction as persistence and audit. Migration 25 persists agent, grant,
and credential provenance. Retry hashes bind to principal/agent/grant, allowing
same-grant credential rotation without letting a different grant reuse a receipt.
The human goal-policy save also rechecks owner membership at commit and snapshots
its request before asynchronous authentication.

Verification: **601/601** tests, application typecheck, explicit smoke-script
typecheck, focused lint, and production build passed. Actual built HTTPS tests
used fresh disposable SQLite fixtures and proved read-only denial, save/readback,
replay, changed-payload conflict, revoked-write denial, one audit with exact
provenance, and no new revision after denial. Tests also prove rollback on audit
failure and commit-boundary revocation/downgrade. Owned server and fixture secrets
were removed after verification. Logs: `/tmp/yacht-agent-write-tests.log`,
`/tmp/yacht-agent-write-build.log`.

MCP remains read-only; mutation tool contracts, import/projection adapters,
ChatGPT OAuth, deployed Access/native devices, and the full production milestone
remain outstanding. This API cannot trade or transfer funds.

### MCP goal-policy tools — September 30, 2026

Registered strict `read_goal_policy` and grant-dependent `save_goal_policy`
tools on the official SDK transport. Read-only discovery omits the save tool;
guessing its name is rejected before the callback. Owner-backed read/budget-write
grants can save using the existing synchronous commit guard, receipt/revision
checks and attributed audit. Schemas use exact objects, bounded arrays, canonical
minor-unit strings and required revision/request ID. Conflict/denial responses
are sanitized; interrupted responses do not imply a committed write rolled back.

Evidence: **602/602** tests, typecheck, focused lint, production build, and actual
HTTPS built-route verification. The fresh synthetic fixture exercised both HTTP
and MCP policy saves, read-only tool discovery and denial, revision 2 readback,
replay, conflict, two precisely attributed audits, and revocation. The owned
server and temporary credential/database fixtures were removed. Reusable proof:
`scripts/testing/verify-mcp-app.ts`; logs `/tmp/yacht-mcp-policy-tests.log` and
`/tmp/yacht-mcp-policy-build.log`.

ChatGPT OAuth, import/projection adapters, deployed perimeter acceptance and
remaining device/product gates stay open; no inference endpoint was contacted.

### Scoped staged-provider agent imports — September 30, 2026

Added `/api/agent/provider-transactions` for owner-backed `read` staging lists and
`import:write` commits. Strict bounded inputs select immutable observations and
explicit classifications; amounts come from staging. Authorization runs inside
the SQLite transaction with mapping/revision fences, permanent receipts and
principal/agent/grant/credential audit provenance. Same-grant credential rotation
preserves retries; changed payloads and stale evidence conflict.

Evidence: production build and worker startup passed; 610/610 tests passed,
application and explicit smoke-script typechecks passed, focused lint passed.
Actual built HTTPS verification with a disposable synthetic fixture proved
read-only denial, list/commit/readback, unchanged replay, changed-payload conflict,
exactly one ledger source/provenance/audit, and existing policy/MCP revocation
checks. Strengthened the verifier to require the actual persisted source ID.
The owned server was stopped and the marked synthetic credential fixture removed.
Logs: `/tmp/yacht-agent-import-build.log`,
`/tmp/yacht-agent-import-tests-final.log`.

Fixed randomized test-key width in VAPID and production-worker fixtures; added
a deterministic leading-zero scalar test while keeping the loader strict.
The final fixture-only adjustment passed all three affected tests.

This closes the staged-record HTTP adapter only. External observation ingestion,
MCP import tools, scoped projections, ChatGPT OAuth, real-device PWA/push and
container/perimeter acceptance remain open. No private inference was contacted.

### MCP staged-provider imports — September 30, 2026

Connected `list_staged_transactions` and `import_staged_transactions` to the
existing scoped service. Owner-backed read grants can inspect bounded staging;
owner-backed import grants can commit explicit classifications. Strict schemas
exclude identity and amount overrides. Authorized reads retain full transaction
evidence. Reads/writes reauthorize at the service transaction; HTTP and MCP share
permanent receipts. A post-commit disconnect does not turn success into a
cancelled result.

Evidence: **612/612** tests, application and explicit smoke-script typechecks,
focused lint, production build and worker startup. Two new SQLite runtime tests
cover tool visibility/guessed-name denial, complete staged DTOs, commit/replay/
conflict, forged fields, exact provenance/audit, and revoked grant/credential.
Actual built HTTPS proof used MCP for the initial import, HTTP and MCP for replay,
and both transports for conflict/revocation checks; exactly one source,
provenance record and audit persisted. The owned server and marked synthetic
fixture were removed. Logs: `/tmp/yacht-mcp-import-tests.log` and
`/tmp/yacht-mcp-import-build.log`.

External-observation ingestion, projections, OAuth connection flow, native
PWA/push acceptance and broader production requirements remain open. No provider
or private inference endpoint was contacted.

### Scoped external ledger ingestion — September 30, 2026

Added `POST /api/agent/ledger-import` for explicitly normalized local-agent/export
records, using existing immutable ledger reconciliation. Current owner/editor
membership plus `import:write` is checked within the commit transaction. Exact
input excludes household/actor overrides, requires stable request/source IDs,
explicit classifications and mapped existing accounts, and bounds payloads.
Receipt canonicalization now binds agent/grant while preserving legacy human
receipts and allowing same-grant credential rotation. Shared audit writes reject
incomplete agent provenance before insertion; credential creation rolls back.

Evidence: **621/621** tests, typechecks, focused lint/format, production build and
worker startup passed. Tests cover same-principal different-grant conflict,
rotation replay, commit-boundary revocation/downgrade, forged scope rejection,
SQLite reopen receipt replay and one paycheck review. Actual built HTTPS proof
imported a synthetic posted paycheck, replayed it, rejected changed payload and
revoked/read-only tokens, and verified persisted amount, one review and exact
agent audit metadata. Prior MCP and provider import checks remained green.
Owned server and marked synthetic fixture were removed. Logs:
`/tmp/yacht-agent-ledger-tests.log`, `/tmp/yacht-agent-ledger-build.log`.

This accepts already normalized, explicitly classified records; it does not
scrape providers or classify unknown merchant data. Direct normalized-import MCP
tool, richer raw-observation adapters, projections, OAuth, native PWA/push and
remaining production gates stay open. No private endpoint was contacted.

### Connected agent settings acceptance — September 30, 2026

Inspected the actual setup route against `docs/design/24-approved-agents.png` and
the agent composition contract. Fixed touching device/settings sections with
existing `Stack gap="xl"` and the stretched Add agent action with `Cluster`.
Phone and tablet inspection confirms distinct 24px section spacing, readable
wrapping metadata and content-sized action. No new component framework or theme
behavior introduced.

Added a concise real connected journey using the shared harness:
`tools/patch-preview/verify-agent-grants-persistence.mjs`. A fresh synthetic
Access issuer + production build passed create/reload, masked token handoff/no
browser-storage secret, dismiss/reload/inventory, token and grant revocation,
and exact SQLite/audit checks. Paired light/dark 390/820/1440 captures are saved
as `agents-persistence-*`; root directly inspected light phone and dark tablet.
Typecheck, focused lint, production build/worker startup and launcher syntax
passed. Synthetic offline-key unavailability is explicitly scoped in the harness,
not counted as offline acceptance. Native devices and deployed Access remain open.

The shared authenticated launcher now supports production mode and bounded
readiness checks. First attempts encountered the existing vinext dev lock and a
Portless allocated-port collision; terminal failures were verified before retry.
The successful isolated app and issuer were stopped after verification and their
fresh synthetic fixture was removed by launcher cleanup.

### Saved paycheck plan handoff — 2026-09-30

The connected `/plan` page now selects the completed paycheck allocation for
today in the household timezone and the active setup revision. The latest
applicable period replaces the setup values in the existing hero, allocation
chart and commitments; no duplicate historical card is added. Past/future or
revision-mismatched reviews do not become the current allocation. The setup
snapshot remains unchanged as the fallback.

Actual production HTTPS browser acceptance passed using independent synthetic
data: scoped paycheck import/replay, review configuration, Save plan, review
reload, exact `/plan` amounts and reload, plus read-only access. The shared ledger
journey now covers this handoff. A real runtime adapter omission was caught by
that journey and fixed; the storage read is required by the setup service type.
Phone-dark and tablet-light captures were directly inspected after finite reveal
and amount animations settled (`paycheck-plan-{390,820,1180}.png`). This checks
the existing component composition, not full pixel equivalence to the onboarding
mockup. The preserved visual hierarchy is hero -> allocation -> commitments;
responsive columns stack at tablet widths. Native device acceptance is pending.

Repeated no-transfer/no-order UI disclaimers and canned help were removed; use
Save plan / Plan saved. Patch/agent facts now derive amounts, savings, commitment
dates and next payday from the same current allocation. This is covered by focused
fact tests; a deployed assistant session is not claimed.

Remaining in this area: incorporate post-save reconciled spending and overlapping
household income streams into a domain-backed available-to-spend view; the saved
paycheck allocation is not that rolling balance. Keep that production gap open.

### Pay-period activity and payment assignments — 2026-09-30

Migration 26 adds revisioned source-to-commitment splits and permanent request
receipts. The pure calculation consumes posted purchases/refunds once and
excludes transfers, repayments, pending and superseded activity. Assigned bill
payments consume their existing reserve; excess uses flexible funds. Refunds
restore reserve coverage before flexible spending. Exact conservation, signed
split bounds, dates/timezones, retry/conflict and audit rollback are tested.

A reusable PaymentAssignment composition connects React Aria SelectField,
MoneyField and layout primitives to the authorized Fate mutation on Reviews.
Plan uses the derived available amount, remaining reserves, chart and commitment
rows. Patch facts use the same current activity when available. Overlapping
periods and mixed currencies do not silently produce a combined spending figure.

Actual production HTTPS browser evidence (fresh synthetic household): assignment
save/reload yielded USD 1,244.69 available and USD 607.50 reserved; a later USD20
purchase yielded USD1,224.69 with reserves unchanged; clearing the USD42.50
assignment yielded USD1,182.19 after reload. Read-only assignment controls were
absent. Phone-dark and tablet-light editor captures were inspected. The shared
ledger journey carries these checks; no separate duplicate suite was added.
636 tests, typecheck and production build passed during this slice. Native
device testing is still pending.

Remaining gates: automatic authorized refresh on already-open pages, combined
multiple-income periods/carry-forward, foreign-currency conversion policy, and
continued visual consolidation of the saved-review and current-activity views.
The current UI recalculates on reads/navigation; it does not yet subscribe to
external imports while a route remains open.

### Plan convergence integration dependency — September 30

The board05 convergence composition remains required. Current Plan reads only
setup/paycheck/activity. Existing mortgage evidence and deterministic schedules
live in mortgage-service/mortgage-client; lot valuations and approved tax inputs
live in investment-client and tax-assumptions-client. A connected chart must use
an authorized composite snapshot with source revisions, currencies, valuation
freshness, selected eligible lots and explicit scenario assumptions. Never derive
extra-principal or asset growth from the visible paycheck ribbons. Next domain
step is selected-lot after-tax proceeds aggregation, composing existing lot-sale
economics and sale-tax estimates without inventing fees, tax rates or loss credits.
Then add persisted scenario selection/assumptions, server-owned composite reads,
and the real convergence chart. A blocked-only panel is not acceptance of this
feature, and current-value coverage is not a forecast crossover date.

### Saved convergence scenario foundations — September 30

Added `mortgage-asset-scenario-input.ts`: bounded explicit request contract for
scenario revisions, pinned mortgage evidence, lot/quote/tax references, fees and
dated contributions. Added `asset-contribution-scenario.ts`: exact contribution-only
asset path with daily netting, provenance, date/horizon checks and no inferred
returns. Eight focused domain tests pass.

SQLite migration 28 now persists append-only scenario revisions and permanent
actor-bound request receipts. The authorized service, runtime adapter, Fate client
and `/api/mortgage-asset-scenarios` save/read boundary are connected. Owner/editor
can save; read-only members can read; missing membership and invalid authentication
are denied separately. Thirty-nine focused service/runtime/storage checks and
TypeScript pass, including reopen, replay, stale revision and migration upgrades.
Additional review added real foreign-household lot/quote rejection and audit-failure
rollback coverage. The runtime now rechecks owner/editor membership inside the
SQLite write transaction to close the authorization-to-write race. The 10 focused
scenario/runtime tests and typecheck pass after that change; a dedicated concurrent
revocation regression remains to add. Browser integration evidence follows below.

The calculation layer now resolves explicitly pinned lot metadata (adjusted basis
and holding-period evidence), quote, fees and tax assumptions. Missing legacy
metadata pins normalize to unknown; they never select the latest revision. The
contribution-only projection joins scenario endpoints, payment dates and explicit
contribution dates with stepwise debt balances, exact principal conservation and
zero debt after payoff. Missing opening coverage remains unknown.

`mortgage-asset-scenario-application.ts` composes authorized scenario, mortgage,
investment and tax services. The runtime and Fate query
`mortgageAssetScenarioProjection` expose its evaluation through the existing
scenario endpoint. Changed mortgage evidence and invalid contribution/horizon
paths return unavailable outcomes; evaluation does not mutate the live plan.
Current tax/metadata books must still contain the exact pin; historical revisions
are not silently substituted. No return forecast or uncertainty band is inferred.

Five application tests (including the actual Fate handler), three after-tax context
tests, five projection tests, five input tests and four SQLite scenario tests pass.
The evaluation exposes a resolvable evidence manifest for every pinned source;
older request receipts remain replayable after optional metadata-pin normalization.

Connected scenario creation/editing and projection now appear in the real Mortgage
page. The reusable editor supports bounded investment search, explicit selling
fees, dated contributions and an explicit action to adopt changed loan facts.
The shared mortgage harness has a scenario-only path against isolated synthetic
data. It verified lot selection, contribution entry, save/reload persistence,
TypeGPU/Slug rendering and pointer pin/clear at 1180 dark, 820 light and 390 dark.
Captures are `previews/mortgage-scenario-{1180,820,390}.png`; the phone capture
was inspected. TypeScript passes. Native iPad/PWA checks and the broader design
pass remain open; this does not close the full production goal. The subsequent
integrated pass verifies a reader can inspect the exact saved scenario without
write controls, then restores the owner session. The fixture appends a fresh
synthetic quote when its prior observation ages out, preserving old pinned
evidence. Read-only hydration is awaited before selecting a scenario; custom and
native selects use the shared control helper. Final scenario browser flow and
typecheck pass after the summary layout and derived-selection cleanup.

Shared workshop verifier now covers convergence GPU pointer pin/clear, keyboard
selection/Escape, unavailable valuation rows and responsive light/dark compositions.
The prior verifier stalled on a removed theme attribute and paused offscreen motion
specimens; it now checks system preference and font/layout readiness. Full workshop
flow passed at 390/820/1440. Capture readiness is not a claim that all motion is
settled or that native PWA workflows have passed.

### Connected design pass: Plan, investments and reviews — September 30

Plan now mounts `PlanMortgageScenario` in a full-width bento position after the
hero/review row. It reads authorized saved scenarios, requires an explicit choice
when several exist, and evaluates the exact saved revision. A keyed household
boundary and request guards prevent stale responses crossing identities; failed
evaluation clears displayed scenario data. Empty/unavailable states provide a
Mortgage/reconnect action. The existing convergence composition accepts controls
and caption slots so Plan reuses its chart without nested duplicate cards.
No plan allocation or scenario is mutated by this view.

The updated shared mortgage browser journey passed creation, reload, read-only
inspection, TypeGPU pin/clear and selected Plan rendering at 390/820/1180. Root
inspected the phone and desktop Plan captures. Typecheck and focused lint pass.
The sale proposal now uses three primary facts with calculation evidence in a
disclosure; the complete investment browser journey passed after this change.
The review saved-allocation composition uses Surface instead of a fieldset while
preserving its labeled group. The ledger journey passed save/reload and disclosure
assertions but later failed its exactly-three-transactions assumption in the reused
synthetic household. The subsequent isolated production-fixture rerun passed the complete ledger
journey without weakening assertions; `pnpm build` also passed. Root inspected
the resulting phone Plan capture. Native authenticated iPad/PWA and complete
application visual acceptance remain.

### Tablet chart and connected setup/activity pass — September 30

Native iPad inspection found and verified fixes for a stretched convergence
selection marker and distorted payoff dash strokes. Payoff geometry now measures
dash/gap distance in actual screen pixels, correctly mapping the -1..1 domain,
and computes stroke normals before mapping back to normalized geometry. GPU and
SVG use the same viewport-aware paths. The final 3px stroke was visually checked
on iPad Safari (`previews/ipad-native-payoff-screen-strokes.png`). Six focused
geometry tests and typecheck pass. Native GPU backend identification remains open.

Setup reuses its existing deterministic pay-period preview alongside the active
editor on wider layouts and below it on phones. Activity uses a primary Add entry
action, compact section counts and bounded account lists. Shared-harness captures
cover connected setup at 390/820 and accounts at 390/820/1180; root inspected
tablet setup and desktop accounts, plus verified account form focus return.
The wider visual acceptance pass remains open: setup utility sections still need
coherent separation and representative clean-household account screenshots.

Setup optional controls now sit behind a native Device & access settings
disclosure, closed initially with a visible marker and 44px keyboard/touch target.
Existing controls remain mounted. Browser checks at 390/820 verified keyboard
open/close and focus; the existing setup and agent-grant journeys were adapted
in place. Their full mutation journeys were not rerun for this layout-only pass.

The workshop journey now captures GPU payoff output and runs at 2× device scale.
It passed 1440/820/390 widths after normalizing backing-store dimensions to CSS
pixels. Root inspected the 820 light capture; this closes the observed Retina
dash sizing defect, not every chart or device performance gate.

### Connected investment width pass — September 30

The decision keeps full width through 80rem by reusing the holding picker; wider
desktop retains the bounded holding rail. Actions share the page header slot.
After-tax estimation uses the shared Surface with its original accessible group
and financial form behavior. Redundant no-order copy was removed from history
and Patch's route help; source/freshness/tax uncertainty remains.

The existing full investment journey passed tax assumption revisions, lot/basis
evidence, fractional proposals, comparison persistence, reload, reader controls
and GPU selection. Its responsive selector helper now waits for loaded holdings
before choosing the visible control. Root inspected settled connected 1180/820
captures. The capture helper now waits only for visible active motion, avoiding
paused offscreen work; this is screenshot readiness, not a performance benchmark.
The reference's wider overall hierarchy and phone action priority still need
review; existing ref/effect lint warnings remain outside this layout change.

### Chart interaction and reveal pass — September 30

Convergence inspection now marks both known series at the selected date with
round, fixed-size DOM markers and a muted dotted guide distinct from the yellow
coverage date. Pointer capture retains a drag beyond the hit surface; unrelated
pointer releases cannot pin a date. Unknown asset values receive no marker.
CSS-pixel stroke geometry is shared across Retina GPU and SVG rendering.
Root drove left/middle/right hover and drag-to-pin and inspected
`previews/convergence-hover-0.5.png` against the board05 interaction hierarchy.
Exact date/value readouts changed together; the visual contract preserves DOM
text, orange debt/violet assets and the separate goal-coverage annotation.

Allocation touch input no longer follows mouse-hover animation paths. Vertical
pan remains available, tap selects, and cancellation clears transient lighting.
The shared workshop verifier now includes actual Chromium touch events: a
Savings tap selects its matching row, and a vertical swipe scrolls the page.
`previews/allocation-touch-phone.png` records the selected state. This is browser
touch emulation, not native iOS acceptance.

Visual inspection then caught a failure the selection assertions missed: Chromium's
default SVG focus outline scaled into an opaque blue block after touch focus.
The allocation hit paths now suppress that outline and use an explicit 2px
non-scaling keyboard focus stroke. Root inspected the corrected selected capture;
Savings stays violet and other allocations dim without obscuring the chart.

Reveals wait until visible and do not replay on scroll re-entry. Active CSS motion
uses document visibility; amount retargeting preserves its pre-frame baseline
and prevents duplicate starts. The amount-motion browser check passes stable
baseline, interruption, exact settlement, reduced motion and phone overflow.
The consolidated workshop check passes 1440/820/390 at 2× density, round/aligned
selection markers, missing valuations, touch behavior and settled GPU draw counts.
Typecheck passes. Connected-page and broader market-chart inspection continue;
these checks do not close the full design or native performance gates.

The authenticated synthetic Plan page also passed direct allocation selection
with the TypeGPU/Slug renderer. Root inspected
`previews/connected-plan-allocation-selected.png`: the Commitments row and orange
ribbon agree, other allocations dim, and the blue focus artifact is absent.

### Market stroke pass — October 1

Market Slug strokes now use the shared `screenSpaceLine` primitive: construct
perpendicular offsets in CSS pixels, then map to normalized chart coordinates.
Backing-store dimensions are converted by the renderer's capped DPR before
stroke/marker sizing. This removes slope/aspect-dependent thickness and Retina
marker shrinkage. Four vector-path tests pass, including perpendicularity and
3px thickness across horizontal, vertical and diagonal segments in three aspect
ratios; typecheck passed before the test-only additions.

The connected market chart rendered in the side-panel browser, but the full
interaction journey is not yet verified for this change. An expired synthetic
session was refreshed; a subsequent isolated Chromium launch timed out, and the
side-panel app re-entered loading during inspection. The market verifier now
scrolls the visibility-gated panel into view before waiting for its renderer.
Do not count these partial observations as the market visual/performance gate.

Follow-up: the existing market browser verifier subsequently passed against
Gemini's 300-candle public feed. It verified TypeGPU/Slug rendering, Koota keyboard
inspection, pointer updates after clicking, exact crosshair decimals, settled GPU
sleep, the next 60-second refresh, and 1180/820/390 layouts. Capture comparison and
native-device acceptance remain separate gates.

October 1 fallback parity follow-up: SVG market lines now use non-scaling CSS-pixel
strokes and the inspected point uses a fixed 8px DOM marker. The existing market
journey now also reloads with WebGPU explicitly unavailable and verifies marker
size, stroke semantics, keyboard selection/clear, and 1180/820/390 layouts. The
full journey passed again against Gemini (300 candles, a new 60-second snapshot,
GPU idle settling). Root inspected market-selection-rim.png and the phone/desktop
market-fallback captures. Typecheck and all four vector-path tests passed. This
is isolated Chromium fallback emulation, not native Safari or device acceptance.

### Plan composition follow-up — October 1

Visual contract: board 05 uses complementary supporting sections below the
primary outcome. In the connected saved-plan state, overlapping periods can
legitimately make the spending chart unavailable. Preserve that honest state;
compose the existing paycheck flow and commitments as an 8/4 desktop pair
instead of leaving four columns empty then placing commitments below. Keep the
existing 6/6 flow/rhythm pair when real daily activity exists. Shared Bento width
rules stack the same DOM order on phone and narrow tablet. Acceptance: actual
Plan captures at 1440/820/390, control/card bounds and allocation interaction;
this layout change does not resolve overlapping-period financial semantics.

The connected synthetic Plan passed 1440/820/390 browser checks: desktop
supporting headings align, narrower layouts preserve flow-before-commitments
reading order, allocation selection still works, and no horizontal overflow or
runtime errors occurred. Root inspected plan-composition-1440.png and
plan-composition-390.png. Typecheck passed. The fixture has overlapping paycheck
periods and multiple saved scenarios, so this is the honest partial-data state,
not acceptance of the complete board-05 overview or native-device behavior.

Shared summary payday formatting now reuses the calendar formatter and semantic
time markup (Oct 9, 2026), preserving unknown values. The convergence composition
now separates controls, chart, and evidence using tokenized grid gaps and removes
the redundant subtitle. The connected saved-scenario Plan passed 1440/820/390
checks after both changes, including exact formatted payday and TypeGPU chart
readiness. Root inspected plan-outcome-1440.png; unknown after-tax values remain
explicit, without inventing an asset line. Typecheck passes. This fixture’s
missing valuation evidence means it is not full two-series visual acceptance.

The scenario selector now uses ChartFrame’s action slot with container-bounded
width, sharing the desktop heading row and wrapping beneath it on phone. The
existing connected scenario browser helper now asserts those relationships; its
Plan-only read journey passed at 1180/820/390 with GPU readiness and no overflow.
Root inspected the full desktop Plan and phone/dark + tablet/light scenario
captures. Fixed bottom navigation overlays the lower edge of element screenshots;
these captures are not evidence that native safe-area/PWA testing is complete.

October 1 complete scenario follow-up: refreshed only the guarded synthetic
quote fixture and ran the existing mortgage scenario journey. New scenario
save/reload, selected lot/contribution preservation, reader permissions,
TypeGPU selection/clear, and connected Plan passed at three widths. Root
inspected plan-mortgage-1180.png with both principal and after-tax assets and the
coverage marker. Older pinned scenarios retain their original quote provenance.

Investment rule polish: split threshold and sell fraction into compact
rectangular condition labels; root replaced the worker’s pill radius to honor
the accepted direction. Exact terms and status remain intact. Workshop checks
passed at 1180/820/390 including containing-card bounds and both themes; root
inspected phone and wide captures. Initial screenshot caret injection caused
deferred-hydration mismatches; rerun with caret:initial passed. Typecheck passes.
Connected holding acceptance remains pending for this latest presentation edit.

Connected investment acceptance follow-up: the existing full investment browser
journey passed after the condition-label edit. It covered persisted tax-policy
review revisions, sourced rates, account-linked tax details, lot/quote/rule saves,
exact fractional proposals, reload, reader permissions, chart inspection and
responsive views. Root inspected investment-1180.png and investment-390.png.
Those captures include deliberately expanded decision/history controls from the
journey; they do not represent the initial collapsed product state. Native
acceptance and full page hierarchy refinement remain open.

### Setup final-review composition — October 1

Board 08 contract: amount/commitments first, then allocation flow; use actual
setup preview values, never expected income or invented savings. Added
SetupPlanPreview using SavedPlanSummary and PlanAllocation. Missing amounts
remain withheld, shortfalls omit the positive-allocation chart, and zero totals
do not create artificial ribbons. The connected persisted read-only setup
passed 1180/820/390 checks for disabled writes, GPU selection and no overflow.
Root inspected phone/desktop captures. Phone inspection exposed a squeezed plot;
the shared allocation composition now moves keys below the plot below 26rem.
The corrected phone capture was inspected and the same browser matrix passed.
Typecheck passed. Full fresh-owner completion and incomplete/shortfall browser
states remain to recheck; prior storage tests do not establish this new UI gate.
Removed the stale no-money-movement phrase from authored setup help and updated
the existing setup verifier’s help text and voice-default expectation. That full
verifier has not been rerun in this pass.

### 2026-10-01 — isolated onboarding verification checkpoint

- Setup final review composition remains implemented; fresh-owner completion is **not verified**. A separate source-only test instance with a fresh synthetic SQLite household reached session readiness, but its dev process exited 134 during browser verification after external-cache module-resolution and hydration failures. This is test-instance evidence, not a successful app journey or a diagnosed production fault.
- Removed the experimental external Vite-cache configuration from the repository. Updated `verify-setup.mjs` failure handling to preserve the original error when the page has no `main` element or cannot produce a screenshot; syntax/format checks pass.
- Isolated test process is terminal; main app `/sign-in` still returns HTTP 200. No container build, shared dependency installation, or cache prune was performed.
- Next gate: run fresh-owner setup against an isolated instance with reliable module resolution, then verify incomplete/shortfall states and inspect final-review captures before claiming onboarding acceptance.
- SimDeck PR https://github.com/NativeScript/SimDeck/pull/88 is draft: framework loading and WebRTC fallback only. Native tap/drag/scroll remain unresolved. Do not treat a healthy viewer as native-input acceptance; diagnostic agent is gathering concrete ABI/dispatch evidence.

### SimDeck browser comparison — October 1

- User reports SimDeck working in Safari and the ChatGPT side panel. Root also observed a running WebRTC stream/frame counters in the side panel. Preserve this service; do not keep patching native HID based on earlier failed observations.
- Chrome 154 HTTPS page diagnostic via tab-scoped CDP: `isSecureContext === true`, `typeof RTCPeerConnection === "undefined"`; standard construction throws `TypeError: RTCPeerConnection is not a constructor`, reflected construction throws `TypeError: undefined is not a constructor`. This establishes an absent API in that page environment, not its cause or a need for a second initialization path.
- Chrome settings inspection is blocked by browser-tool URL policy. Asked user to identify any relevant WebRTC/privacy extension or policy; no settings, policies, permissions, or extensions were changed. Native Safari automation also lacks Computer Use permission and was not retried.
- PR #88 title/body corrected to browser capability detection; draft retained. It no longer claims an Xcode native-input fix. The user-requested cross-browser working state is not yet established for Chrome.

SimDeck Chrome follow-up: user reports all WebRTC flags are default. A temporary same-origin blank iframe exposed `RTCPeerConnection` as a function while the top window reported both standard/prefixed APIs undefined; top-window own property descriptor was writable/configurable with undefined value. The probe frame was removed immediately. This points to a main-context API override, not a missing native Chrome implementation; source search found assignments only in unit tests, not SimDeck runtime source. Responsible injection/extension is not identified. Do not ship iframe/alternate-constructor workarounds that bypass a potential privacy setting. User asked to identify relevant enabled extension.

### SimDeck no-probe correction — October 1

PR #88 now contains commit `2918cd8`: create the intended peer connection once with its actual ICE configuration, preserve constructor errors, and stop automatic reconnect attempts for constructor failures. No disposable capability connection, iframe recovery, extension bypass, or native HID change. Targeted stream-client tests (6), TypeScript and client build pass. Updated client assets were installed without a service restart; a fresh Chrome tab displayed `Could not initialize WebRTC video: RTCPeerConnection is not a constructor`. Chrome remains unresolved with the reported leak-detection extension enabled. PR remains draft and explicitly describes this limitation. User reports Safari/side-panel working; latest-bundle cross-browser re-verification remains separate. WebSocket + WebCodecs video fallback discussed as viable future scope; not implemented or claimed present.

Setup verification: extended the existing browser journey with empty-draft withholding/completion guard and a synthetic insufficient-funds review (1500.00 commitment vs 900.25 available), before the normal completed setup journey. Syntax checks pass; browser execution pending isolated server recovery. The fixture agent identified a Node heap OOM around 4.1 GB before client hydration; this explains the missing follow-up session/Fate requests. Bounded memory-headroom review/retry assigned, not a production-readiness claim.

### SimDeck transport spike parked — 2026-10-01

- Fork-only branch: https://github.com/thejustinwalsh/SimDeck/tree/feat/webtransport-fallback (commit b498258). No PR opened. This supersedes earlier PR/fallback status notes.
- Completion handoff: https://github.com/thejustinwalsh/SimDeck/blob/feat/webtransport-fallback/docs/WEBTRANSPORT-HANDOFF.md. Client protocol tests and TypeScript passed; Rust dependency/lock resolution, compilation, lifecycle work and end-to-end QUIC verification remain. Do not install this spike as a working fallback.
- Standalone feature is rooted on upstream main and excludes Xcode 27. Combine with #87 only in a separate fork integration branch after review. User closed #88 and updated #87's comment; leave both alone.
- SimDeck uses its native CLI/direct localhost viewer, not Portless. Chrome intentionally blocks RTCPeerConnection; the new transport is an optional feature, not an Xcode fix.
- User mobile-testing skill now supports SimDeck browser testing and/or Mobile MCP, with a visible same-device SimDeck tab during Mobile MCP tests and serialized input.
- Return priority: Yacht Club design/application flows and browser verification. No further transport expansion before a separate continuation.

### Connected product pass — October 1, current checkpoint

- Previous continuation made progress: product goal and production priorities now specify one shared household strategy. This turn adds `packages/domain/src/household-strategy.ts`: explicit dated allocations, fixed/percentage bases, typed destinations, payroll-vs-cash distinction, exact occurrence rounding, missing-base withholding and household-reference validation. Five domain tests pass. **Not yet persisted or connected to setup/Plan; do not claim the shared strategy is live.** Next: immutable SQLite revision storage, authorized service/Fate view and one editing experience; reuse this revision for pay-period commitments and mortgage extra, instead of the current zero calculator default.
- SimpleFIN audit confirms token entry already exists on Accounts. User will enter token in-app; do not ask for a private token file. No real token consumed and live provider sync remains unverified. Runtime worker/encryption configuration must be checked before inviting a real claim.
- Fixed provider-import -> Accounts ledger refresh by propagating an `onImported` callback through existing connection/mapping/review compositions. Existing browser journey now asserts a ledger response and new visible activity without navigation. Full synthetic mapping/import journey passed: exact import/provenance, pending replacement, responsive review, persistence and missing-session/read-only denials. Inspected its light-mode mapping capture. This proves local integration, not a live SimpleFIN connection.
- Layout agent added recursive shared primitives and a Koota layout transition scope; typecheck and two transition tests pass. **Not accepted as complete layout work**: root review found a separate per-scope world with no connection to the existing render coordinator. Reuse existing behavior infrastructure rather than multiplying detached worlds. Connect to real Plan hierarchy and verify screenshots/motion/reduced-motion before claiming the requested automatic layout.
- Typecheck passed. Targeted lint has existing account-connections effect-reset warnings; no suppression added. Goal remains active; Patch grounding, unified plan persistence, real connection, full app flow and native/PWA acceptance are still open.

### Automatic layout integration — October 1

User requested a dedicated layout implementor. Resumed `product_layout` to finish
recursive bento composition on the real Plan page. Acceptance: CSS-owned nested
responsive geometry with stable reading order; transitions/visibility connected
to the existing Koota behavior and render coordinator; no separate per-scope
world or perpetual measurement loop. Verify desktop, iPad and phone, reduced
motion, stable amounts, and screenshots against approved 04/05/07 references.
Keep financial contracts unchanged. This runs alongside shared-strategy work;
the earlier layout foundation alone remains insufficient for acceptance.

### Shared budget persistence and product connection — October 1

- Added immutable SQLite household-strategy revisions (migration 29), owner-authorized service, Fate client/route, and runtime household-scoped target catalog. Categories are named definitions stored in the strategy, not arbitrary foreign IDs. Cross-household/currency targets are rejected.
- Nineteen targeted domain/storage/service/transport tests pass, including reopen, one-audit replay, stale writes, undefined categories, payroll exclusion, missing percentage bases and repeated weekly obligations within one pay period. Full typecheck passed before the latest category/test extension; recheck at integration.
- A synthetic authenticated browser read against the running `/api/household-strategy` passed with private no-store response. This verifies the API boundary, **not an editing journey or the completed product**.
- Budget surface implementor is building real view/edit/breakdown compositions against this client/catalog. Root must mount it in Plan and connect saves to the same remaining-cash and mortgage projections before accepting it. Credit-card payoff is a core household goal; dated payoff/APR/priority and liberated-payment redistribution still need connected evidence.
- Layout implementor received the reported phone failure and must reset mobile to one full-width stream, verify actual card widths/screenshots, and support separate desktop/tablet packing profiles. Detached Koota worlds are not accepted as render-coordinator integration. UI/browser acceptance remains open.

### Budget integration review — October 1

- Root mounted the connected budget on Plan and wired its confirmed snapshot callback. Saved-setup spending/flow now compose strategy commitments; committed fixed monthly mortgage extra initializes the existing payoff request. Plan hides optional what-if controls behind a disclosure. Non-monthly/effective-range mortgage schedules remain unsupported by the existing monthly comparison and are explicitly withheld rather than averaged or shown as zero. Current completed-paycheck reviews still require strategy-aware allocation/reconciliation integration; do not claim every Plan amount shares the new strategy yet.
- Root reviewed implementor code and found broken first-save behavior for a null snapshot, unsupported editor write affordances, mixed-frequency totals and an invented optimistic revision callback. Returned these for correction before browser acceptance. Budget surface is not accepted as working until actual first-save/reload/edit is proven.
- Root inspected phone layout screenshot: cards are full width. Runtime transition ownership still needs review: wrapping `createWorld` with a different scope factory does not establish shared ownership. User reported HMR layout corruption on Mortgages; layout agent is investigating actual hot-reload lifecycle rather than assuming the new Plan-only hook caused it.

### Shared render-world lifecycle correction — October 1

Root completed the missing provider wiring after the layout agent changed the
hook signature: RenderCoordinator owns one behavior world, and Plan passes that
world into the layout hook. Each layout scope has its own entity instead of
adding singleton traits to the world, so preserved routes cannot overwrite each
other. A replaced/uninitialized world is not reused; dispatch after teardown is
inert. Four lifecycle tests pass, including coexistence and provider-first
teardown. Agent is rechecking hot reload of both the actual provider and layout
module on Plan/Mortgages. The original visual HMR report is not yet established
as fully resolved by those unit tests.

HMR verification follow-up: layout implementor exercised the running Plan and
Mortgages routes with separate touches to layout-transition.ts and
render-coordinator.tsx. Structural counts stayed unchanged, transitions settled,
and no pending states, alerts or browser errors appeared. This accepts the tested
replacement paths, not every possible HMR edit. MaxRects/profile metadata remains
a prototype: it is not yet consumed by the rendered layout, and named masks do
not yet implement geometric placement restrictions. Do not label it completed
automatic desktop/iPad packing.

Strategy preview financial check: a lower obligation budget target now preserves
a larger known bill reservation. Six preview-composition tests pass, including
repeated weekly occurrences and missing-basis withholding. This prevents a budget
edit from overstating unallocated funds without changing the underlying bill.

### October 1 — loading, test runner, paycheck allocations

- Confirmed three Chrome for Testing abort reports (including PID 36948) fail in
  macOS LaunchServices registration. Shared harness refuses Seatbelt launches;
  approved unsandboxed GPU run loads the actual app and closes without new crash
  reports. Signal handling and page-creation failure cleanup added.
- Persistent pending presentation replaces immediate opening paragraphs on core
  pages. Fallback renders no layout; indicator appears after five seconds, exits
  independently, and respects reduced motion. Browser delayed-session check passes;
  this is not yet proof that every asynchronous card causes zero layout shift.
- Per-paycheck budget save/edit/reload and read-only rendering passed in the real
  synthetic household. Phone screenshot inspected. Configured schedule dates feed
  the saved-setup preview calculation, with no expected income added to cash.
  Completed paycheck reviews still need strategy-aware reconciliation; do not
  claim the current reviewed hero consumes every new budget rule yet.

### October 1 — coherent initial Plan load

Plan now loads its authorized strategy/catalog alongside the existing plan read
and waits for both before rendering the financial content. The connected Budget
receives that initial record rather than requesting it again after mounting.
Browser verification at 1456px confirmed exactly one strategy request, a settled
GPU-enabled page with no errors, and the rendered screenshot was inspected.
Typecheck and focused lint passed before concurrent sync-status work. This
removes the separate budget-load headline update, not all chart/layout shifts.

### October 1 — connected strategy and sync review

- SimpleFIN status now distinguishes a newer queued logical run from a previous
  successful attempt, expired leases, incomplete responses, and completed windows.
  Checkpoint dates are bounded before conversion; status reads expose metadata
  only. Root reran the storage/HTTP suite: 10 passing. Typecheck passed. Browser
  status verification remains in progress; no real setup token was consumed.
- Added the typed Fate client mutation for the server's strategy-review operation.
  Do not expose its approval action until current activity uses the newly reviewed
  baseline, concurrent proposal revisions conflict correctly, and refund/typed
  destination invariants are verified. Historical completed reviews stay intact.

### October 1 — budget review handoff

Plan compares the saved budget revision with the current paycheck proposal and
links directly to that paycheck's review when they differ. Its prior amount stays
visible with a review-needed explanation. Unsandboxed GPU browser check on the
isolated synthetic household passed the Plan-to-selected-review navigation with
no page errors; settled screenshot inspected at 1180px. An earlier run caught an
intermediate agent edit and failed, so only the subsequent stable run is counted.
Applying the budget, reload persistence, and return-to-Plan totals remain the
next acceptance gate. Category envelopes are included in live available spending
and therefore are not drawn a second time as a separate allocation band.

### October 1 — budget application and chart correction evidence

- Root drove Plan's current-review deep link in the synthetic household, applied
  the edited budget, reloaded the same review ID, then returned to Plan. The Apply
  action stayed absent after reload and Plan replaced Review budget changes with
  Open paycheck review. Eighteen focused domain/storage tests passed, including
  exact conservation, proposal replay/conflicts, separate refunds, payroll
  withholding, and preserving a larger known obligation. This proves the tested
  revision handoff; the fixture has overlapping reviews, so its Plan still falls
  back to the saved allocation and does not prove combined-period activity.
- Mortgage inspection now stores geometry, pointer input and line intersections
  in the shared Koota world. Typed factories create independent array defaults;
  unnecessary assertions were removed. Sub-sample pointer motion updates tooltip
  placement without React renders. Three behavior tests and desktop/phone browser
  checks passed: no point buttons, bounded floating tooltip, keyboard/Escape and
  pointer exit. Fresh in-app Plan tab loaded with no console errors after an older
  tab became stuck on the preceding trait-definition error.
- Investments browser check passed first-holding selection, actual candle CSV
  download and light/dark GPU interaction. Visual inspection prompted additional
  cell spacing and sticky column headers in the candle table. Compact recorded
  spending strip is wired beneath the review callout only when daily activity is
  available; its populated browser acceptance remains outstanding.

### October 1 — household activity follow-up

- Added an exact-domain guard requiring spendable category envelopes to be a
  subset of already-protected strategy cash. The six activity tests pass,
  including a rejection when an envelope would manufacture available funds.
- Compact spending strip now consumes the shared calendar-distance geometry;
  sparse recorded dates retain real gaps and zero spend has no artificial bar.
  Six geometry tests and typecheck pass. Populated browser acceptance remains
  pending while the overlapping-review fixture withholds live activity.
- SimpleFIN UI browser checks passed owner token-field reachability, local blank
  validation, read-only control exclusion, and phone width. The populated form
  screenshot was inspected. No provider token was claimed. Synthetic sync shows
  unavailable, so this is UI/permission evidence, not provider connectivity.
- Active-period aggregation is being built separately in the domain layer;
  storage still intentionally withholds activity for concurrent periods until
  occurrence identity, unique purchases, and exact conservation are verified.

### October 1 — connection freshness acceptance

- Connection metadata now refreshes serially while visible (five seconds during
  queued/running sync, thirty seconds otherwise). Requests stop while hidden and
  resume on visibility; stale responses cannot replace a newer observation.
  This reads local metadata only and never retries a setup-token claim.
- A changed sync observation refreshes staged account mappings without remounting
  the mapping form. Owner/household changes reset connection state by component
  identity rather than effect-driven state resets. Connection timestamps use the
  shared readable timestamp component.
- The shared connection browser journey passed queued -> running -> complete and
  newly staged account appearance without reload, unchanged claim count, uncertain
  claim no-retry, token clearing, and read-only exclusion. Synthetic phone/iPad
  screenshots were inspected. Only the deliberately intercepted 502 was allowed;
  the previous unmocked mapping 422s are eliminated. Typecheck and targeted lint
  pass; seven actual SQLite connection lifecycle/metadata tests pass. Intercepted
  UI responses do not establish real provider connectivity or ingestion.
- The user's original browser tab still times out during inspection. A separate
  tab passed full reload and Plan -> Mortgage -> Plan without console errors;
  this does not establish that the reported Koota error is resolved. Exact error
  text remains requested. No speculative ECS change was made for that report.

### October 1 — combined household paycheck projection integrated

- Current allocation now includes a separate household aggregate for overlapping
  completed reviews. Original review/proposal identities remain unchanged for
  actions and audit. Unique deposits, dated obligations, strategy occurrences,
  purchases/refunds and payment attribution drive exact totals. Original combined
  allocations conserve confirmed income; live available spending is distinct.
- Recurrence scopes come from each proposal's historical strategy revision,
  read through a household-scoped snapshot lookup. Per-paycheck occurrences use
  the rule's configured income source, not whichever review contains the date.
  Conflicting scopes or incomplete baselines remain explicitly unavailable;
  eligible mixed currencies do not produce invented converted totals. Old
  foreign-currency activity outside the selected periods does not block totals.
- Plan and Patch facts consume the aggregate; neither substitutes anchor-review
  amounts when combined totals are unknown. Plan uses the union period, earliest
  upcoming payday, combined allocation chart and canonical daily spending. The
  compact spending strip now has populated browser evidence. Review actions
  prioritize a paycheck still awaiting the current budget.
- Thirty focused domain/storage/facts tests passed, including actual SQLite
  reopen, household isolation, exact shared-occurrence totals, paid/refunded
  obligations and source attribution bounds. The storage test also verifies
  applying one paycheck's budget leaves the other pending review actionable.
  Typecheck passed. The shared browser harness verified the running synthetic
  household's aggregate against SQLite, reload persistence, desktop/phone fit,
  and no console errors. Desktop/phone captures were visually inspected.
- First browser verification caught a UI projection mismatch introduced during
  integration; corrected by separating shared spending data from single-review
  activity rather than fabricating a review DTO. A second visual check caught
  and removed stale non-live-activity copy. These are connected synthetic
  workflow proofs, not acceptance of private-plan completeness or real SimpleFIN
  ingestion. Push/month-end aggregate policy and real device acceptance remain.

### Connected saved mortgage budget — October 1, 2026

Implemented an authorized saved-strategy projection alongside the existing monthly
what-if query. Plan and Mortgage load the saved strategy automatically; trying a
monthly amount and returning to the saved budget never writes the strategy. The
server pins statement, loan terms, and strategy revisions, resolves matching
account-targeted allocations from saved income schedules, and preserves dated
contribution provenance. Missing schedules/percentage bases and currency mismatch
remain unavailable rather than becoming zero. Existing one-rule-per-destination
validation remains in force.

Dated principal applies on the next contractual payment date in the existing
monthly-interest model. Contributions strictly after the statement date are
eligible; the contractual horizon is exact. Payoff caps retain unapplied event
amounts. A payment below accrued interest cannot silently discard the unpaid
interest. Monthly what-if queries explicitly exclude saved dated events. The
payment schedule uses the shared CSV copy/export disclosure and includes the
budgeted dates and applied amounts.

Evidence: 34 focused mortgage parser/domain/service/Fate/asset-integration tests
passed, plus the added percentage/currency resolver regression (4 resolver tests
passed). Typecheck passed. `verify-saved-mortgage-budget.mjs` saved an isolated
synthetic allocation through the actual budget UI/API, checked saved response
revision and applied events, compared both routes, exercised what-if/return,
verified the authoritative strategy was unchanged, and reloaded successfully.
Screenshots at 1180/820/390 were captured; desktop and phone chart captures were
inspected. Existing side-panel Plan also loaded with no captured console errors.
The browser fixture uses an irregular income schedule with one known future pay
date, so it correctly projects only that one contribution; the separate domain
regression proves three-payday fortnightly months and end-date bounds. These are
synthetic product/persistence checks, not evidence of real provider connectivity
or completion of the household product. Real iPad/Safari acceptance, card debt
integration, live SimpleFIN claim/sync, and full end-to-end product gates remain.

The prior Koota teardown fix guards chart callbacks after the shared world is
destroyed; four behavior regressions passed. The user's original inaccessible
browser tab has not been confirmed recovered; do not equate the separate working
tab with closure of that report.

Screenshot review additionally exposed an initial system-theme bug: AppProvider
registered only a change listener and never read the current preference. Replaced
that state/effect pair with useSyncExternalStore over matchMedia. The same journey
now asserts the initial dark theme and each live theme change before capture;
rerun passed, and refreshed dark desktop/phone screenshots were inspected.
Typecheck and focused AppProvider lint passed. Existing unrelated effect warnings
in mortgage fetch adapters and an unused generic warning in the Fate boundary
remain; this is not a claim that the full strict lint gate is green.

### October 1 — card statements connected to the saved budget

- Added revisioned credit-card statement evidence (balance owed, as-of date, APR,
  minimum, next due date, source), actor-bound receipts and atomic audit writes
  in SQLite migration 31. Card statements cannot be attached to mortgage-linked
  accounts through the authorized service. Household isolation and read-only
  denial are enforced before reads/writes; mutable request inputs are copied
  before authentication awaits.
- Plan now shows eligible credit accounts, statement editing and payoff evidence
  driven exclusively by saved debt allocations. Per-paycheck events retain exact
  dates and apply at the next due date; minimums are a comparison floor, not an
  extra invented payment. The monthly model conserves balance when payments do
  not cover interest and preserves original due-day after month-end clamping.
- Finite irregular pay dates or ended rules stop the estimate at the final known
  payment. Remaining balance is shown with payoff unknown; they do not imply
  decades of zero payments. Bounded horizons that end before known future events
  remain distinct from exhausted schedules. Zero balance is not narrated as a
  future payoff or an unpaid balance.
- Patch's bounded debt answer and the external-agent read surface reuse the same
  card projection book and shared narrator, with strategy and statement revisions.
  No hosted model request was made. No second payment editor or AI write catalog
  was introduced.
- Real synthetic browser journey exercised account creation, statement save,
  per-paycheck budget save, full reload, authoritative projection checks, actual
  CSV export, bounded Patch facts and read-only UI. Existing synthetic fixture
  has only one known upcoming irregular paycheck; the verified result uses only
  that date. Browser data was not fabricated or intercepted. Screenshots at
  1180/820/390px are under previews/credit-card-payoff-*.png.
- Focused domain/storage/service/Fate/fact/agent tests pass, including actual Fate
  client transport, replay, revision conflict, rollback, isolation and auth.
  Typecheck passes. UI fetch-adapter effect still triggers the repository's
  set-state-in-effect diagnostic; strict lint is not claimed green.
- Remaining product scope includes provider-backed card statement reconciliation,
  promotional/multiple APR terms, payment history and debt-strategy selection.
  This manual evidence integration is not complete debt support or a complete
  household product. The original uninspectable browser tab's reported Koota
  error remains unverified; its exact error was requested from the user.
- Supplemental visual verification exposed a shared-harness deadlock after a
  schedule disclosure closed: fonts were loaded and document.getAnimations()
  was empty, but a captured animation.finished promise never settled. The
  harness now waits on the current visible/connected finite animations with
  an explicit deadline rather than stale animation handles. Only the identified
  stalled test process was stopped; no application server was restarted.

### Connected Plan investment signals — October 1, 2026

Plan now reads the same authorized investment book and deterministic saved-rule
results as Investments. It ranks fresh met conditions first, then missing/stale
evidence, limits the visible rows to three, and summarizes fresh unmet rules.
Each signal links to its exact lot/rule; Investments validates those IDs against
the authorized records and preserves the selection on reload. Quote timestamps
are distinct from evaluation time. Expired evidence and failed refreshes cannot
continue claiming a current met condition. Refreshes are visibility-aware and
late responses are invalidated on unmount/household change.

Evidence: `verify-plan-investment-signals.mjs` saved a synthetic lot, observed
price and threshold through the actual UI, then verified Plan's USD 190.00
threshold, exact holding/rule navigation, persistence after reload, and read-only
review with editing disabled. Final run had no page/console errors. Captures at
1180 dark, 820 light and 390 dark were inspected in
`previews/plan-investment-signals-*.png`; no horizontal overflow or blocked signal
controls. Sixteen investment service/Fate/sale-context tests and typecheck pass.
A helper initialization error was caught in the first browser run, fixed, and
verified by two subsequent successful runs. New component lint has no errors;
the asynchronous load effect retains a visible set-state-in-effect warning;
Investments has existing ref/effect warnings, so the strict lint gate is not closed.

This connects signals, not net mortgage coverage. The policy/evidence gap for
automatic after-tax coverage is recorded in SAVED-INVESTMENT-COVERAGE.md; no
scenario, fee, tax, or lot-selection assumptions were silently substituted.
The reported Koota error in the user's existing tab remains unverified; fresh
Plan/Mortgage browser navigation and eight Koota lifecycle tests passed, but the
existing tab could not be attached by the browser inspector.

### October 1 — saved investment coverage connected to Plan

Coverage is now part of the authoritative household strategy revision, with an
owner editor on Plan and a read-only Fate projection. Select whole lots or one
named sell rule per lot, an explicit tax assumption set, and known fees or
unknown. Budget-only saves preserve selections; exact request replay preserves
its original snapshot. Current mortgage principal is the target; protected
reserves receive proceeds first. Hypothetical coverage does not alter actual
mortgage payments or budget allocations. Tax uses the current UTC evaluation
date, not an older statement date. Stale quotes, incomplete tax evidence,
unknown fees and fees exceeding proceeds withhold an estimate.

The actual `verify-saved-investment-coverage.mjs` journey passed after the
source-consistency guard and observation timestamp UI were added: owner UI
save, unknown fees vs explicit zero, unchanged budget allocations, exact
proceeds conservation, reload persistence, and read-only view without editing.
No page/console errors. Inspected 1180 dark, 820 light and 390 dark captures in
`previews/saved-investment-coverage-*.png`; this is viewport evidence, not real
iPad/phone acceptance. The first run caught an ambiguous shared select test
helper (`Mortgage` also matched `Mortgage goal`); its accessible label match is
now escaped and anchored.

Twenty-five parser/calculation/storage/strategy/Fate tests passed before the
additional source-race service tests. Focused lint reports no errors and two
React effect warnings in the coverage component; strict lint is not closed.
Computed coverage still needs the shared Patch/MCP read integration. The user’s
original Koota-error tab remains unverified because browser attachment times
out, despite successful fresh-browser Plan runs. SimpleFIN real connection,
private household plan acceptance, device/PWA/push and other full product gates
remain open.

Final focused batch: 30 tests passed, including authorization revocation,
request identity capture, strategy and goal-source races. Installed TypeScript
compiler (`./node_modules/.bin/tsc --noEmit`) passed. The pnpm shim attempted a
Corepack cache write denied by the sandbox, so verification used the existing
compiler without installing or changing dependencies.

### October 1 — Patch and MCP share saved investment coverage

Added `investment-coverage` to the existing bounded household fact catalog and
MCP `read_saved_plan`; no second financial-control tool was introduced. Plan,
Patch and scoped external agents reuse the saved coverage read model and exact
evaluator. The trusted internal read method requires prior caller authorization;
the public method still verifies Access and rejects mid-read revocation or role
changes. External agent reads recheck credentials and grants after evidence
loading. Browser assistant transports share a facts reader, including hosted
chat grounding configuration, without testing the held inference endpoint.

The bounded narration includes current estimated coverage, protected reserve,
remaining mortgage goal and readable observation time. Exact strategy,
mortgage, tax metadata, rule and goal revisions remain structured source
provenance. Expired or incomplete estimates do not narrate positive proceeds as
current. Also repaired MCP's output-schema omission for the already-existing
credit-card fact type; protocol tests preserve both source variants.

Evidence: 57 focused facts, services, permissions, MCP protocol and chat tests
passed, plus direct installed TypeScript compiler. The extended real synthetic
coverage browser journey saved/reloaded selections and asked Patch through the
actual composer. Its response matched Plan's coverage and remaining amount and
strategy revision; no hosted chat request, browser error or console error.
Inspected `previews/patch-investment-coverage.png`; shortened repeated timestamp
prose after the first capture overflowed the comfortable floating reply area.
The subsequent capture fits. Saved coverage persistence/read-only and responsive
checks also remained green. Hosted inference itself, real household/provider
connection, real-device PWA/push and the existing user's inaccessible Koota-error
tab remain unverified. This is a connected milestone, not full product completion.

### 2026-10-01 — observed balances connected to Accounts

- Canonical Accounts reads now include mapped provider balance observations through the existing authorized ledger/Fate route. Exact amounts, provider observation time, available balance, and freshness/connection/mapping warnings are visible; manual Refresh records reloads the projection. Missing or ambiguous observations stay unavailable. Observations are not reconciled spendable cash.
- Verification: TypeScript clean; nine storage/ledger/Fate tests passed. Extended `verify-provider-mapping.mjs` passed actual owner mapping, reload, exact balance/time display, pending-to-posted import persistence, and read-only observation visibility while provider-admin routes reject read-only access. Synthetic fixture only; no live SimpleFIN token consumed. Screenshot: `previews/provider-balance-owner-mapping-c3f8bc6e.png`.
- Month-end remains unfinished. Before proposing surplus allocations, implement calendar-month source completeness and a verified closing-cash record (provider observations across included accounts or explicit owner reconciliation), unresolved-transfer/payment checks, and protected obligations/reserves. Pin source/config revisions on an immutable monthly review; applying a proposal is not a transfer. Never derive closing cash from transaction deltas alone or reuse setup cash as current cash.
- Follow-up: mapping/import and changed connection/sync observations now invalidate the canonical Accounts read through a stable callback. Existing status polling remains visibility-aware and reads local metadata; no extra provider sync is triggered. Browser journey now asserts exact balance and observation time **before reload** following Map account; it passed, with persistence and read-only checks retained. TypeScript clean. Disconnect/sync callback wiring is implemented; a distinct browser disconnect transition has not yet been exercised.

### 2026-10-01 — month-end review foundation (not product-complete)

- Added exact month-end surplus proposal calculation with explicit final-calendar-day closing-cash evidence. Protects obligations, the full reserve balance, and existing earmarks; records protected-cash deficit. Incomplete coverage and unresolved reconciliation block proposals. Equal-priority goals are not arbitrarily favored when remaining surplus cannot satisfy the group. Outputs remain proposals, never transfers.
- Added immutable household/month review revisions and permanent idempotency receipts in migration 32, exposed internally through `storage.monthEndReviews()`. Actor role in this store is a trusted boundary assertion, not authentication. Do not expose this accessor directly to a browser or agent.
- Verified 12 focused month-end/domain/storage/ledger authorization tests, clean typecheck, and migration/reopen smoke check on isolated SQLite. No monthly workflow browser claim: no monthly endpoint or UI is connected yet.
- Next required integration: authorized service must bind evidence and configured goals/reserves to household-owned records and current revisions, derive closed-month eligibility in household timezone, support owner reconciliation/approval with audit, then connect the review page and shared Patch/MCP facts. Manual declarations cannot silently masquerade as provider-verified completeness. Existing monthly product task stays open.

### 2026-10-01 — authorized monthly review service and transport

- Monthly service now loads household goals/strategy/timezone, derives full reserve minima and goal targets/priorities server-side, requires matching policy revisions, and accepts explicitly owner-reconciled closing evidence. Current/future household-local months are rejected. Input scope/evidence is copied before authentication yields; writes recheck owner membership inside the transaction and audit only new saves.
- Migration 33 preserves canonical service intent for exact receipt replay after policy changes. Changed actor, request contents, or expected revision cannot reuse a receipt. Legacy snapshots retain null intent and remain immutable.
- Added existing-boundary Fate route `/api/month-end-reviews` and application runtime adapter. Browser-origin checks, bounded JSON, private responses, and Access authentication follow the existing route conventions. Save response retains the original saved/replayed record rather than silently substituting a later revision.
- Evidence: 16 focused domain/storage/service/Fate tests pass; typecheck clean. Running-browser authenticated query returned HTTP 200/ok through the real route with synthetic fixture. No financial payload logged. Editor and end-to-end owner monthly review UI remain unfinished; no claim of product completion. Next: show existing configured goals/reserves, collect clearly labeled owner reconciliation, save/reload through this route, then share saved monthly facts with Patch/MCP and review notifications.

### 2026-10-01 — connected owner month-end review editor

- Added `/month-end-reviews` under shared Reviews navigation with a household-local completed-month selector, configured goals/reserve floors, explicit owner-reconciled closing cash/obligations/earmarks/funded goals, immutable save, and saved proposal breakdown. Unknown inputs remain blank. Read-only members can switch months and inspect records but cannot edit or save.
- Goal names are copied into new saved review inputs so allocation labels remain intelligible after later policy edits. Older snapshots remain readable. Request IDs survive an uncertain save retry; edited input starts a new intent. Month responses are sequenced and saving is gated to the loaded selected month.
- Evidence: `verify-month-end-review.mjs` drives the real UI and Fate route with isolated synthetic authentication, checks exact protection and surplus conservation, reload persistence, saved goal labels, read-only viewing and month switching. Desktop/tablet-width/phone screenshots recorded as `previews/month-end-review-{1456,820,390}.png`; desktop and phone images inspected. Twenty focused calculation/storage/service/Fate/facts tests pass and typecheck is clean. Width emulation does not establish real iPad acceptance.
- This is the explicit owner-reconciliation path, not automatic provider completeness. Shared month-end narration helper exists but is not yet dispatched through Patch/MCP. Next: authorized latest-closed-month selection into the shared fact catalog, Plan summary, actionable review notifications, and provider-assisted reconciliation. Full product goal remains open.

### 2026-10-01 — shared saved month-end facts in Patch and MCP

- Added `month-end` to the existing household fact catalog and `read_saved_plan`; browser Patch and scoped external agents use the same narrator and saved monthly reader. Runtime derives eligibility from the saved household timezone and selects only a completed month. Missing/invalid timezone is explicitly unavailable; there is no UTC fallback or fabricated surplus.
- Both transports authorize before reading and recheck authorization afterward. Month, immutable revision, timestamp, evidence references, coverage and reconciliation flags survive MCP output validation. Narration uses saved goal labels and distinguishes proposals from completed transfers. No new financial tool or model call was introduced.
- Evidence: 38 focused catalog/chat/protocol/service/selection tests pass (including grant revocation and household-local month boundary); typecheck clean. Extended `verify-month-end-review.mjs` drives a read-only Patch question in the real app and matches the saved review month/revision, with zero hosted-chat requests. Inspected `previews/patch-month-end-review.png` on phone width. This does not verify live external agent credentials or real-device speech.
- Remaining monthly integration: compact Plan allocation summary and review callout, actionable push scheduling, provider-assisted closing reconciliation. Full connected-product acceptance remains open.

### 2026-10-01 — monthly allocation connected to Plan

- Added compact full-width Plan month-end summary using the same saved-month reader as Patch/MCP, exposed through an authorized `latestMonthEndReview` Fate query. Displays saved month, proposed surplus, named allocations and remainder; missing/timezone/incomplete evidence states do not manufacture amounts. Review links preserve the exact saved month via `?month=`.
- Running browser journey now verifies the Plan summary and selected-month navigation after owner save/reload and under read-only access. Captured and inspected `previews/plan-month-end-{1456,820,390}.png` (desktop and phone inspected). Existing monthly journey still verifies no hosted inference when asking Patch. Latest query is tested through real SQLite/Fate with read-only and cross-household checks; six focused monthly service/Fate tests pass, typecheck and targeted lint pass.
- Notification integration is next: reuse existing container dispatch/outbox/revalidation, never a page-driven timer. Durable-workflows skill loaded; real push/device delivery remains unverified.

### 2026-10-01 — durable month-end review reminders

- Existing production dispatcher now discovers the latest completed household-local month through `reconcilePushReviews`; configured timezone is required, with no UTC fallback. A saved review for that month suppresses its reminder. No new timer or request-driven worker was introduced.
- Monthly outbox IDs include household/month/recipient/device and persist beyond engine dedup TTL. Delivery revalidates active device ownership, membership, the current completed month and absence of a saved review. Generic lock-screen text contains no balances or goals; minimal privacy keeps the existing generic review copy.
- Added `/month-end-reviews` to server/storage/worker destination allowlists. Notification activation navigates to `?month=YYYY-MM` through normal app authentication; it never approves or changes financial data. Regenerated `public/sw.js` with the existing build script.
- Evidence: 25 focused calendar/outbox/delivery/service-worker tests pass, including household-local boundary, January rollover, SQLite close/reopen dedup, successful synthetic sender path, and saved-review-before-send suppression. Four additional OpenWorkflow/production bootstrap tests pass, covering shared SQLite, retry/reopen, sanitized outputs and restore hold. Typecheck passes. Exact-month app navigation was browser-verified in the preceding monthly Plan journey; real push-provider/device delivery and real iPad PWA remain unverified.
- Full-product gaps remain: provider-assisted month-end completeness, real SimpleFIN link/import reconciliation, household acceptance against private strategy, live investment feeds and real device/offline/push validation. Do not mark the product goal complete from these synthetic checks.

### 2026-10-01 — secure SimpleFIN token-entry readiness

- Owner-only connection metadata now includes a redacted encryption preflight. Missing/invalid mounted keys disable in-app linking before any setup token is entered or consumed. Readiness retry restores the form when configured; losing readiness clears and closes it. No repository claim or provider transport is invoked by the check.
- Provider connection service snapshots request primitives before asynchronous authorization, including household, token and disconnect ID. Encryption uses a copied key that is wiped after preflight.
- Evidence: 12 service/HTTP tests and TypeScript pass. Existing running-browser connection journey passed authenticated GET, unavailable/ready form gating, token clearing, uncertain claim without retry, sync status, disconnect, and read-only controls; synthetic connection screenshot inspected at phone width. Intentional uncertain-claim HTTP 502 was the only expected console error. Actual SimpleFIN linking/import remains user-controlled and unverified; no real token consumed.

### 2026-10-01 — posted provider correction integration audit

- Verified the current provider importer intentionally rejects posted-to-posted corrections. Do not enable by only removing the UI blocker. A bounded domain slice is implementing opt-in replacement-chain validation; default import behavior must remain closed until storage consumers are integrated.
- Next atomic storage integration: pending paycheck inbox and notification eligibility must exclude superseded sources; current Plan single/multi-paycheck selection must exclude obsolete deposits; configure/complete/rebase/attribution writes must reject stale-source actions while preserving review/proposal history.
- Purchase/refund correction chains already select the effective source in pay-period arithmetic. Added regression verifying a -100/-120/-80 chain counts only 80 and rejects the original bill attribution. Seven pay-period tests pass. Stale attributions need an explicit review-required state and retarget/reconciliation workflow; silently dropping them would change reserved-obligation coverage.
- Paired transfer/card-payment corrections require pair reconciliation semantics. Reject replacements of paired sources until that path is implemented. Preserve provider snapshot/mapping fences, immutable provenance, receipt replay and transaction rollback throughout.
- This is unfinished integration, not accepted real-provider behavior. Real linking remains unverified; the full product goal stays active.
- Domain foundation completed: explicit opt-in posted replacements validate chain identity, currency, direction, forks/cycles and paired-source rejection; effective import deltas subtract the previous amount. Default importer behavior and zero-net currency result contract remain unchanged. Combined domain/activity/SQLite import suites pass 33/33 and TypeScript passes. No browser claim: the feature is intentionally not yet enabled in product routes.

### 2026-10-01 — posted correction integration and recovery

- Enabled explicit posted replacement chains in canonical SQLite imports after integrating effective-paycheck filters and transactional stale-action guards. Pending inbox/push and Plan exclude superseded deposits; historical reviews/proposals and exact request receipts remain readable/replayable. Paired transfer/card-repayment replacements remain rejected until pair-correction semantics exist.
- Provider imports now validate active replacement provenance in the same scoped provider account plus current mapping, currency, classification, signed direction, snapshot and revision. Immutable history/receipts are retained; fork/stale-target/mapping conflicts roll back. Staged same-transaction replacement choices exclude already-superseded entries.
- Corrected attributed purchases/refunds return an explicit review-required state instead of throwing or reusing obsolete reserved-bill coverage. Plan/Patch explain unavailable current spending. Reviews display prior/current amounts; writers explicitly clear the prior assignment, then use existing assignment controls for the corrected entry. The prior assignment's request receipt remains immutable. Read-only users have no clearing control.
- Evidence: 30 correction/domain/provider-storage tests plus 33 ledger/paycheck/service/Patch tests pass; TypeScript passes. Existing browser provider journey extended through pending→posted→corrected-posted and confirms one effective -1200 minor-unit source, persistent provenance, and missing-session/read-only denial. New `verify-corrected-attribution.mjs` drives real synthetic review-required UI, explicit clearing, reload and SQLite persistence; phone screenshot inspected (`previews/corrected-attribution-390.png`). No real provider token or personal records used.
- Remaining correction coverage: explicit UI matching when a provider reissues a different transaction ID, and paired movement correction workflow. Provider storage accepts explicitly scoped reissued-ID replacement, but the current review chooser only discovers prior versions of the same transaction. Full real-account acceptance and full product goal remain open.

### 2026-10-01 — explicit matching for reissued provider transaction IDs

- Added an inline imported-entry picker to transaction review. The owner searches same-account imported descriptions/dates, compares exact amounts and dates, explicitly selects the prior entry, then separately confirms import. Matching never commits or guesses on its own; a selected match can be reverted to a separate entry before confirmation. Same-ID correction choices remain mandatory and separate from unrelated-entry search.
- Human and external-agent/MCP reads share `replacementQuery` and bounded candidate metadata. Query max120 characters, literal matching, at most50 results with a truncation indicator; exact household/provider/account/current mapping scope. Superseded and paired source rows are excluded. Provider write validation rechecks active provenance and all existing snapshot/mapping/replay fences.
- Evidence: 19 focused storage/service/HTTP/agent tests and TypeScript pass; agent additionally verified real MCP tool-call candidate schema. Extended running browser journey imports a reissued ID through the picker and confirms exactly one effective provider source in SQLite, preserving the prior chain. Phone picker screenshot inspected (`previews/provider-reissued-match-390.png`). Existing 401/403 checks passed; those intentional denials are the only expected browser resource errors.
- Real provider linking remains unverified. Paired transfer/card-repayment corrections still require a dedicated atomic reconciliation workflow; they are rejected rather than silently unpaired. Full product goal remains active.

### 2026-10-01 — account data health on Plan

- Plan now reads household-scoped provider data health through the authorized setup/Fate path, with membership rechecked before returning. The compact status strip links to account reconciliation without changing the overview bento row. It distinguishes unreviewed imports, unmapped accounts, connection attention and outdated/unavailable balances; disconnected history does not generate permanent alerts.
- Evidence: focused storage/service/Fate tests and TypeScript pass. `verify-plan-account-data.mjs` verifies authenticated query, reload, Accounts navigation, read-only controls and 1456/820/390 layouts. Desktop and phone screenshots inspected. All records are synthetic; no pending imports is not a claim of complete provider coverage or real-account acceptance.

### 2026-10-01 — separate synthetic verification from real account linking

- The synthetic authenticated launcher explicitly disables provider claims; runtime also recognizes its existing local fixture-key configuration. Owner authorization still runs, then disabled claims stop before repository access, token validation, encryption or provider transport. Normal private installations retain linking. Readiness distinguishes synthetic mode from unavailable encryption, and the connection UI explains which installation should receive real accounts.
- Evidence: 16 focused service/HTTP/runtime tests pass, including no key/network/claim side effects; TypeScript passes. Existing browser journey verifies real server GET reports synthetic mode and direct POST returns 503, then verifies mocked normal linking, uncertain results, disconnect and read-only behavior. Synthetic-boundary screenshot inspected. No real token consumed, no server restarted, no certificate trust changed.
- The current test database remains disposable and is not the destination for personal records. Real household deployment, original-plan acceptance and actual SimpleFIN connection remain open product gates.

### 2026-10-01 — stable mortgage allocations across setup edits

- Fixed the strategy reference resolver so unrelated setup revisions do not invalidate an existing mortgage-principal allocation or block subsequent budget edits. References still require the current household account and linked current obligation in the matching currency. Mortgage identity is tracked separately: deleting its bill does not turn a mortgage into a generic credit-card debt target. Immutable statement evidence and explicit stale-plan diagnostics remain intact.
- Evidence: 12 strategy/reference/mortgage service tests pass, including preserved allocation saves after setup revision change, missing-bill rejection and cross-household target denial. TypeScript passes. Existing saved-mortgage browser journey verifies saved strategy affects projection, what-if does not mutate it, direct mortgage/Plan parity, reload, CSV controls and responsive layout. Phone screenshot inspected. The initial browser attempt had an expired synthetic cookie; refreshed fixture identity and completed the journey. This browser journey verifies integration; the revision-change regression is covered by the service test.
- README now reflects implemented auth/persistence/workers and actual entrypoints, with explicit synthetic/real installation separation and remaining release gates. Private strategy and persistent-installation location requested; no financial values or token requested in chat. Full product goal remains active.

### 2026-10-01 — imported balance evidence in month-end review

- Added a household-scoped historical provider projection for cash accounts, selecting by provider balance timestamp in the saved household timezone. Observations after the selected closing date are excluded. Earlier, absent, ambiguous, invalid, partial and mixed-currency evidence cannot create a candidate total. Snapshot/mapping provenance is retained; a same-day observation is not asserted to be the final closing balance or complete coverage.
- The authorized month-end query and client now supply the evidence to a shared accordion/data table with sticky column/CSV controls. Owners may use a complete observed total as a draft starting point; doing so clears reconciliation acknowledgement and never saves automatically. Read-only users can inspect evidence but cannot apply it. Manual reconciliation remains available for gaps.
- Running synthetic monthly browser journey passed selected-month evidence read/table, save/reload persistence, phone/tablet/desktop layouts, read-only month switching, and grounded Patch matching the saved review with no hosted inference. Phone screenshot inspected (`previews/month-end-provider-evidence-390.png`). The existing fixture has missing historical cash observations, so browser acceptance covers the unavailable-total path; exact complete-total selection is covered by storage tests. Real provider and real-device acceptance remain open.
- Final verification: 12 combined projection/service/Fate tests and TypeScript pass. Historical queries extract only account balance fields and error metadata in SQLite and iterate newest candidates without materializing transaction arrays in JavaScript. Re-ran the complete browser journey after this query change; it passed. Real second-household isolation, timezone cutoff, same-timestamp revisions, exact money and partial/unsupported-currency cases are covered.

### 2026-10-01 — current production package verification

- Corrected Docker build-context omissions for the offline Vite config and emitted-worker verifier. Added a static local COPY/allowlist regression test. Host production build and Linux arm64 container build now pass with pinned dependencies; both execute the emitted worker against disposable SQLite.
- Final image `yacht-club:connected-product` passes non-root asset/module/worker checks across two recreated containers sharing a synthetic volume. Persisted marker and migration/engine tables survive recreation. Added reusable one-shot `verify-runtime-image.mjs`; no HTTP server or real provider credentials used. Full current image evidence and digest recorded in CONTAINER-EVIDENCE.md.
- Real private installation location and original strategy remain pending user input. Package acceptance does not close authenticated production, real SimpleFIN, live investments, push or real-device gates.

## Chart line attachment follow-up — October 1, 2026

Mortgage inspection now measures the persistent visible plot rather than the SVG
fallback that disappears after GPU initialization. Pixel-space hit testing therefore
keeps the correct aspect ratio after responsive resize. Popover placement uses
rectangle support along the line normal (clearing the entire tangent, including
corners), with a normal-directed leader that adjusts when containment shifts the box.
Exact monthly sample dates/amounts and the 32px proximity corridor remain intact.
Eight chart-inspection tests and TypeScript pass. Shared synthetic browser harness
verified line attachment, edge containment and distant-pointer dismissal at 1456px
and 390px; both screenshots inspected. Touch on physical iPad remains unverified.

## Investment observation integration audit — October 1, 2026

The BTC-USD Gemini/Coinbase chart remains an authenticated public-data display,
not an automatic source for saved household holdings. Saved quote observations,
lot values, rules and goal coverage share the persisted investment book. Missing
integration is explicit instrument mapping, durable collection with immutable
source/receipt evidence, and deduplicated quote-triggered reviews. A free-form
asset ID must not be guessed as a provider symbol. The existing 900-second service
policy does not distinguish delayed/end-of-day sources; source-specific policy
and provenance are required before integrating those securities feeds. No live
stock/fund provider has been connected by this audit.

Added a transactional lot-save currency consistency check against same-household,
same-asset lots and observations. Incompatible new lots fail before inserts,
audit or receipt consumption; same-currency and other-household records remain
valid. Twelve focused storage/service tests pass, including rejected-write state
and audit preservation, corrected retry with the same request ID, and replay.

Investment-page saved evidence now expires in place using the existing exact domain
evaluators. A nearest-expiry timer includes holdings without rules, rechecks on
visibility restoration, preserves rule drafts, and invalidates current proposal/
after-tax calculation eligibility. Browser display time is floored at the server
snapshot evaluation time to avoid treating newly received quotes as future data.
Root independently reran the shared investment journey: controlled browser clock
installed before page load, advanced 901 seconds with a rule draft open, verified
draft retention, stale badge and disabled estimate. The full journey passed
persistent lot/quote/rule and reviewed tax saves/reload, exact proposal, permissions,
GPU inspection and responsive views. Corrected test selector (`Close form`) and
clock setup order after initial verification failures; no final claim relies on
those failed runs. TypeScript and 12 storage/service tests pass. This does not
complete automatic market ingestion or real household acceptance.

## Explicit investment source and collection — October 1, 2026

Added owner-configured, revisioned instrument mappings and the first public BTC/USD
adapter. Linking is explicit; free-form holding identifiers are never guessed as
symbols. Immutable SQLite mappings, audit, quote observations and mapping receipts
preserve provenance. Quote commits fence paused/revised mappings and restore holds.
The shared production OpenWorkflow worker collects on five-minute slots; mapping
changes become eligible on its next tick. Stable sorted generation keys coalesce
restarts and repeated scheduling. No new server or separate polling daemon.

The selected holding exposes source link/pause/resume controls. Its saved investment
view refreshes while visible and outside editing, preserving drafts. This is a
real persisted observation path, separate from the standalone public price chart.

Evidence: 18 focused source, mapping, authorization and workflow tests pass; TypeScript
passes. Emitted production worker builds and starts/stops against shared SQLite.
The shared browser journey verifies owner UI save, actual public quote collection
by that worker, receipt/provenance, automatic visible holding refresh, reload,
pause persistence, read-only source access and 1180/820/390px layouts. An initial
reload selector race was fixed by waiting for the loaded holding; the rerun passes.
All holdings in this journey are synthetic. The verifier stops its worker and pauses
its mapping. Dev Vite alone is not evidence of the deployed background worker.

Remaining: stock/fund adapters and source-specific delayed/end-of-day policies,
quote-triggered durable reviews/push, selected-holding chart cohesion, real private
strategy/provider acceptance, and physical iPad verification. The previously built
container image predates this feature; worker bundle verification does not replace
an updated full release image. The overall product goal remains active.

### Selected-holding market chart cohesion — October 1, 2026

Removed the unconditional Bitcoin panel from Investments. The selected holding's
explicit enabled USD/BTC source mapping now owns the chart composition; unmapped,
unsupported and paused holdings do not mount/fetch an unrelated BTC chart. Pausing
preserves saved observations and explains the stopped collection. Asset/source/
revision identity resets chart state when the selection or mapping changes.

Evidence: TypeScript passes; existing page hook/ref lint warnings remain (no new
source-component warnings). Extended the shared source browser journey to prove
no market request for the unmapped test holding, chart loading after explicit link,
and chart removal after pause, alongside actual worker quote persistence, automatic
valuation refresh, reload and permissions. Separate shared-harness check proves
switching to an unlinked fund removes the chart, returning restores it, and pause
removes it. Tablet chart screenshot inspected. Synthetic test links left paused;
workers/browsers stopped. This does not add fund feeds or their history.

## Durable investment review notifications — October 1, 2026

Added migration 35 and a household/rule-scoped SQLite episode latch. A fresh met
rule creates a review episode; continuously met quotes retain its identity.
Stale/unavailable evidence suspends eligibility while preserving the latch, so
an outage does not rearm the rule. Fresh not-met evidence rearms it; a subsequent
met observation or changed rule revision can create the next episode. Recording
a decision against current evidence acknowledges that episode. Quote, rule and
decision saves reconcile inside their existing transaction; the production worker
also reconciles freshness on its shared tick even without push configured.

Existing push reconciliation consumes pending investment episodes with redacted
copy and a holding/rule deep link. Stable household/rule/revision/episode/recipient/
device IDs reuse permanent delivery receipts. Before/after transport, current-state
checks reject stale evidence, revised rules, acknowledged episodes and changed
devices. Notification evaluation shares the 900-second saved-rule default. No
trade, lot mutation, or inferred financial write is performed.

Evidence: 23 signal/reconciler/market-workflow/existing-push tests plus 18 investment
storage/service/decision/worker/integration tests pass. Strengthened integration
also proves a valid fake-sender delivery, exact redacted link, and no resend after
reopen; no real push sent. TypeScript and emitted worker build/start/stop pass.
The shared running-product investment journey now checks actual persisted signal
state from UI quote/rule saves, episode 1, atomic decision acknowledgement and
fresh not-met rearming. Full journey passes save/reload, permissions, tax/proposal,
responsive GPU views and in-place expiry/draft preservation. Source-field selector
ambiguity and an assertion before save completion were corrected in the harness;
only the successful rerun is acceptance evidence. Phone screenshot inspected.

Open: real-device push delivery and installation; Patch's explicit rule-signal
explanation; real household strategy/provider acceptance; stock/fund feed policies.
Current signal state is a derived mutable latch with immutable quote/rule/decision
and delivery records as evidence; it is not a trade or separate financial plan.

## Grounded Patch investment signals — October 1, 2026

Added the bounded `investment-signals` household fact. Patch on Plan/Investments
now explains the same authorized saved investment evaluations as Plan, ranks met
conditions first, limits narrative detail to three conditions, identifies stale/
unavailable evidence, and directs review to Investments. Full rule/revision/lot/
quote/status provenance accompanies the plain text. Currency formatting handles
minor-unit digits and fractional price precision exactly. No recommendation,
HTML execution, invented tax proceeds, or hosted-model request is involved.

Browser and grant-scoped agent services share the formatter and recheck access
after evidence reads. MCP `read_saved_plan` accepts the intent and returns the same
provenance schema. Foreign household evidence and caller-selected browser household
scope are rejected. The investment route replaces its generic educational stub
with this shared saved-data reader.

Evidence: 27 formatter/household/agent service tests plus 7 MCP handler tests pass;
TypeScript and focused lint pass. Running synthetic browser journey saved a lot,
quote and rule, matched Patch's rendered reply to the local API, asserted zero
hosted-chat calls, verified no-store, expected 400 scope injection rejection,
read-only access, Plan signal deep link/reload and responsive views. Screenshot
`previews/patch-investment-signals.png` inspected. Corrected a draft unit-price
scaling bug before acceptance and classified the deliberately rejected request in
the shared harness. No private household records or real voice synthesis used.

Remaining product gates include real private household strategy and SimpleFIN,
stock/fund source policies, actual device push/PWA/offline acceptance, and full
release image verification. This slice does not close the full product goal.

### Mortgage inspection proximity acceptance — October 1, 2026

- Verified existing Koota segment projection, sample-anchored marker/leader and slope-normal popover placement. Tightened proximity so a nearby segment cannot show a recorded monthly sample more than 32 CSS pixels from the pointer; keyboard remains unrestricted.
- Nine chart-inspection tests and TypeScript pass. Shared browser harness against synthetic household on `/plan` verified line endpoints/interior, marker/leader agreement, tooltip containment at 1456/820/390 widths, corridor dismissal and keyboard Escape. Screenshots inspected at desktop and phone. Initial tablet probe hit fixed bottom navigation; centered plot and reran successfully. Real touch hardware not exercised in this check.

### Original plan located and private application boundary audited — October 1, 2026

Located the complete original Financial OS source outside the repository and
preserved a mode-0600 private copy with SHA-256 provenance. A private index maps
all 33 source sections to existing setup, allocation, debt/mortgage, goals and
investment boundaries. This index is not an import or a claim that financial
values have been mapped. No household database was changed.

A bounded read-only agent verified that setup supports incomplete saved drafts
and tax assumptions support draft status; strategy/goals/rules save active
versions. Existing services can be used after explicit record mapping, but there
is no atomic aggregate draft/import across all domains. Mortgage evidence needs
account/statement links, investment rules need actual lots/assets, and allocations
need resolved target and income-schedule IDs. Do not manufacture ledger facts or
silently promote historical estimates to current balances to satisfy these links.

The current browser verification installation is disposable and synthetic. User
selection of a separate persistent local household installation versus an existing
private installation is pending. Keep this choice separate from in-app SimpleFIN
token entry. Next: resolve installation, map private source values with estimates
and unknowns intact, apply through authorized services, then verify the actual
household workflow. Real acceptance remains open.

### Saved strategy visible before setup completion — October 1, 2026

Removed Plan's all-or-nothing completed-setup gate. The incomplete state now shows
its saved budget, mortgage, debt and investment compositions with a concise setup
callout. No spending hero, implied cash balance or pay-period result is fabricated.
Budget configuration uses the persisted setup draft only when no completed plan
exists. A completed plan's source remains authoritative over later draft edits.
Unknown household currency withholds the budget editor and links to setup.

Eight strategy service/Fate/reference/real-SQLite tests and TypeScript pass. New
shared-harness journey `tools/patch-preview/verify-incomplete-plan.mjs` saves only
household basics via Setup, saves a category allocation via Plan, reloads, and
checks actual SQLite: saved allocation, no completed plan, funds still unknown.
Read-only edit controls are absent. 1180/820/390 screenshots inspected; no overflow
or browser errors on the successful run. Real private installation remains pending.

Verification used a separate disposable Portless instance. Same-checkout vinext
lock prevented the first launch; a small temporary source copy isolated the server.
Initial cache placement caused dependency compilation/resolution failures; corrected
the temporary cache and shared dependency links before the successful run. Failed
runs are not acceptance evidence. No current household data was changed.

### Patch follows the saved strategy before setup completion — October 1, 2026

The shared summary fact now narrates nonempty saved budget allocations when a
completed pay-period plan does not yet exist. It returns household-strategy
revision provenance and explicitly withholds available spending. Empty/missing
strategies retain the prior no-plan response; completed-plan summaries remain
unchanged. Browser and scoped external-agent readers fetch strategy evidence for
this intent. Recognized Plan summary questions use the bounded local reader
directly instead of attempting hosted chat first.

Evidence: 26 dispatcher/browser-service/agent-service tests cover draft strategy,
completed-plan precedence, empty/missing evidence, foreign scope and authorization.
TypeScript passes after correcting a test mock's missing catalog field. Extended
`verify-incomplete-plan.mjs` passes the actual setup-draft -> budget save/reload ->
summary API -> visible Patch response path, asserting no-store, strategy revision,
no hosted-chat requests, persistent unknown funds and no setup completion. Shared
browser screenshot `previews/patch-incomplete-plan.png` inspected; synthetic data,
voice muted, no private inference or personal records used.

### Plan refresh and concurrent budget edits — October 1, 2026

Plan refreshes while visible every minute and on visibility return. Routine
refresh does not replay the entrance transition. Transient failures retain the
last loaded plan with an update warning; authorization failures clear it.
Budget edits capture their starting revision and currency. Incoming updates
retain unsaved fields, announce a newer revision, and stale saves cannot overwrite
it. Cancel and edit again starts from the latest saved budget.

TypeScript and focused lint passed. `verify-plan-refresh.mjs` exercised two editors,
confirmed the stale draft remained intact, checked SQLite retained the newer
amount, and observed a subsequent update without reloading. Screenshot
`previews/budget-refresh-conflict.png` inspected. Failure/auth refresh branches
were not separately simulated in that browser run.

### Retained mortgage inspection browser regression — October 1, 2026

Promoted the temporary geometry acceptance into the shared harness as
`verify-mortgage-inspection.mjs`. Current synthetic running Plan passed at
1456/820/390 widths: endpoint/interior pointer inspection, 32px sample proximity,
leader-marker agreement, chart-contained popover, distance dismissal, and
keyboard Home/Escape. Phone screenshot inspected; captures retained under
`previews/mortgage-line-inspection-*.png`. Nine behavior geometry tests also pass.
This is browser pointer/keyboard evidence, not real iPad touch acceptance.

### Patch identifies unapplied budget changes — October 1, 2026

Shared bounded summary dispatch now warns when the saved household strategy
revision differs from the completed paycheck's selected proposal. Reviewed amounts
and their provenance remain unchanged; Patch does not imply a budget save applied
those changes. Completed-plan summaries also reject foreign strategy scope.

22 dispatcher/plan-fact tests pass, including matching revisions, no allocation,
unchanged reviewed amounts/provenance and foreign scope. TypeScript and focused
lint pass. Running synthetic browser checked the actual summary endpoint and
visible Explain my plan response with zero hosted-chat calls; screenshot
`previews/patch-budget-review-warning.png` inspected. Initial browser attempt
waited on an outdated exact callout-text precondition and timed out; corrected
probe verified the actual API and rendered response. No financial records changed.

Read-only audit also identified parallel legacy review savings and strategy reserve
inputs. Their amounts cannot safely be deduplicated merely because they match;
source/goal identity and explicit migration behavior are required before changing
that arithmetic. This remains a connected-strategy follow-up, not a proven formula
bug for distinct allocations.

### Original household values mapped privately — October 1, 2026

Created a mode-0600 source application draft outside the repository, alongside the
previously indexed original source. Validated source SHA-256 and internal salary /
category arithmetic without changing a household database. It separates recurring
percentage targets, monthly fixed targets, historical estimated balances, missing
statement/payroll/tax evidence, and conditional proposals. Destination IDs, current
funds, start dates and unresolved schedules remain unset. This is deliberately not
a service payload or completed import. Real installation selection remains pending.

The mapping revealed a concrete editor gap: the strategy service accepts percentage
rules but the Budget editor could only create fixed rules. A bounded implementation
is underway to expose amount type, gross/net basis and income linkage using existing
primitives. No original private amounts or records are used in public fixtures.

### Budget can author pay percentages — October 1, 2026

The Budget editor now creates fixed or percentage allocations, selects gross or
confirmed-net basis, and binds a configured income source. Payroll withholding is
available for reserve/investment destinations and enforces gross basis. Invalid,
blank and out-of-range rates remain blocked through unrelated field edits. No
payment cadence or exact-domain arithmetic changed. Root replaced new percentage
casts with discriminant guards. Existing custom-category destinations now show
their label instead of an empty selector.

15 domain/service tests and TypeScript/lint pass. Shared browser journey
`verify-budget-percentage.mjs` creates a synthetic gross-pay percentage, rejects an
invalid rate after a label edit, saves/reloads it, and verifies exact basis points,
basis and income linkage from SQLite. Read-only edit controls are absent. Phone
capture exposed overlapping media-query precedence keeping two cramped columns;
made the tablet interval disjoint and verified the single-column phone layout on
a subsequent successful run. Screenshot `previews/budget-percentage-phone.png`
inspected. Real household values were not installed; private mapping remains draft.

### Gross-pay strategy connected to reviewed paycheck evidence — October 1, 2026

Added optional exact pay-stub gross evidence to paycheck configuration, domain
review serialization and storage. Setup salary estimates are never substituted.
Persisted gross now supplies both allocation preview and rebase; missing gross,
including payroll-only rules, keeps the strategy unavailable and Apply disabled.
Completed reviews can add previously absent gross only with unchanged source,
savings and setup revision. That amendment preserves original completion,
allocation and proposal, increments review revision and records a dedicated audit.
Replacing known completed gross remains outside this addition path: it requires
an explicit correction/invalidation workflow rather than silently staling a proposal.

27 domain/parser/storage/service/Fate tests and TypeScript pass. Focused lint exits
successfully with existing lifecycle/control-regex warnings; not a clean-wide-lint
claim. Shared synthetic browser journey `verify-paycheck-gross.mjs` now proves:
missing gross -> disabled Apply -> evidence-only completed review update -> exact
percentage proposal -> reload and SQLite verification, preserving net deposit.
Actual UI inspection caught and fixed the missing-evidence action being hidden
behind a nonempty unresolved entries array. A second visual check caught summary
using historical review allocation while the chart used the selected proposal;
both now use the saved proposal baseline, asserted against persistent values.
Screenshot `previews/paycheck-gross-evidence.png` inspected after waiting for the
loaded saved-allocation panel (an earlier capture was only a loading frame).

Initial fixture attempts correctly blocked for missing next payday / overdue
obligation. Final journey uses a dated synthetic percentage rule on the obligation
due date with a known next payday; it does not bypass those safeguards. No real
financial data, provider claim, trade or money movement occurred. Phone/iPad
acceptance of this new evidence form and correction of already-known completed
gross remain follow-up gates. The full product goal remains active.

### Confirmed paycheck evidence → mortgage projection — October 1, 2026

- Saved percentage mortgage allocations now resolve against effective completed
  paycheck evidence, scoped to the authorized household. Same-day deposits for
  the same income source aggregate with exact arithmetic; missing gross on any
  constituent keeps gross unresolved. Corrected/superseded sources are excluded.
- Future unobserved income remains unknown; observed evidence is never repeated
  into future pay periods. Domain, storage, and service checks cover those limits.
- Full regression: 973/973 tests pass; TypeScript passes. Updated six stale
  migration-manifest assertions and removed a timestamp-order assumption from
  the agent import provenance test (both actors remain explicitly checked).
- Running synthetic browser verification:
  `tools/patch-preview/verify-mortgage-paycheck-evidence.mjs` saves a finite
  percentage rule, checks the exact dated contribution in Plan's mortgage payment
  schedule across reload, and restores the original fixture strategy with a
  revision guard. Screenshot inspected: `previews/mortgage-confirmed-paycheck.png`.
- This verifies the connected synthetic slice, not real household installation,
  provider connection, or full-product acceptance. Credit-card percentage
  projection evidence remains a follow-up consumer gap.

### Confirmed paycheck evidence → credit-card payoff — October 1, 2026

- Credit-card percentage payments consume the same effective completed paycheck
  bases as mortgage projections, after household authorization. Exact finite
  observed payments resolve; future missing bases and ambiguous duplicate bases
  remain unavailable. Unrelated sources/currencies do not break fixed rules.
- Domain/storage-backed service tests cover these cases. Full regression passes
  976/976; TypeScript passes.
- Browser acceptance `tools/patch-preview/verify-credit-card-paycheck-evidence.mjs`
  verifies the saved percentage payment and payment date in Plan across reload.
  The screenshot `previews/credit-card-confirmed-paycheck.png` was inspected:
  payment, monthly interest and remaining balance agree, with no invented payoff
  date after the finite schedule ends. The verifier restores the original
  strategy under a revision guard; its dedicated synthetic card remains a fixture.
- Real account connection, private installation/application and complete product
  acceptance remain open. Pi Durable was researched as a possible future Patch
  harness; no dependency/runtime change was made. OpenWorkflow continues to own
  existing durable financial jobs.

### Connected-account authorization refresh — October 1, 2026

- A current connection metadata refresh returning 401/403 or a foreign household
  now clears connection observations, the unsent setup token and linking form.
  Accounts clears editable state, checks its canonical session, and holds a
  reconnect screen until explicit retry rather than remounting a failing panel.
- Temporary status failures retain prior observations with a visible error.
- Extended shared `verify-account-connections.mjs` passed: unsent synthetic token
  removal, metadata removal, all three definitive rejection paths and bounded
  polling, alongside existing claim uncertainty/no-retry and responsive checks.
  Screenshot `previews/account-connections-access-cleared.png` inspected.
- Provider claim responses in this browser journey are intercepted synthetic
  responses; it does not establish real linking or consume a SimpleFIN token.

### Connected balance adoption and durable Patch — October 1, 2026 (in progress)

- Setup now offers explicit fresh mapped checking/savings balance choices.
  The choice replaces the draft's available funds and records its observation
  provenance; it does not sum accounts or automatically apply later syncs.
  Completing setup remains the separate action that publishes the Plan snapshot.
- The route refreshes candidates after saving currency/timezone, clears household
  state on authorization loss, and reuses a request ID for retries of the same
  draft/revision. Server receipts bind observed adoption to actor, account,
  balance kind, source snapshot and expected revision.
- Focused setup client/service tests pass, but the new browser persistence and
  read-only journey remains in progress. This is not real SimpleFIN acceptance.
- The user has since authorized Pi Durable implementation for Patch. Pinned
  pi-durable, pi-ai and chord 0.99.2 dependencies are installed; the agent runtime
  is under construction, superseding the earlier research-only note above.
  Shared tool authorization, durable recovery, single concurrent inference,
  cancellation, reconnect and private backup coverage remain verification gates.
  No live inference request is authorized while the operator's hold remains.
- Existing HTTPS setup route returned 200. Escalated listener checks confirmed
  the app and shared Portless proxy were running; no restart/trust change occurred.

### Patch storage backup integration — October 1, 2026

- Pi Durable now uses the existing private application SQLite file with its own
  schema tables and FULL synchronous writes. No separate conversation sidecar is
  required by this integration.
- Extended the encrypted backup/restore test with real Pi SqliteStorage:
  application records, a queued OpenWorkflow run, and a Pi conversation/entry
  coexist and restore together. Backup runs while the Pi connection remains open
  so committed WAL data is covered.
- Backup validation checks the Pi table set when its schema metadata exists.
  A missing document-revisions table prevents publishing an incomplete artifact.
- All seven backup tests pass; TypeScript passes at this checkpoint. This proves
  storage coexistence and backup preservation, not agent-task crash recovery,
  stream reconnection, current authorization or live inference readiness.

### Observed balance browser acceptance — October 1, 2026

- Shared verifier `tools/patch-preview/verify-setup-observed-balance.mjs` passed
  against the running authenticated app and actual SQLite/Fate service: explicit
  available-balance selection, exact amount and source/date preserved on reload,
  manual amount edit clearing provenance, and read-only UI/server denial without
  mutation. The original synthetic setup was restored with a revision guard.
- Inspected `previews/setup-observed-balance-observed-balance-5020d192.png`:
  selected observation, saved source, household-local date and updated preview
  agree. This is synthetic provider staging, not a real SimpleFIN connection.
- Browser debugging found and fixed a runtime async wrapper around a synchronous
  plan read and an incorrect SQLite setup-receipt revision decoder. The latter
  now has a real reopen-and-read regression test.
- Restarted only the stale app through the existing shared Portless proxy,
  preserving the fixture and canonical HTTPS URL. No trust changes were made.
- Integrated regression now passes 992/992, including Pi crash/replay tests and
  the new savings-intent domain coverage. Savings UI acceptance and Patch's
  actual browser streaming journey remain separate open gates.

### Patch integration review — October 1, 2026

- Rechecked TypeScript successfully and reran the seven encrypted backup tests;
  all pass against the current shared worktree.
- Corrected PRIVATE-INFERENCE.md to describe server-persisted Pi conversations,
  scoped request receipts, shared SQLite backups and the remaining visible-history
  acceptance gap. Deterministic local fact replies remain distinct from model
  conversation entries.
- Review found missing fresh authorization checks on initial snapshot and
  completed/replayed text emission, plus an unverified generation deadline.
  Assigned both to the durable-runtime implementor with regression coverage.
  Browser acceptance remains open; no live inference requests are authorized.

- Added `packages/agent/private-model-fetch.ts` to preserve redirect refusal,
  a 2 MiB streamed response bound, cancellation and sanitized transport failures
  during the Pi migration. Four focused tests pass. Runtime wiring and explicit
  provider retry/deadline configuration remain with the Patch implementor.
- Source audit found generated sale comparisons use generic goal snapshots but
  omit the saved investment-coverage policy and linked mortgage evidence.
  Assigned a bounded connection preserving immutable historical comparisons and
  distinguishing single-sale economics from aggregate household coverage.

- Root reran the current Pi runtime and private transport suites together:
  14/14 pass, including replay authorization and real process-crash recovery.
  Transport errors now also redact provider error bodies before SDK/engine
  persistence. Deadline/disconnected-client and visible-history browser gates
  are still in progress.
- Wired generated comparisons to the existing saved coverage service in the
  application runtime. The implementation's integration fixture and immutable
  evidence coverage remain under development; this is not yet product acceptance.
- Savings browser preparation encountered a legitimate overdue-obligation block,
  then a transient duplicate-import failure during concurrent source edits. The
  import was corrected and `/plan` again returned HTTP 200. The fixture strategy
  was restored with a revision guard; actual savings UI acceptance still needs
  its successful rerun.

### Patch configured-provider transport proof — October 7, 2026

- Read-only UI tracing confirms both the floating assistant and Plan helper post
  to `/api/assistant/chat`; the authenticated route reaches the durable Pi runtime.
  Server configuration reads the exact operator base URL, model ID and mounted
  key file. Pi uses the OpenAI-compatible chat-completions API and the private
  fetch wrapper; browser code never receives endpoint credentials.
- Added a configured-provider runtime test with a synthetic SSE response. It
  exercises the Pi provider, endpoint path, bearer header, selected model and
  streamed assistant text without opening a socket or contacting the operator.
  The focused Pi runtime, private fetch and model-config suites pass 24/24.
- The local hookup is implemented. Live compatibility, container ZeroTier route,
  exact served model identity and latency remain unverified because the explicit
  operator inference hold is still active. Do not send requests until released;
  after release, verify using synthetic household data and one session only.

### Saved coverage in sale comparison UI — October 1, 2026

- Added a shared `SaleMortgageCoverage` composition to new and recorded sale
  estimates. It identifies whether the lot/rule participates in the saved policy,
  labels aggregate selected-holdings coverage separately from single-sale
  proceeds, and retains the comparison's captured strategy/date context.
- The saved policy's goal is selected automatically in the alternative comparison;
  other goals remain available for explicit exploration. Older comparisons without
  captured coverage do not acquire today's policy retroactively.
- Focused UI lint and TypeScript passed at this checkpoint. The existing HTTP
  comparison and receipt tests pass, but the implementor is still adding stronger
  statement-principal and per-lot provenance cases. Actual rendered comparison,
  responsive inspection and persistence acceptance remain open.

### Savings browser persistence and Patch regression findings — October 1, 2026

- Root drove the savings choice through actual UI Apply, opened Saved allocation,
  reloaded and checked the exact linked treatment through both authorized service
  and a fresh SQLite read. The previous visibility timeout was a collapsed
  disclosure in the verifier, not a failed save. Updated that interaction and
  simplified the product's savings-choice explanation.
- The final Plan/Patch summary assertion is still open: accumulated overlapping
  reviews in the shared synthetic fixture correctly make combined spending
  unavailable. Assigned an isolated fixture rerun instead of bypassing the
  financial completeness guard. Original budget restored by revision guard.
- Root's newer Pi regression run exposed missing user messages in history and a
  disconnected deadline/gate cleanup failure (12/15 pass at that point). The
  implementor owns repairs before browser acceptance; the earlier 14/14 result
  does not cover these newly added cases.
- Single-sale goal comparisons now use the selected mortgage's statement
  principal; missing statements show an explicit unavailable state. Root fixed
  the UI explanation for that state and ran five targeted sale tests successfully.
  TypeScript passes at this checkpoint.

### Patch lifecycle repaired by lead review — October 1, 2026

- Restored the disconnected-generation deadline regression and added an active
  runtime shutdown regression. Shutdown now drains Pi before releasing tracked
  inference reservations; it no longer clears the map before cleanup can use it.
- Response cancellation marks the transport closed without disabling the task
  deadline. Completion/event callbacks no longer enqueue into a canceled stream
  or race to append text after the persisted answer has completed delivery.
- Verified installed Pi's conversation abort waits for idle. Failed cancellation
  retains the inference reservation until task settlement or runtime shutdown,
  rather than admitting another generation while cancellation is uncertain.
- The runtime's 11 tests pass; full integrated suite passes 1,001/1,001 and
  TypeScript passes. Synthetic actual-provider/browser streaming and restored
  visible history remain the next acceptance gate; no operator inference used.

### Patch interrupted-history recovery — lead follow-up

- Actual Pi context inspection showed model-facing history filters aborted and
  failed answers. Visible conversation restoration now reads active entries while
  honoring explicit context omissions/replacements, and returns an incomplete
  reason for interrupted, aborted, failed or length-limited answers.
- Added persisted faux-provider regressions for length, aborted and error replies:
  runtime suite 14/14 and TypeScript pass. Client status mapping and running-browser
  acceptance remain open; the current isolated UI fails before reaching the chat
  endpoint, so no live-model or completed product claim follows from these tests.
- Streaming completion now also checks the persisted assistant stop reason: a
  length-limited answer cannot emit a successful completion merely because Pi's
  submission settled. All three incomplete-answer tests assert stream failure as
  well as preserved history status; 14/14 still pass.
- Full integrated suite after the interrupted-history/stream-completion fixes:
  1,004/1,004 pass (`/tmp/yacht-pi-history-integrated.log`). Browser acceptance
  remains open independently of this result.
- Browser diagnosis correction: a current isolated run reached the synthetic model
  (two requests, one shared saved-plan tool call, one completed answer). The
  earlier no-request observation was stale; a subsequent run encountered an
  expired five-minute test Access cookie. The verifier owner refreshed that
  fixture login and is rerunning. This is not yet full browser acceptance.
- Stop now captures its active reservation before awaiting Pi cancellation and
  only removes that same entry afterward, preserving any newly admitted turn.
  Actual runtime regression verifies another principal cannot cancel a response,
  the original inference stays occupied after denial, and authorized cancellation
  permits a same-conversation follow-up. Runtime 15/15 and TypeScript pass.

### Savings replacement connected-browser acceptance

- Clean synthetic review: chose the named USD100 budget reserve instead of the
  review's USD200.25 savings target. Actual UI save, reload, authorized Fate read,
  fresh SQLite read and grounded Plan summary retained the explicit treatment.
- Plan displayed USD900 available; after expanding View data, the same persisted
  state showed Reserves USD100 and Flexible USD900. Reserved USD0 in the summary
  is the obligations-only figure. The final verifier disclosure correction was
  checked separately against that persisted browser state, not represented as a
  second full clean run.
- Lead inspected `previews/paycheck-savings-final-plan.png`: allocation values are
  visible and the empty mortgage gap is removed. Mortgage wrappers now follow
  intrinsic content height; empty layout Items do not occupy grid slots.
- A further small cleanup hides the empty Commitments panel and the redundant
  allocation-table caption while retaining an accessible table name and CSV title.
  This last cleanup still needs a running-browser visual check.
- Early Stop exposed a Pi boundary: before its partial-message commit, there can
  be no assistant entry at all. Stop now appends a display-only cancellation event
  anchored to the affected turn; it contributes no fabricated model message.
  Empty incomplete messages also remain visible in history. The real runtime
  cancellation regression verifies restoration before first output; 15/15 tests
  and TypeScript pass. Clean browser acceptance is rerunning against this fix.
- No-model browser fallback passed independently: chat returned 204, authorized
  deterministic Plan facts rendered, and no model endpoint request occurred.

### Patch durable browser acceptance — October 1, 2026

- The delegated clean synthetic browser run passed authenticated durable chat,
  the shared `read_saved_plan` tool, transcript restoration after reload, and a
  follow-up on the same conversation. Model credentials remained server-side.
- Stop canceled upstream generation; stopping before first output and reloading
  restored a visibly incomplete reply. Evidence: `previews/patch-durable-transcript.png`.
- The final backend runtime suite passed 15/15 and TypeScript passed. The prior
  full-suite result predates the final early-Stop fix and is not a new full-suite
  acceptance claim. Both isolated Portless fixtures were stopped afterward.
- Live operator inference remains on hold; no private financial data or operator
  model endpoint was used for this acceptance.
- Subsequent integrated one-shot regression passed 1,005/1,005, including the final
  early-Stop fix (`/tmp/yacht-product-integrated-final.log`).

### Generated coverage runtime diagnosis — October 1, 2026

- The synthetic database's newest generated comparisons still reported
  `sale-tax-goal-v1`, without saved mortgage coverage, although the current service
  implements `sale-tax-goal-coverage-v2`. The running Vite process used the correct
  checkout but retained the older service. Restarted only that app via the existing
  Portless proxy, preserving the synthetic database and identity issuer.
- Browser acceptance is rerunning against the restarted service. Historical v1
  records remain unchanged; they must not acquire today's coverage retrospectively.

### Generated sale and saved mortgage coverage — browser accepted

- The restarted service persisted `sale-tax-goal-coverage-v2`; a fresh read-only
  SQLite inspection confirmed the coverage evidence and result fields.
- Actual UI generation selected the saved goal, used the linked statement
  principal instead of the generic goal target, and rendered the single-sale
  proceeds separately from aggregate mortgage/reserve/shortfall amounts.
- Updating the synthetic quote and reloading retained the exact historical
  comparison. Read-only estimation returned a transient result and created no
  comparison. Saved strategy and goal revisions remained unchanged.
- Lead inspected `previews/generated-sale-coverage-1180.png` and
  `previews/generated-sale-coverage-390.png`. The phone presentation is dense but
  contained; this is desktop browser emulation, not real iPad/phone acceptance.
- Verifier corrections target the intended historical summary and actual displayed
  allocation metrics. They retain the separate single-sale versus aggregate
  proceeds check. No private data, provider connection or live model was used.

### 2026-10-02 — persistent private local production and synthetic staging

- Added an operator launcher for a separate production release at the Portless
  `yacht-club-live` origin, with stable household identity, passkeys, encrypted
  provider credentials and SQLite outside the repository. No demo seed, inherited
  model configuration or private records enter the build. Staging remains synthetic
  and disposable; the browser harness rejects private environments before launch.
- Added explicit Alpaca IEX stock/ETF symbol mappings and server-only credential
  configuration through the app. Latest trade observations retain provider time
  and provenance; IEX is not consolidated market coverage. Existing BTC mapping
  remains supported. No real Alpaca credential or stock observation was used.
- Production build, TypeScript, focused lint/format and 28 focused auth, credential,
  provisioning and encrypted-backup/restore tests pass. Production staging browser
  verifies WebAuthn registration/authentication/logout, secure cookies, real public
  BTC persistence, explicit stock mapping reload, paused state and read-only access.
  Desktop/tablet/phone captures inspected. SimpleFIN browser journey verifies the
  synthetic claim boundary, token clearing, uncertain results, mapping/status UI
  and independent authorization-denial cases. Fixed test refresh metadata loss.
- Private instance is running and first-use sign-in is open for human passkey
  enrollment. No real bank token consumed, private strategy applied or real account
  imported. Those remain acceptance gates, along with real Alpaca coverage and
  remote Cloudflare deployment. See LOCAL-PRODUCTION.md for the migration runbook.

### 2026-10-02 — clear SimpleFIN linking and private strategy application gate

- The owner connection form now links directly to SimpleFIN Bridge for bank
  management and its setup-token flow. First-use sign-in names the installation's
  code rather than an unexplained code from a person who configured the device.
- Updated synthetic browser journey passed token clearing, uncertain no-retry,
  queued/complete status, independent permission-denial cases, hosted-link hrefs
  and new-tab behavior. Phone form capture inspected; TypeScript and focused
  lint/format pass. Seventeen durability/source tests prove daily scheduling,
  restart receipts, quota accounting, partial sync and retained source revisions.
- Read-only public-schema audit found no original private-plan application
  adapter. The external draft remains distinct from service requests. Apply it
  through existing owner-authorized APIs after enrollment and explicit reference
  mapping: setup/income/obligation IDs, accounts and mortgage evidence, goals and
  reserves, committed strategy, actual investment lots/rules, tax evidence.
  Preserve unknowns and conditional proposals; do not require re-entry of
  established intent or write directly to SQLite. The audit read no private
  values. This remains an unfinished implementation gate, not a direction question.

### 2026-10-02 — original-plan preparation and editable setup preview

- Added a pure bounded source-to-draft preparer and owner-only private-file CLI.
  Historical gross and source-context currency stay estimated; unknown dates,
  balances, deductions and references are not fabricated. Monthly category amounts
  require a monthly schedule. Ten synthetic invariants pass; stdout never echoes
  source labels or amounts. Prepared strategy remains distinct from activation.
- Setup now loads a versioned file into an unsaved editable preview. It rejects
  imported account-balance provenance, oversized and malformed files, and hides
  the action from read-only users. Friendly validation errors preserve edits.
- Unresolved income candidates retain source gross values and confidence until
  the owner explicitly supplies a schedule and adds them. Date/day controls start
  blank; generated income IDs are new record identities, not guessed account refs.
  Gross setup can now capture deductions, including known zero, without changing
  the source gross estimate. Multi-row total replacement is disclosed; unlike
  currencies and over-cap additions are blocked. Imported first-use previews
  suppress step/Enter autosaves while retaining explicit Save setup behavior.
- Existing synthetic setup browser journey passes import/discard, invalid-file
  preservation, explicit save/apply/reload, read-only denial and responsive checks.
  Root inspected light desktop and dark phone/tablet captures against board 08's
  hierarchy. TypeScript and formatting pass; focused lint reports existing effect
  warnings in SetupFlow. This is desktop browser emulation, not native-device proof.
- The extended journey additionally passes first-use import/no-autosave/explicit
  save/reload and known/estimated income review, blank-date gating, deductions and
  estimate retention. New pending-income phone/dark and desktop/light captures
  were inspected directly; duplicate disabled manual-add buttons were removed.
  Twelve existing setup/provisioning tests also pass, including single subtraction
  of gross deductions and stable installation identity/encryption across restart.
- Prepared the original private source outside the repository without database
  writes. Empty reference mapping does not constitute an applied household plan:
  resolving original inputs in-app, connecting actual accounts, activating the
  complete strategy and verifying the connected product remain open gates.
- Published the verified setup/import wave to the private production installation.
  Production build and emitted shared-SQLite worker start/stop check pass; public
  readiness returns 200. The local auth status now reports a registered passkey
  and no available first-use bootstrap. No private account payloads were fetched
  for this acceptance check; real synchronization and strategy application remain
  unverified.

### 2026-10-02 — setup completion and legacy time-zone recovery

- Removed routine expected-payday explanation from First plan. Initial setup now
  explicitly saves and continues to Accounts when none exist; Finish setup resumes
  the draft. The server blocks initial completion without an account. Existing
  completed plans are preserved. A scoped account-count query avoids loading
  financial records merely to determine onboarding readiness.
- Reproduced the private Plan failure through fixed UI-label checks: an unsupported
  saved zone threw during current-day projection. Strict zone validation now guards
  saves and completion, with explicit device-zone correction in Setup. Legacy
  snapshots retain their source and validated calendar-based arithmetic; reading
  them does not reinterpret instants, rewrite storage, or request a current
  allocation using an invalid zone. Safe diagnostics report only code locations
  and error kind, never request payloads or record values.
- Twenty-eight focused domain/service/storage tests and TypeScript pass. The shared
  synthetic setup browser journey passes import/discard, save/reload, invalid-zone
  correction, account-before-completion, account creation/resumption and read-only
  denial. Desktop/light and phone/tablet/dark captures inspected; these do not
  establish native-device acceptance. Full strategy activation and real-provider
  product acceptance remain unfinished.
- Final private production build is running. Authenticated Plan displays the
  time-zone correction and neither reconnect nor internal-server-error UI. Verified
  only fixed labels; no financial values captured or private records mutated.

### 2026-10-02 — original budget review without amount re-entry

- Preparation now retains valid unresolved allocations and monthly categories as
  bounded budget candidates. No destination, income-source ID, schedule or date
  is inferred. Strict parsing rejects duplicate keys, unsupported funding,
  oversized labels/amounts and malformed rows atomically. Resolved mapping output
  remains separate. Regenerated the original private preparation file outside
  the repository without logging amounts or writing the household database.
- Plan's owner-only Load saved budget opens one local review queue inside Budget.
  Resolve destinations and dates, then add rows to the unsaved draft. Monthly
  category amounts retain their cadence; percentages select an income source.
  Occupied destinations and currency mismatches block adding. Remaining candidates
  block Save until resolved or explicitly discarded; Cancel preserves the saved
  strategy. Existing allocations and investment coverage are retained through the
  existing authorized revision/idempotency save boundary.
- Thirty-six focused preparation/strategy/service/storage tests, TypeScript,
  scoped lint and formatting pass. The shared synthetic budget browser journey
  passes malformed-file rejection, no save on load, cancel, explicit resolution,
  actual phone-width Add, pending gating, save/reload, append preservation and
  read-only hiding. Root inspected light desktop/tablet and dark phone captures
  against existing form grammar. Viewport emulation is not native iPad proof.
- This removes an import barrier, not the remaining whole-product acceptance
  gates. Tax assumptions, sell rules, reserves/goals and other original sections
  still need complete review/application integration; actual provider/account
  reconciliation and private strategy activation remain unverified.
- Published the production build and verified the authenticated private Plan
  exposes Load saved budget without reconnect/server-error UI. Read only fixed
  labels; no private values were captured and no household strategy was applied.

### 2026-10-02 — first connected accounts and mortgage read recovery

- Imported accounts can create their local counterpart inline with source name
  and currency prefilled and an explicitly chosen kind. The mutation returns its
  exact account ID, selects it, and leaves mapping as a separate explicit action.
  No household is inferred or changed; creation reuses transactional receipts.
- A new provider transaction ID requires a matching active unpaired prior source
  or an explicit Separate transaction decision when replacement candidates exist.
  The server rechecks inside the write transaction; shared HTTP/MCP boundaries
  enforce the same rule. Historical receipt replay remains compatible. Mapping
  revisions do not hide eligible earlier observations in the same account scope.
- Legacy invalid time zones no longer turn mortgage reads into misleading input
  validation/reconnect errors. Stored terms/statements stay intact; date-dependent
  assessments remain unavailable until the explicit Setup time-zone correction.
  Actual authentication errors retain sign-in actions; other read failures retry.
- Forty focused storage/service/HTTP tests and TypeScript pass. The shared
  synthetic mapping journey passes create/select/map/reload, same-ID and changed-ID
  corrections, explicit separate-entry import, exact effective ledger totals,
  provenance and owner/read-only/missing-session boundaries. Root inspected
  desktop/light and phone/tablet/dark forms and review captures. These are browser
  emulations, not native-device acceptance. Initial journey failures were stale
  selectors and cached staging server modules; the finalized clean-start journey
  passes without forced clicks or manually repairing selection.
- Private provider reconciliation and full original strategy activation remain
  user-controlled acceptance gates; tests never use the private installation.
- Published this wave to the persistent local production installation. Build and
  worker verification passed; authenticated fixed-label checks show Plan without
  the old mortgage/reconnect error and Accounts with Create account instead of
  No USD accounts. No private values were captured or household records changed.

### Next connected investment slice — Robinhood activity import

Visual contract for file review: board 10 (`10-investment-decisions.png`,
1536×1024) supplies the page hierarchy and compact action cluster, not an existing
broker-import state. The review opens below the Investments heading, before
holding decisions, using one Surface with approximately 16–24px insets and shared
44px controls. Source activity uses the shared sticky-header table with CSV icons;
50 visible rows per page bound DOM work. Phone keeps controls in semantic order
and scrolls the table horizontally rather than shrinking exact values. Pair dark
phone/tablet and light desktop captures. Intentional difference: this wave reviews
activity only; no generated chart, tax basis or active holding is fabricated.

- Current Investments supports manual acquisition lots, not Robinhood CSV
  import. Generic cash-ledger CSV cannot represent holdings or remaining tax lots.
- Build a reviewed brokerage file importer from a verified format fixture. Keep
  raw source rows/files private and immutable with transactional receipts. Distinguish
  purchases, sales, reinvestments, fees, corporate actions and transfers. Reconcile
  remaining quantities and basis; unknown lot allocation stays unresolved rather
  than guessing FIFO. Add preview/cancel/explicit-commit/replay/correction evidence
  and cross-check resulting holdings against a current source statement.
- Robinhood's official account activity report exports brokerage/retirement
  activity as CSV and excludes crypto/futures/spending. Export/schema coverage
  and the in-app import flow remain unfinished; no new provider dependency selected.

### 2026-10-02 — Robinhood source-file review

- Added a bounded exact activity parser and an owner/editor Investments action,
  Review Robinhood CSV. Headers are matched by name, reordered/extra columns and
  original cells are retained, and dates use physical source line numbers.
  Quoted multiline fields, fractional shares, signed USD cents and subcent prices
  retain exact arithmetic. Malformed dates/grouping/signs, oversized fields/files,
  duplicate headers and numeric overflow bounds are checked. Unknown/suppressed
  events require review; no disposal policy, acquisition basis or source IDs are
  invented. Public format evidence is community parser documentation, not an
  official Robinhood schema contract; actual operator export coverage is pending.
- Browser-memory preview renders source strings as escaped DOM text and sends no
  file contents to server APIs. Fifty visible rows bound table rendering; shared
  sticky-header copy/export uses all parsed source rows rather than only that page,
  including formula-injection protection. Invalid replacement preserves the prior
  preview; closing/reloading clears it. This is evidence review, not a committed
  import or active holdings; there is intentionally no Save/Import action yet.
- Nine focused parser/CSV tests, TypeScript and scoped lint pass. Extended the
  existing investment browser harness with an optional Robinhood slice; it passes
  source export/copy equality, XSS-safe DOM, pagination, no mutation/file-body
  transmission, unchanged investment-lot count, cancel/reload, invalid-file and
  read-only behavior. Root inspected light desktop and dark phone/tablet captures
  against board 10's control/table grammar; the review is a new state rather than
  the board's holding decision. Native-device and full investment-suite acceptance
  are not claimed. The first privacy assertion incorrectly treated Fate POST reads
  as mutations; corrected operation-kind assertions pass.
- Required next: private immutable activity staging with account-scoped permanent
  receipts, explicit asset mapping and exact acquisition/disposition reconciliation.
  Existing investment_lots represent original quantities; all current holdings,
  rule/sale evaluations and coverage must consume confirmed remaining quantities
  and basis before an imported acquisition can become active. Ambiguous sales,
  transferred opening positions and corporate actions must block affected exposure
  rather than silently choosing FIFO or ignoring missing history.
- Published the review wave through the canonical private production launcher.
  Production build and worker verification passed; authenticated fixed-label
  checking confirms Review Robinhood CSV is visible. No private file was loaded,
  account values read, or household record mutated by the publication check.

### 2026-10-02 — Saved Robinhood source reports

- Extended Investments source review with explicit USD investment account selection,
  Save report and Saved reports restoration. Pending raw source lives only in the
  private existing SQLite file after explicit Save. List queries expose metadata;
  raw bytes require an authorized detail request. No offline plaintext persistence,
  hosted-model request or financial lot/ledger activation was introduced.
- Migration 37 preserves immutable source and request receipts. Account + exact
  source digest permanently deduplicates repeated uploads; same request with changed
  payload conflicts. Current owner/editor membership and account household/kind/USD
  are rechecked inside the transaction containing source, receipt and audit. Unknown
  but parseable events remain staged; invalid/empty reports fail. Raw source is never
  rewritten, and audit/errors contain no financial payload.
- Added pure exact remaining-lot projection using explicit sale quantities and
  allocated basis. Mixed scales and scale 18 use BigInt; oversells, unknown lots,
  currency/basis mismatches and incomplete full disposals fail. Fully exhausted lots
  are excluded. This foundation does not choose FIFO, infer basis, or yet feed the
  active investment book. API: projectRemainingInvestmentLots({lots, allocations}).
- Focused domain/storage/service/Fate/runtime checks pass; full TypeScript passes.
  Scoped new-code lint/format pass. Extended the shared Robinhood browser journey:
  explicit save, reload/reopen, full raw source equality, duplicate receipt handling,
  unchanged active lot count, pre-save privacy, XSS-safe DOM, table copy/export,
  invalid-file preservation, read-only hiding and three responsive theme captures
  pass. Storage reopen, transactional rollback and authorization tests use real
  isolated SQLite. Root inspected board 10 plus light desktop/dark phone captures;
  this is a source-review state, not a claim of full investment decision fidelity.
- Next: account/asset mapping and reviewed acquisition/disposition application;
  current quantities and remaining/adjusted basis must feed ALL rules, sale planning,
  plan reads and mortgage coverage. Overlapping report rows lack guaranteed provider
  event IDs, so source-file dedup does not replace event reconciliation. Corporate
  actions, transfers and sales without lot allocation stay unresolved. Native iPad,
  actual private export compatibility and full holdings activation are not yet proven.
- Published via the canonical private production launcher. Build and worker bundle
  verification pass; authenticated fixed-label checking confirms the review source
  picker loads and saved-report loading reports no error. No private source file,
  financial values or household mutation was part of that publication check.

### 2026-10-02 — Reviewed Robinhood holdings activation

- Migration 38 stores immutable reviewed sale allocations, activation receipts and
  account-scoped first-report evidence. Strict review requires asset mappings,
  explicit sale-to-purchase quantities and basis, and acquisition-basis confirmation.
  No FIFO, provider event ID, account tax classification or corporate-action handling
  is inferred. Source reports and acquisition quantities remain unchanged.
- The current investment book now projects remaining shares/basis centrally. Fully
  sold lots and their current rules leave the active book; original lots and recorded
  decisions remain accessible as evidence. Pre-disposition basis metadata becomes
  stale; activation creates the remaining-basis overlay after allocations within
  the same transaction. Consumers use the shared projection, including signals,
  sale estimates and mortgage coverage. Unavailable signal latch history is retained.
- Bounded implementors delivered domain review, activation storage and current-book
  integration tests; root integrated existing Fate endpoint/client, runtime, migration
  and Investments review UI. Native Node tests demonstrate exact partial/full
  dispositions, canonical replay, conflicts, rollback, reopen, roles and household
  isolation. TypeScript and scoped new-code lint pass. Existing affected investment,
  tax, signal, coverage and runtime checks pass (32 tests).
- Extended the existing synthetic Robinhood browser journey with source save,
  two-lot full/partial sale allocation, activation, exact immutable raw evidence and
  current 5-share/50-dollar basis after reload, plus read-only hiding. Responsive
  1180-light, 820-dark and 390-dark captures were inspected; root corrected field
  alignment and repeated singular labels. Native-device acceptance remains open.
- First report only: incremental imports, transferred opening holdings, corporate
  actions, wash-sale basis and actual private-export compatibility remain unfinished.
  Unknown source rows may be acknowledged only as having no share/basis effect;
  structural/malformed rows block activation. Imported tax classification is unknown.
  Source-file dedup is not permanent event-level reconciliation. This does not close
  full investment or whole-product acceptance.
- Published to the persistent local production installation through its canonical
  launcher. Separate production build and worker-bundle verification passed; fixed
  authenticated UI checks confirmed Investments, Review Robinhood CSV, source picker
  and absence of saved-report loading error. No private file, financial value or
  import mutation was read or entered for this publication check. Current private
  export compatibility still requires the operator's report review.

### 2026-10-02 — Incremental Robinhood report reconciliation

- Migration 39 removes the one-report-per-account barrier while preserving version
  38 activation records and legacy request hashes. Immutable alias links connect
  explicitly reviewed repeat rows to original account-scoped source events. The
  same origin can be matched in multiple subsequent reports, once per report.
- Semantic match keys ignore CSV column order and decimal formatting. Exact
  candidates are suggestions, never automatic approvals. The UI requires an
  explicit choice to reuse exact matches or record separate events; ambiguous
  rows require individual choices. Report filenames replace internal identifiers
  in the review. Match and source lists are bounded and paginated.
- New sales can allocate against earlier remaining purchase lots. Original
  purchases, past allocations and recorded decisions stay immutable. The store
  projects all prior/new dispositions transactionally, preserves tax profile and
  holding-period evidence, revises remaining-basis metadata, and blocks adjusted
  basis conflicts even when a sale would exhaust a lot. Fully sold earlier lots
  do not block a new purchase of the same asset.
- Bounded implementors delivered domain, storage and review UI; root integrated
  the existing authenticated Fate query/mutation, client, migration and browser
  journey. 33 focused import/disposition checks and 30 affected investment, tax,
  signal, coverage and runtime checks pass. TypeScript and scoped lint pass.
- The shared synthetic browser journey passes initial import/reload and explicit
  overlapping-report reconciliation with a new buy and sale against an earlier
  lot. Raw purchases remain 20/15/2 units while the current book contains 4/2 units
  and exact 40/20-dollar basis after reload. Read-only import controls stay hidden.
  Responsive light desktop/dark tablet/dark phone captures use independent
  synthetic records. Final review refinements passed the same fresh-fixture browser
  journey: visible selected sale, remaining-lot choices, filenames in match rows
  and explicit repeated-activity decisions. Root inspected all three captures.
- Actual private-export compatibility, transferred opening holdings, corporate
  actions, wash-sale adjustments and native-device acceptance remain open. This
  wave does not close whole-product acceptance.

- Published the incremental wave through the canonical private local production
  launcher. Production build and worker bundle start/stop verification pass.
  Authenticated fixed-label UI checks confirmed Investments, Review Robinhood CSV,
  review region and source picker, with no saved-report loading error. No private
  file, account contents or financial mutations were read or submitted. The
  temporary publication tab was closed; the user's existing tab was retained.

### 2026-10-02 — Robinhood import continuation

- Activated and reopened reports offer **Review imported holdings**. The page
  refreshes the shared book, selects a remaining source lot (or an attributed
  holding from the same account), and scrolls/focuses the existing decision view.
  Fully disposed accounts get a clear empty result. Tax details and coverage
  remain explicit; imported tax classification is not guessed.
- Unmapped USD assets suggest their identifier only when it passes the existing
  stock/ETF ticker syntax, after explicit Alpaca selection. Saved source symbols
  and manual edits, including clearing, take precedence. No provider is selected
  or enabled by the suggestion. Existing mismatched-currency links are preserved.
- The shared investment harness's `robinhood-handoff` slice passes real activation,
  selected-lot focus, saved-report reopening, explicit market-source selection,
  suggestion/clear/edit/save/reload persistence, and read-only import hiding.
  Root inspected synthetic light desktop/dark tablet/dark phone captures against
  board 10; the change reuses existing holding/control composition. Native-device
  acceptance and actual broker export compatibility remain open.
- TypeScript, scoped formatting and lint pass (existing investment-page lint
  warnings remain). The canonical persistent local production launcher published
  the wave; production build and worker bundle start/stop passed. Authenticated
  fixed-label checks confirmed Investments and the import review/source picker
  with no saved-report error. No private financial record or file was inspected
  or submitted. The temporary publication tab was closed.
- No actual stock provider credential/quote collection was verified in this
  wave. This does not close full investment or whole-product acceptance.

### 2026-10-02 — Imported holding first use and recorded stock prices

- Restored board 10's price-ladder/review-condition peers when no rule exists.
  Add review condition remains explicit. Manual observed-price editing appears
  directly below the holding; its Market source action opens/focuses the existing
  disclosure. Fixed a handoff focus race: an immediate book refresh could cancel
  the scheduled frame after consuming the focus request; layout-phase focus now
  completes on the committed holding.
- Reused the authorized market-source read with an optional asset query. History
  contains only immutable collector-receipted observations matching the current
  source/symbol/currency, from the last 24 hours, newest 300 chronologically.
  Same-instrument pause/resume retains history; remapped instruments exclude old
  facts. Malformed persisted DTOs are omitted without type assertions.
- Added a compact recorded-price plot using the shared Koota inspection behavior,
  Slug/TypeGPU demand surface, and SVG fallback. A singleton is a point; gaps over
  15 minutes are disconnected. Exact prices/timestamps stay in DOM inspection
  and a sticky-header table with CSV icons. Inspection points to the selected
  receipt's actual instant. Visible enabled stock history refreshes without
  overwriting source drafts; saved source revision conflicts require reload.
- Thirteen targeted SQLite/HTTP/geometry tests and TypeScript pass. Scoped lint
  passes with the existing investment-page Compiler/effect warnings; touched
  files are formatted. The existing shared `robinhood-handoff` journey passes
  import activation, manual quote save, source link save/reload, singleton/multiple
  receipt history, pointer/keyboard inspection, copy/export CSV, pause/reload,
  and read-only import hiding. Receipt seeding is confined to synthetic staging:
  it verifies rendering/persistence, not an actual provider collection.
- Root inspected light desktop, dark tablet and dark phone card/history captures
  against board 10. Repaired a phone price/time-axis collision and verified
  popover bounds at all three widths. Native iPad/phone performance, real Alpaca
  credentials, actual Robinhood-export compatibility and full goal/tax/sale-plan
  acceptance remain open. This is not whole-product acceptance.
- Canonical local production build and worker bundle start/stop verification pass.
  Private financial records, files and credentials were not read or submitted.
- Authenticated bounded publication checks confirmed Investment decisions,
  Review Robinhood CSV, its review region/file picker and no saved-report error.
  The temporary check tab was closed; the user's existing tab was retained.

### 2026-10-02 — Imported holding rule to Plan continuation

- Moved the existing review-condition editor directly beside the selected holding,
  before source/history and tax controls. Explicit Add/Edit actions focus the
  committed editor in the layout phase; duplicate Add actions are hidden while
  it is open. Rule validation, receipts and write authorization are unchanged.
- Reused PlanInvestmentSignals in the incomplete pay-period Plan branch. An
  imported lot's saved signal no longer requires paycheck setup; available
  spending remains unavailable until its own evidence is complete.
- Extended the shared synthetic Robinhood handoff journey: activation -> explicit
  tax-profile review -> saved price condition -> Plan signal -> exact lot/rule
  link -> reload. Remaining quantity and acquisition/adjusted basis persisted
  unchanged. The existing history/inspection/CSV/pause and read-only import checks
  also pass. No private broker file or actual provider credentials were used.
- Root inspected the dark phone editor and signal captures against board 10's
  holding/rule hierarchy. These are bounded UI states, not full reference fidelity
  or native-device acceptance. The editor uses existing field/action primitives;
  missing tax assumptions and full after-tax coverage acceptance remain open.
- TypeScript, scoped formatting and lint pass with existing investment-page
  Compiler/effect warnings. The canonical production launcher published the wave;
  production build and shared-SQLite worker start/stop verification pass.
  Authenticated fixed-label checks confirmed the Investments shell and Robinhood
  review/file picker without reading financial payloads; temporary tab closed.

### 2026-10-02 — Alpaca collection visibility

- Persist bounded collection outcomes per household, asset and mapping revision.
  Successful receipt commits publish success; failed reads publish sanitized
  failure without financial payloads. Older attempts and stale/paused mappings
  cannot overwrite current status; a failure preserves the last success.
- The existing market-source API and holding UI show waiting, success, and failure
  separately from credential storage. Existing cadence, receipts and history are
  unchanged. Reopening the same imported holding now schedules its explicit
  focus handoff even when automatic selection already chose that lot.
- Fifteen storage/workflow/HTTP tests and the shared synthetic Robinhood handoff
  browser journey pass, covering first failure, success, later failure retaining
  success, receipt history, inspection, CSV, pause/reload and Plan links. TypeScript
  passes; lint reports existing investment-page Compiler/effect warnings.
- Inspected collection status captures in light desktop and dark phone. No actual
  Alpaca credentials or private financial payloads were used. Live provider
  acceptance remains open until an actual successful collection is recorded.
- Published through the canonical local production launcher. Production build and
  shared-SQLite worker start/stop verification pass; a fixed-label authenticated
  browser check confirmed Investments and its import action without a reconnect
  error. Temporary tab closed; the user's existing tab was preserved.

### 2026-10-02 — Disk cleanup and graph delivery correction

- User displaced the sale-planning wave with disk cleanup and the missing
  graph-heavy product composition. Sale quantity contracts/storage changes are
  parked and unverified; no sale UI was completed or published. Workspace
  TypeScript passes, but this does not accept that unfinished behavior.
- Reclaimed about 65 GiB: pruned fourteen obsolete local production releases,
  three disposable verification containers, obsolete Yacht Club images, builder
  cache and generated temporary build outputs. Kept the active release, one
  rollback, source trees, household database, credentials and backups. Final
  measured available space was 68 GiB, versus 3.3 GiB before cleanup.
- The production launcher now retains the current release plus one rollback and
  removes failed build output. A synthetic retention test verifies preservation
  of current/private data and rejection of unsafe active paths; it passes.
  No production rebuild was needed for this operator-script change.
- Graph audit: connected payoff, allocation, spending, price-ladder and observed
  history components use the custom TypeGPU/Slug path with Koota inspection and
  the shared scheduler. The live Investments empty state had zero chart canvases;
  no household values were read. Alpaca history is outside the source disclosure.
- Missing primary Plan assets-versus-mortgage composition and portfolio exposure
  remain actual delivery gaps. The scenario renderer in a mortgage disclosure
  does not satisfy board 05; the historical dashboard's static 42% is not the
  connected Plan. Do not fabricate growth or confidence bands to fill the gap.
- Updated the mockup-to-components skill to require connected data/behavior/
  renderer tracing and distinguish primary-renderer from fallback acceptance.
  Strengthened the existing Robinhood handoff journey to require actual GPU
  draws and nonempty paths at 1180/light, 820/dark and 390/dark. The journey
  passes with synthetic receipt-backed data; root inspected its history/card
  captures against boards 05/10. This is renderer evidence, not whole-product
  visual acceptance or native-device verification.

- Follow-up audit confirms the release retention guard is effective: only the
  current build and one rollback remain (~3.7 GiB apparent size). Removed four
  unused older Playwright binary caches after checking process ownership; current
  browser binaries and profiles remain. Available disk increased from ~70 to
  ~71 GiB. Source, private records/backups and unrelated worktrees were retained.
- The shared chart-data journey again passes actual GPU pixels, parent/child
  conservation, keyboard collapse and CSV parity at phone/tablet/desktop widths.
  Direct board-05 comparison still rejects composition density and lighting;
  this is renderer evidence, not product acceptance. The mockup-to-components
  skill now requires graph encoding/geometry/behavior design before metric-card
  implementation, plus separate initial-installation data readiness and populated
  synthetic acceptance. Skill validation passes. No runtime graph rewrite or
  production rebuild was performed for this audit.

### 2026-10-02 — Connected Plan mortgage/funds graph

- Connected the existing custom mortgage/assets renderer to the primary Plan
  composition, using the selected mortgage statement, exact saved repayment
  schedule and current authorized investment-coverage evidence. Eligible funds
  include dedicated goal funds plus eligible new proceeds after tax/fees/reserves.
  The violet line is today's funds held constant, explicitly a benchmark; no
  future return curve, contribution forecast or confidence band is invented.
- Matching household, mortgage, strategy and statement revisions are required.
  Missing/expired/error evidence clears the benchmark; the existing payoff and
  actionable coverage state remain. What-if monthly calculations do not claim
  to be the saved coverage plan. The coverage loader owns freshness and expiry,
  without a second request catalog or duplicated financial calculation.
- Board 05 guides a narrow current-metrics rail beside a dominant 240px plot;
  phone puts current amounts above it. Exact data uses the shared accordion,
  sticky table header and CSV icons. Saved extra principal is the default path;
  a scheduled-payment selection changes only the displayed comparison.
- Replaced legacy per-point DOM targets with shared Koota projection, one
  bounded slope-anchored popover and fixed-pixel marker. Unknown dates remain
  gaps. SVG and TypeGPU now draw one continuous stroke outline per known run,
  eliminating visible anti-alias seams between individual segment polygons.
- Sixteen domain/geometry/ECS tests and TypeScript pass. The existing saved
  coverage journey now verifies actual TypeGPU draws, exact source amounts,
  keyboard/pointer popover bounds, idle scheduling, missing-fee withholding,
  save/reload and read-only access at 1180/dark, 820/light and 390/dark. Root
  inspected updated captures against board 05. Existing loader effect lint
  warnings remain; new composition/domain/chart files have no reported warnings.
- This closes the primary current-funds benchmark integration gap, not the whole
  product design pass. Explicit future-asset assumptions, portfolio exposure,
  rich transition acceptance and native iPad Safari/PWA verification remain open.
  The sale-planning wave remains parked and is excluded from the scoped release.
- Published a scoped production release built from the previous active release
  plus the verified graph/loader files and retention scripts. Its TypeScript,
  production build and shared-SQLite worker startup/stop checks pass. The live
  launcher is running on the canonical Portless URL; Plan was opened for the
  user. No private financial payload was inspected. Removed the temporary source
  tree after verifying dependency links resolve to the shared installed store;
  free disk remains about 69 GiB with exactly two retained production releases.

### Connected holdings graph and graph delivery audit — October 2, 2026

- Added the missing priced-holdings composition to Investments, after the selected
  holding's price/ladder/rule. Exact bigint aggregation and largest-remainder
  shares use currently priced lots in one currency. Stale/missing values remain
  unknown, other currencies are separate, and the bounded Other segment preserves
  its full subtotal. No new provider request or financial write path was added.
- The custom Slug/TypeGPU strip has Koota pointer/keyboard inspection, existing
  holding selection, a finite interaction glint, paired themes, and the shared
  demand scheduler. Exact DOM values and the complete sticky-header CSV table
  remain separate from GPU geometry. Zero/missing values cannot fabricate marks.
- Seven domain tests, workspace and scoped release TypeScript, formatting and
  diff checks pass. Focused lint retains two warnings for the established Koota
  scope mount effect; no new purity/ref/media-subscription warnings remain.
- Extended the shared Investments browser journey with a bounded portfolio slice.
  Synthetic staging verified exact source subtotal, missing-price coverage, actual
  TypeGPU draws at 1180/dark, 820/light and 390/dark, pointer/keyboard/Other selection,
  CSV export, read-only selection, reduced-motion and idle/offscreen suspension.
  Root inspected `portfolio-mix-*` and `portfolio-composition-*` captures against
  board 10's selected-holding hierarchy, then tightened the phone legend and
  keyboard focus treatment. Native iPad/Safari remains unverified.
- The broader Robinhood handoff run stopped at its pre-existing incomplete-setup
  assertion because this reused synthetic fixture now has completed setup. It is
  not counted as a full handoff pass for this wave; the focused graph slice passed.
- Removed the unreferenced HTML-only spending-strip component. The current graph
  inventory is in docs/design/COMPONENT-COVERAGE.md. Credit-card payoff chart
  composition, fuller goal chart variety and whole-product mockup parity remain
  delivery gaps; counting renderer files never closes these gates.
- Published only the four verified domain/chart/composition/page files over the
  previous active release, excluding parked sale-planning changes. Production
  build and shared-SQLite worker startup/stop pass; the local launcher is running
  and the public sign-in route returns HTTP 200. Investments was queued for the
  user's browser panel. No private financial records were inspected.
- Removed the unused root build output and disposable release source. Exactly two
  production releases remain (current plus rollback), totaling about 3.7 GiB;
  measured available disk is about 70 GiB. No container build or dependency install
  was run, and private records, keys and backups were preserved.

### Connected debt payoff graph — October 2, 2026

- Replaced Plan's credit-card metric pile with an account/balance-led composition,
  a compact custom debt curve, and saved budget outcomes. Existing statement and
  budget mutations remain authoritative. No new payment/scenario input, provider
  request, financial calculation, or minimum-payment comparison was introduced.
  Missing statements and stale/unknown projections remain actionable; known-zero
  statements do not get a fabricated future curve.
- Calendar-day geometry preserves exact server schedule values and terminal unpaid
  balances. Koota owns one screen-projected inspection plane and bounded slope
  popover; TypeGPU/Slug draws one continuous pixel-width stroke. Theme-aware finite
  lighting uses the shared scheduler. Exact values and dates remain in the DOM.
- Root image inspection caught reversed GPU Y coordinates despite passing source
  and tooltip checks. Corrected GPU orientation and mirrored SVG coordinates;
  strengthened the existing browser journey to check rendered ink at an exact
  authoritative balance point. This failure demonstrates why draw counts and
  viewport fit alone are insufficient visual acceptance.
- Eight geometry/stroke tests, workspace/scoped-release TypeScript, formatting and
  diff checks pass. Scoped lint retains the existing loader effect warning and a
  ResizeObserver viewport warning; no blanket suppressions were added.
- The shared synthetic card journey passes save/reload, exact schedule/CSV values,
  actual GPU draws and raster alignment, pointer distance, keyboard edges/Escape,
  bounded popover placement, reduced-motion/normal idle and offscreen suspension,
  read-only access, and an explicitly simulated unavailable-GPU SVG fallback.
  Root directly inspected phone dark, tablet light and desktop dark captures
  against boards 05/15's supporting density/line clarity. The reused fixture now
  has more future pay dates; the journey follows its persisted server projection
  rather than assuming a one-row schedule. Native iPad Safari/PWA and full
  reference parity remain open.

- Published scoped release `57b145b0-f403-4e07-95e9-479cb439e814` from the previous
  active release plus only the verified debt geometry/renderer/composition files.
  Production build and shared-SQLite worker startup/stop checks pass. Canonical
  Portless live launcher is running; public sign-in returns HTTP 200. The private
  data was preserved and was not read by the browser harness. Parked sale-planning
  changes remain excluded. Removed the disposable build source after validating
  shared dependency links: exactly two releases remain (~3.7 GiB apparent size),
  with ~70 GiB free disk. Opening the live Plan tab was queued by the app.

### Exact sale quantity connected to saved goals — October 2, 2026

- Comparison is the primary block after the selected holding/ladder. It accepts
  an explicit exact quantity, date and fees without a saved or fired rule. Whole
  lot and a met rule's quantity are deliberate presets; manual edits use explicit
  quantity receipts. The journal remains secondary. Current and retained results
  stay distinct from aggregate saved mortgage coverage.
- Twenty focused domain, context, service, HTTP and storage tests pass, including
  fractional quantities, over-lot rejection, quote/currency fences, actor-bound
  replay, immutable reload, audit rollback and legacy inputs. TypeScript and
  formatting pass; Investments retains existing React effect/ref lint warnings.
- The shared synthetic browser journey passes actual fractional input without a
  rule, source invalidation, save/reload, saved-goal selection, separate single-sale
  and aggregate values, and reader calculation without a new receipt. Root
  inspected `explicit-sale-{holding,comparison}-{390,820,1180}.png` against board
  10's hierarchy. The ladder submitted TypeGPU/Slug draws at all three widths;
  container reflow preserves visible control bounds. Tablet is emulated, not
  native iPad acceptance. Fixed navigation appears in tall element captures.
- Browser verification found a cached server service retaining the old quantity
  validator after source HMR. Restarting synthetic staging with preserved test
  records resolved the request rejection. This is observed staging lifecycle
  evidence, not a claim that server HMR invalidation is repaired. Also restored
  manual quote updates while a quote is fresh and removed grouping separators
  from quantity input presets.
- Published scoped release `3031518a-0c2f-448e-9361-ff792a846406`, based on the
  prior verified release plus ten runtime files. Production build/shared-SQLite
  worker checks pass; canonical live launcher runs and public sign-in returns 200. Private data was not read by the browser harness. Disposable build source
  removed; two retained releases total ~3.7 GiB, with ~70 GiB free disk.
- Full product remains active. Broker worksheets/open-order and fill
  reconciliation, richer graph composition/motion, native-device verification
  and the owner's complete private-strategy acceptance remain unfinished.

### Graph-led Plan composition and account intake — October 2, 2026

- Direct board 05 comparison rejected the earlier oversized mortgage panel and
  button-heavy allocation legend. The connected allocation now draws projected
  source/destination caps through the existing TypeGPU/Slug pass, with an exact
  Allocated source amount in DOM. Koota still owns scoped inspection/branching;
  exact partitions, retained parent lineage and the shared scheduler remain intact.
  Light-mode interaction lighting uses the renderer's ink emphasis path.
- Coverage settings are a closed disclosure alongside the mortgage tools, with
  a full-width editor on expansion. Current coverage facts and payoff outcomes
  share a 12rem metric rail beside the existing 240px benchmark plot. No future
  asset returns, uncertainty bands or financial source facts were invented.
- Thirteen geometry/expansion/partition tests and workspace/scoped-release
  TypeScript pass. The shared chart-data journey verifies actual GPU ribbon pixels,
  branch conservation, keyboard collapse and CSV parity at 390 dark, 820 light and
  1180 dark, plus a separately simulated no-GPU SVG fallback with the same source
  amount/caps. Coverage save/reload, unknown-vs-zero fees, source conservation,
  read-only access, responsive GPU inspection and settled scheduling also pass.
- Root directly inspected allocation root/branch captures, the coverage editor,
  fallback phone and full Plan composition against board 05. Remaining deviations
  include subdued resting material, sparse observed history and incomplete whole
  product density; no native iPad or whole-mockup acceptance is claimed.
- Completed the prepared intake wave: Add account creates and maps in one explicit
  confirmation. A failed link retries the same created account, captured source
  and request ID. The synthetic journey verified failure/retry without duplicates,
  ledger reconciliation/reload and denied access. Saved Budget rows now open the
  selected allocation directly; Import budget appears only within its editor.
  Owner save/reload/cancel/import and read-only browser verification pass.
- Scoped lint retains existing allocation animation/ref/effect and loader/scope
  warnings; these are not a clean strict-lint claim. No dependency install,
  container image build or real financial browser fixture was used.
- Published this wave as scoped release `c339b6c3-74d4-4b39-ba8c-53e88af0dd03`
  with twelve verified runtime files; production/shared-SQLite worker build
  passed and the canonical live entry/font routes returned 200.

### Budget graph — October 2, 2026

- Added a custom segmented cash-budget ring to the saved Budget composition on
  Plan. Saved rules resolve against the selected paycheck window through the
  existing exact domain resolver. Known bills reuse the obligation reservation
  merge, including unbudgeted bills and preserving a larger known bill without
  counting it twice. Payroll withholding has a separate subtotal. Incomplete
  cash totals explicitly show known amounts; no expected income or actual
  category spending is fabricated.
- Scoped Koota selection links category keys and projected polar hit testing.
  TypeGPU/Slug paints lowered analytic arc paths through the existing shared
  demand scheduler. DOM owns exact amounts; the same projected commands supply
  the SVG fallback. The period table uses standard sticky headers and CSV icons.
- Nine projection tests pass, including mixed cadence, exact half-up rounding,
  missing bases/schedules, large values, withholding and obligation conservation.
  Workspace and scoped-release TypeScript, runtime/verifier format and runtime
  lint pass. The shared browser journey verifies actual GPU raster pixels at desktop dark,
  tablet light and phone dark, Koota keyboard/pin behavior, exact table totals,
  CSV parity and the separate no-GPU fallback. Budget add/edit/save/reload/cancel,
  prepared import and read-only verification pass; the graph restores the saved
  strategy revision. Root inspected the new dark desktop/phone captures. Native
  iPad and complete product/mockup acceptance remain open.
- The first pixel assertion incorrectly required saturated marks despite a
  valid single-category neutral ring; it now checks ink in the projected ring
  band. A later run used expired synthetic Access assertions; refreshing them
  restored the journey. Neither failure was hidden or treated as a product pass.
- Published six scoped budget runtime files in release
  `383ef163-34ba-4a34-af31-509d4a6bd717`; source checks report no mismatches.
  Production build/shared-SQLite worker checks pass; live entry and Anton font
  routes return 200 through existing Portless trust. Dependencies remain shared,
  only current plus one rollback are retained, the owned disposable source was
  removed, and disk reports 71 GiB free. Synthetic staging remains separate from
  the private installation. No dependency install or credential/data mutation.

### Budget graph selection — October 2, 2026

- The saved allocation rows and budget ring now consume one Koota selection
  scope. Pinning a category reveals its saved allocations; transient hover and
  focus leave the editable collection stable. All allocations and Escape clear
  the selection. Bill-backed commitments without duplicate policy rules link to
  their Setup source. The complete policy table and CSV remain unfiltered.
- The bounded UI agent changed only the saved-budget presentation; the root
  integrated the connected scope. Browser evidence verifies selection/clear,
  stable hover, full policy retention, GPU pixels at three widths/themes and SVG
  fallback. The existing owner editing/save/reload/cancel/import and read-only
  journey passes. Nine projection tests, TypeScript and scoped lint/format pass.
- Root inspected desktop dark, tablet light and phone dark captures. Native
  iPad verification and full mockup parity remain open.
- Published only the three changed budget runtime files over the verified live
  baseline as release `7c73271d-42e0-4a10-9a94-b42ed88842f9`. Source comparison,
  production build and shared-SQLite worker checks pass; public entry/font routes
  return 200. Dependencies remain shared, current plus one rollback are retained,
  and the owned disposable build source was removed. Disk reports 69 GiB free.

### Selected holding price evidence — October 2, 2026

- The bounded Luna worker moved the one selected-asset source/history component
  immediately below the observed holding price, ladder and rule. Root moved its
  existing recorded-price chart ahead of source controls and gave it the shared
  quiet Surface treatment. Sale comparison and portfolio mix follow the evidence;
  mapping identity, source focus and permission boundaries remain unchanged.
- Extended the existing Robinhood journey with an evidence-only slice and the
  same resolved synthetic-fixture guard as the budget harness. Verified activation,
  source-link save/focus, exact stored receipt values, singleton and collection
  gaps, chart-before-sale order, actual TypeGPU draws/line inspection/CSV at
  1180/820/390, paused history after reload, read-only source controls and the
  separate SVG fallback. No provider credentials or live inference were used.
- The broad Robinhood handoff run reached its Plan gate, then failed because
  it assumes setup is incomplete while reused staging has completed setup. That
  assumption remains in its original suite; this wave is accepted only against
  the explicit evidence slice, not a claimed full handoff-suite pass.
- Root compared final desktop light, phone dark, tablet dark and fallback light
  captures with boards 10 and 05. The three-point synthetic history is deliberately
  sparse and not claimed as a filled normal household demonstration. Native iPad,
  private mapping/source completeness and whole-page mockup acceptance stay open.
  Workspace/scoped-release TypeScript and formatting pass; scoped lint retains
  the pre-existing React ref/effect warnings in Investments, not a strict-lint pass.
- Published only the two composition files over the verified live baseline as
  release `e7e70342-d655-4e23-8756-bc03cdee70ea`; source comparison reports no
  mismatches. Production/shared-SQLite worker checks pass and public entry/font
  routes return 200. Shared dependencies and two-release retention remain in
  force; the owned disposable source is removed. Disk reports 68 GiB free.

### Budget graph visibility and household window — October 2, 2026

- The target live installation had no saved budget allocations; metadata-only
  browser inspection confirmed that the previous composition omitted its graph.
  Budget now shows known in-period commitments before its first saved policy,
  or a neutral empty ring with an unknown amount. It never invents allocation
  rules or a saved strategy revision. Add an allocation remains available.
- The bounded audit/implementor connected overlapping reviewed incomes to the
  same household window as Plan's headline. Exact confirmed net/gross bases come
  only from effective current reviews; incomplete gross stays unknown. Shared
  obligation occurrences are counted once. Mixed-currency/unavailable household
  aggregates do not silently fall back to an anchor-only budget graph.
- Twenty-one projection/storage tests, workspace/scoped-release TypeScript and
  scoped formatting/lint pass. The existing graph journey passed actual GPU
  raster, responsive themes, selection and CSV checks plus a separate SVG
  fallback run. A temporary synthetic response-state harness verified the
  no-saved-budget state at 1180/820/390 and fallback without changing the fixture
  database. Root inspected its light desktop/dark phone captures against board
  05; the ring is a requested extension, not a graph copied from that board.
- Published six runtime files as `1ffe7022-09c0-4f1f-a0fa-2daf28f5f70b`.
  The actual live tab now reports one budget graph, TypeGPU/Slug drawing, an
  empty state, the allocation action and no error; no private amounts were read
  or captured. This does not mean a personal budget has been configured.
  Native authenticated iPad testing still awaits the user's staging passkey.
  Production/shared-SQLite worker checks pass, dependencies remain shared, two
  releases are retained and the owned disposable build source was removed.
  Disk reports 68 GiB free. No private financial records or credentials changed.

### Prepared setup to Budget review — October 2, 2026

- One local preparation-file load now retains both mapped allocations and
  unresolved budget candidates. Explicit setup completion opens the existing
  Budget editor on the same route; only Save budget activates the policy.
  Existing allocation/category rows and investment coverage are preserved.
  Conflicting currency, IDs or destinations block saving. Invalid files leave
  the entire current preview intact; setup-only version-1 files remain supported.
- The bounded implementor moved the existing request parser into the domain
  package with compatible server re-exports. No new financial operation or
  browser import of server authorization code was introduced. Root integrated
  Setup, fixed imported schedule defaults being lost on first input, made import
  cancellation clear conflicts, and bounded the allocation rail without shrinking
  or overlapping rows. The review uses one heading and focuses an imported row.
- Twenty-three focused parser/merge/service tests, workspace and scoped-release
  TypeScript, scoped formatting and changed-runtime lint pass. SetupFlow retains
  its existing effect warnings. The existing setup browser journey's explicit
  budget-handoff slice passed one load, malformed-file preservation, no implicit
  budget write, unresolved-row gating, exact merged save and Plan reload, plus
  light desktop/dark tablet/phone captures. Root inspected desktop and phone
  compositions against boards 08 and 05. This is not a full first-use suite pass.
- Published ten runtime files over the previous verified live baseline as
  `91fcbd95-fffa-4e7a-9d9f-0e5bb68bec84`; source comparison reports no mismatches.
  Production/shared-SQLite worker checks and public entry/font requests pass.
  Live metadata confirms the Budget graph and allocation action remain available
  with TypeGPU/Slug selected. No private financial values were read or captured.
  Dependencies remain shared, two releases are retained, the owned build source
  was removed and disk reports 68 GiB free.
- The handoff is browser memory, not persisted import staging. Leaving/reloading
  Setup before saving loses it; first-use Accounts navigation still requires
  reselecting the file. Other original-plan sections are not imported here.
  Native authenticated iPad verification still awaits the staging passkey;
  whole-product acceptance and the original private-plan application remain open.

### Persisted Setup to Budget review — October 3, 2026

- The normalized budget review now persists in the existing private SQLite file
  when an owner explicitly saves Setup or continues to Accounts. File loading
  remains preview-only. A completed current Setup revision resumes the review on
  reload without requiring the preparation file again. Cancel retains it;
  Discard import removes it without changing Setup or the active budget.
- Setup writes and stage replacement use one transaction and stable request
  receipts. Receipts bind normalized payload digests; terminal stages clear their
  budget bodies. Stage CAS, current/completed Setup revision checks and atomic
  Budget activation/consumption prevent stale reviews and retries from consuming
  a newer import. Owner-only review data stays outside ordinary plan snapshots.
- Root integrated the Setup and Budget adapters and found/fixed an envelope bug
  during the actual browser journey: preparedBudgetId belongs alongside strategy,
  not inside the strictly parsed policy. The bounded implementor added a real
  client-to-Fate regression test for both shapes. No new dependency or job engine.
- Thirty-nine focused Node tests, workspace/scoped-source TypeScript and scoped
  runtime formatting pass. The shared Setup verifier passed both a fresh
  no-account household and an existing saved-budget household, including account
  creation, reload/resume, cancellation, unresolved candidate gating, exact merge,
  atomic save, Plan reload and discard. Desktop light/tablet-width dark/phone dark
  captures were inspected. This is the targeted import journey, not a broad
  first-use-suite or native authenticated iPad acceptance claim.
- Published 17 runtime files over the verified release as
  acb2a700-b815-46d2-a452-276fb67430bc. Runtime source comparison has zero
  mismatches; production/shared-SQLite worker checks and entry/font requests pass.
  Live Budget metadata confirms TypeGPU/Slug drawing and allocation controls.
  No private financial values were read or captured. Dependencies remain shared,
  two releases are retained, the temporary verification server and scoped source
  were removed, and disk reports 66 GiB free.
- Partial candidate-resolution edits restart from the staged source on reload
  until Budget save. Other original-plan sections still need review integration;
  the private original-plan application and full product acceptance remain open.
  Native authenticated iPad verification still awaits the staging passkey.

### Compact Budget graph — October 3, 2026

- Visual contract: board 05's compact supporting plots inform density; the budget
  ring is an intentional extension. At component widths 304–480px, a 144px ring
  sits beside category controls with the exact DOM amount above. Smaller cards
  stack; desktop retains its centered amount and paired legend. Controls retain
  44px targets. All-unresolved values show an unknown marker rather than zero.
- Published only app/components/budget-breakdown.tsx over the verified live
  baseline as release 24c472c2-8d9d-4d23-a469-4dd5aedafd3e. Financial projections,
  Koota interaction, TypeGPU/Slug and the shared scheduler are unchanged.
- The shared chart verifier passed real GPU raster pixels at 1456 dark, 820 light
  and 390 dark, category/keyboard selection, exact table totals and CSV parity,
  plus separate SVG fallback. An explicit six-category synthetic response state
  also passed, including control bounds; it performs no record writes. The
  existing first-budget response check passed independently. Root inspected the
  populated desktop/phone captures against board 05. Ten projection tests,
  workspace/scoped TypeScript and changed-component lint/format pass.
- Live metadata confirms actual TypeGPU drawing and the allocation action. Its
  ring remains empty because this installation has no active budget allocations;
  a populated synthetic graph is not claimed as an applied household budget.
  Native iPad and whole-product visual acceptance remain open. Dependencies are
  shared and exactly two releases retained.

### Published reserve review and meter — October 3, 2026

- One Setup file now prepares a persisted owner-only reserve review alongside
  the budget review. Loading does not activate policy. An explicit reserve save
  calculates the exact months-of-essential-spending target and preserves existing
  goals and budget. Missing fields in older imports preserve the saved basis and
  dated reported balance; unknown amounts remain unknown.
- Fixed the failed second save: stale custom validity survived correction of the
  months field. Native integer validation now permits recovery, and calculation
  waits for a valid whole-month value. Setup also waits for the saved review before
  exposing its editor, preventing a late read from replacing a newly selected file.
- The shared first-use journey passes with a deliberately delayed review read,
  invalid-month correction, Accounts navigation, explicit activation, exact
  calculation, reload, older-source merge and read-only permissions. Forty-eight
  focused domain/storage/service/client/chart/consumer tests and workspace/scoped
  TypeScript pass. Formatting passes; existing effect lint warnings remain.
- The meter extends board 05's compact supporting-chart density: a 112px ring
  pairs with exact DOM values on phone, with dated provenance and unknown states.
  Desktop light, tablet-width dark and phone dark GPU captures were inspected,
  including surrounding Plan composition. SVG fallback passes separately.
  Native authenticated iPad and whole-product visual acceptance remain open.
- Published 19 runtime files as ea1b383d-1a1d-47a1-a872-b1c51a527639 over the
  verified Budget release. Source comparison has zero mismatches; production and
  shared-SQLite worker checks pass. The live entry responds with HTTP 200; browser
  metadata confirms reserve controls without errors and the Budget chart drawing
  through TypeGPU/Slug when visible. No private financial values were captured.
  An encrypted pre-migration snapshot was created with the existing backup tool;
  this is not a claim of a new private restore drill. Dependencies remain shared
  and exactly two releases are retained. The owned synthetic server, fixture and
  temporary build source were removed; disk reports 58 GiB free and retained live
  releases total 3.7 GiB.
- Reported reserve balances remain dated owner-provided evidence; automatic
  reserve-account mapping is unfinished. Private prepared v5 remains outside the
  repository and has not been applied to household records. Original-plan
  application and complete product acceptance remain open.

### Imported investment conditions — October 3, 2026

Board 10's rule region informs the review: the selected holding and price ladder
remain dominant, with imported intent in one compact disclosure before the holding
workspace. Each group keeps its basis, exact threshold/fraction rows and retained
intent; unresolved details expand only on request. At phone width controls and
rows become a full-width semantic stream with 44px targets. This import review is
an intentional extension, not a second decision dashboard or a new chart family.

One Setup file should persist this owner-only review alongside existing budget and
reserve reviews. File loading cannot activate conditions. The existing per-lot
condition editor receives exact presets only after an explicit holding choice and
remaining-position fraction acknowledgement. Event triggers remain unsupported;
unknown fraction scope and retained intent must not silently become an executable
ladder. The review remains until explicitly discarded. Running-product save/reload,
no implicit activation, account navigation, denied access, responsive composition,
and existing price-ladder renderer evidence are required before publication.

- Published the one-file Setup -> persisted Investments review -> existing
  condition editor handoff. Each group has one explicit holding selector;
  supported thresholds require remaining-position acknowledgement. Exact
  decimal multiples and fractions survive the editor and saved rule. Event
  conditions and retained intent remain inert; individual saves cannot consume
  the full imported ladder. Discard preserves independently saved conditions.
- The shared first-use Setup journey passed account creation/navigation, delayed
  initial review reads, malformed-file preservation, no implicit activation,
  budget save/reload, investment review persistence, exact rule save/reload,
  owner-only review projection and denied read-only writes. The selected ladder
  reports actual TypeGPU/Slug draws. Desktop light, tablet-width dark and phone
  dark review captures were inspected against board 10; the closed disclosure
  preserves the holding/ladder/rule composition. Native iPad and full visual
  product acceptance remain open.
- Seventy-nine focused domain/storage/service/client/consumer tests and root plus
  scoped-source TypeScript pass. Changed-runtime formatting passes; existing
  React effect/ref warnings remain. Two browser attempts stopped on test-contract
  mistakes (ambiguous labels and Fate thrown denial); corrected assertions passed
  the complete journey. Neither failure was accepted as a product pass.
- Published 13 runtime files over the verified live baseline as release
  `e370ff08-b591-49d2-bbb5-874889cb4c97`. Source comparison reports zero mismatches;
  production/shared-SQLite worker checks pass. Created an encrypted pre-migration
  43 backup outside the repository. Private prepared v6 includes the original
  investment conditions and remains unapplied; no personal holdings, rules or
  budgets were inferred or activated. Complete original-plan application,
  tax/mortgage configuration and real-device acceptance remain unfinished.
- The canonical live entry and Anton font return 200. Metadata-only authenticated
  Plan inspection confirms visible Budget TypeGPU/Slug drawing, allocation
  controls and no alert after restart; no private amounts were read or captured.
  The owned synthetic server/fixture and disposable source were removed. Shared
  dependencies and current-plus-one-rollback retention remain in force.

### Prepared Setup merge preserves established inputs — October 3, 2026

- Fixed the original-plan loader replacing established Setup answers with missing
  source fields. A validated preview merge keeps known amounts when incoming
  answers are absent or estimated, including matching income/commitment entries.
  Stable IDs preserve unrelated entries; no label matching or schedules are
  inferred. An acknowledged known-empty commitment list remains an explicit
  clear. Retained estimated collections are not silently marked confirmed.
- Existing provider balance provenance survives only unchanged amount, household
  date, currency and timezone. Import files cannot introduce balance evidence.
  The complete file/merge validates before preview or review callbacks change;
  currency conflicts and merged collection limits reject the whole import.
- Omitted budget, reserve and investment-condition sections retain pending reviews.
  The existing Setup transaction restages the budget against the saved revision;
  omitted reserve/condition stages retain their IDs and content. No implicit
  budget activation or private plan application was performed.
- A bounded Luna implementor extended the existing Setup verifier. Root corrected
  its initial source-label and mode/API assumptions before acceptance. The targeted
  synthetic browser slice passes partial/estimated preservation, malformed and
  mixed-currency rejection, preview-only loading, explicit known change, exact
  saved income/commitments and reload with all three review stages retained.
  Desktop light/phone dark captures were inspected against board 08; this is
  functional import acceptance, not full visual parity or native iPad acceptance.
- Twenty-eight focused domain/storage/service tests and workspace/scoped-source
  TypeScript pass. Changed-file formatting passes; SetupFlow retains its existing
  React effect warnings. No dependencies were installed or financial credentials
  used. The initial browser refusal used the wrong test URL variable; a later
  expired synthetic assertion was refreshed without restarting the server.
- Published only three runtime files over verified release e370ff08 as
  bf86486b-d6df-4166-85b5-7316d156af82. Source comparison has zero mismatches;
  production/shared-SQLite worker checks pass. Live Plan metadata confirms the
  budget ring draws with TypeGPU and the allocation control is present, with no
  visible error. The original private plan still requires usable source mappings
  and explicit budget review/save; no populated household graph is claimed.

### Budget import pay cadence — October 3, 2026

- Published only packages/ui/prepared-budget-import.tsx over the verified live
  baseline as release eb622a2f-3195-465f-82c3-4a19733de566. Imported category targets now offer
  Monthly, Weekly, Every two weeks and Per paycheck (with configured income),
  matching the ordinary budget editor. Source amounts are unchanged; changing
  cadence requires an explicit review choice and a schedule income source.
- Extended the existing shared Setup verifier with budget-paycheck-import. The
  isolated first-use journey passed file staging, account/setup completion,
  category cadence changes, exact save/reload, configured recurring payday
  resolution in two consecutive periods, and actual TypeGPU/Slug drawing on
  connected Plan. Inspected the 390px dark graph and budget-editor captures;
  1180px light and 820px dark review captures were also produced. Ten financial
  projection tests, scoped TypeScript, changed-file lint/format and build pass.
- Live metadata confirms the custom Budget ring draws and has no visible error.
  It is still empty because the household has no active budget allocations.
  The populated synthetic screenshot is not an applied private household plan.
  Whole-product and native iPad acceptance remain open. Synthetic test state and
  the scoped source were removed; two production releases remain retained.

### Compact Plan and dedicated detail routes — October 3, 2026

- Plan now shows the hero, payoff plot/outcome rail, allocation flow, compact budget ring, signals, month-end and reserve summary. Editors, commitments, credit-card payoff and exact budget tables live at `/budget`; mortgage comparisons, coverage configuration and payment schedules live at `/mortgages`. Repeated explanations and duplicate links were shortened.
- Inspected synthetic captures at 1456 dark, 820 light and 390 dark against board 05. Empty review statuses retain their natural height. Missing spending history pairs allocation with the budget ring. This remains a convergence pass, not full mockup parity or native iPad acceptance.
- Shared browser checks passed saved mortgage budget persistence/reload/comparison parity, graph GPU raster in responsive layouts, Koota branch conservation/keyboard collapse, CSV copy/export parity and SVG fallback. A separate synthetic first-use check passed household currency fallback, known commitments, GPU rendering and Budget navigation without any saved budget. Typecheck and scoped production build passed; existing lint warnings remain.
- Published only 15 verified runtime files over the existing baseline: `3be054e6-9a92-4e83-afea-b254075cefc3`. Live metadata verifies Plan loads, TypeGPU draws, Budget opens its editor and returns to Plan without overflow. Private financial values were not captured. The original unsaved Setup preview was retained. Removed the failed intermediate generated release rather than preserving it as a rollback.
- The separate Setup Save-draft follow-up is excluded from this release. Its prepared-review-only fixture failed before exercising the button: the server rejected the legacy setup seed. Correct that fixture and prove staging/preservation before publishing this patch. No private setup or budget was activated during this pass.

### Behavior library lifecycle and chart extraction — October 6, 2026

- Restored the separate public report through the existing Portless proxy at
  https://yacht-behavior-report.localhost:1355/ and verified it in the in-app browser.
- Two bounded Luna agents repaired legacy last-binding teardown and split chart
  inspection into React-free core and optional React-hook package exports. The
  four app chart consumers and report now use those public entry points.
- Legacy teardown uses owned binding counts rather than per-release representation
  queries. The 1,000-target benchmark fell from the extraction capture's 493.321ms
  to roughly 5ms with the same lifetime policy. Regressions verify entity cleanup,
  repeated disposal, surviving shared views and reentrant replacement generations.
- 69 behavior/layout tests, 42 package tests, workspace typecheck and strict lint
  on changed behavior/report modules pass. Production and development StrictMode
  browser probes inspect a sample, unmount to zero chart scopes, and remount to
  one clean scope. Linked target updates preserve unrelated Gamma's commit count;
  keyboard inspection updates the geometry-driven line. No browser warnings/errors.
- Rebuilt the production report and saved behavior-chart-package-proof.png under
  docs/engineering/previews. Only synthetic data was used. No private live release,
  remote push, PR or package publication was performed. Broader HMR/Activity/SSR,
  device performance, independent consumer and compiled distribution gates remain.


## Behavior launch and lifecycle wave — 2026-10-07

- Three Luna slices integrated: launch design, public API examples, lifecycle acceptance.
- Report is a developer launch page with linked Koota hero controls, annotation
  extension demo, syntax-highlighted copyable examples and a collapsed full audit.
- Real Activity hide/show retains logical targets and pinning, removes mounted
  representations/chart scope, and reconnects cleanly. Scope replacement and
  parent-world-first teardown pass in production and development StrictMode.
- Static bound-child SSR creates zero scope/target entities. Reproduce with
  `node --experimental-strip-types tools/ecs-report/ssr-check.mjs` (no listener).
- 69 behavior/layout tests, workspace and report-source typechecks, targeted strict
  lint pass. Inspected light/dark desktop, 820px tablet and 390px phone. Final report
  uses production React. No private financial data, package publication or remote PR.
- Open: hydration, actual HMR, independent external consumer, compiled distribution
  and physical-device performance. These remain release gates, not launch-page claims.

### BTC component composition proof — October 7, 2026

- Actual `MarketSeries` now composes Plot, Readout and CandleTable using the public
  authoring API. Typed collection keys connect projected canvas hits to logical
  candles, without hidden DOM nodes or callback bridges. Rows independently
  declare canonical traits and join by the same timestamp ID.
- The report adds independent CandleShortcut components to those unchanged
  production primitives. Browser evidence covers row/keyboard/pointer/shortcut
  coordination, pin precedence, plot remount retention, source window removal,
  and fresh owner reset. GPU animation uses its separate presentation world.
- Collection snapshots are immutable and cached; reconciliation protects other
  mounted representations and retires removed targets after the final lease.
  View unmount intentionally retains owner state for virtualization. Owner
  disposal or mounted membership reconciliation evicts abandoned identities.
- 154 behavior/chart tests pass; workspace and report typechecks pass. Focused
  lint and formatting pass. Production/development React Compiler builds compile
  collection adapter, owner, renderer and examples without skips.
- Existing in-app browser renders TypeGPU; phone 390px, tablet 834px and desktop
  inspected. No native hardware performance claim. Development has existing
  Slug numeric-conversion warnings. See tools/ecs-report/composition-evidence.md.


### Patch browser decision adapter — October 7, 2026

- Corrected the voice review: the author's D1 ruNNtime browser port exists;
  its F32 source checkpoint size is not GPU memory usage. The supplied Reddit
  share link resolves to the same announcement; no implementation link is present.
- Added the shared-catalog decision contract and injected worker lifecycle.
  Known read topics only, explicit abstention, bounded input, single flight,
  timeout/cancellation, stale-result protection and late-load cleanup.
- 19 synthetic contract/lifecycle tests, workspace typecheck, focused lint and
  formatting pass. No weights/dependencies downloaded or live endpoint contacted.
- Open: obtain/pin the announced port or reproduce the text architecture from
  public runtime/reference source; real inference parity, routing quality,
  worker-to-Patch integration, and memory/device profiling. These interfaces are
  preparation and are not activated in the household UI. See
  reports/PATCH-BROWSER-VOICE-MODEL-REVIEW.md for the completion handoff.


### Patch voice precision trial — October 7–8, 2026

- Smaller footprint/response time remain preferred when speech is intelligible.
- Q8 generated extreme amplitudes. FP16 passed numeric checks, but the user heard
  static in the saved audition. Both are rejected; the FP16 selection was premature.
- Restored original FP32 in the worker, pinned fetch script and local assets.
  Removed failed FP16 weights; retained the fictional audition as failure evidence.
- No fine-tuning needed for original weights; reduced-precision failure cause
  remains unverified. Playback tests do not establish voice quality.
- Source restoration does not deploy the live installation. Fresh browser
  listening, physical iPad performance and production deployment remain open.

### Market chart pointer repair — October 8, 2026

- Price plot now captures primary mouse/touch drags, updates the shared candle
  selection while dragging, retains the final candle on release, and clears a
  cancelled drag. New mouse hover resumes inspection after a pinned click.
- Existing pin precedence remains unchanged for other collection views.
- Rebuilt the React Compiler report. In the running Codex browser, actual mouse
  input changed readout/crosshair on hover, drag, and hover after release;
  keyboard arrows/Escape still work. No browser errors observed.
- Nine collection/market geometry/motion tests, typecheck and focused lint pass.
- Touch handlers are implemented; the IAB rejected touch dispatch. Native iPad
  touch/scroll acceptance remains unverified. Visual evidence:
  previews/market-hover-repair.jpg.

### Candle table row inspection — October 8, 2026

- Moved pointer inspection binding from the date button to the complete candle
  row; button retains focus, activation and Escape bindings. Moving between cells
  keeps the same inspection. The empty actions-column cell completes the row and
  is excluded from CSV output.
- Rebuilt report; actual browser hover over numeric cells, padding and far-right
  edge selects the same candle/readout. Adjacent row and exit behavior verified;
  keyboard activation retained. Typecheck, focused lint and formatting pass.
- Evidence: previews/market-row-hover-repair.jpg.

### Shared composition inputs and Patch speech plan — October 8, 2026

- Luna agents implemented canonical `input<T>()` / optional markers, direct owner
  props, authored default layouts, local overrides, and generated ordinary view
  identities. The real BTC chart and report dogfood the API. Candle identities
  remain explicit; source props are separate from targeted Koota interactions.
- 169 focused behavior/chart/decision/speech tests, workspace typecheck, focused
  lint/formatting, and compiler-enabled production/development report builds pass.
  Actual browser checks cover input updates, mouse and row inspection, selection
  retention, source removal, and owner reset. Fixed the StrictMode world-slot
  exhaustion found during acceptance by releasing chart worlds synchronously and
  guarding late callbacks. Native iPad performance remains unverified.
- Report rebuilt; source examples are extracted from the compiled implementation.
  Evidence: previews/market-shared-inputs-default.jpg.
- Speech plan: PATCH-SPEECH-PLAN.md. Talk uses local request-kind/topic decisions;
  details fall back to local STT, Dictate streams text, tools provide grounded
  answers, existing Kokoro speaks them. Public ONNX D1 is now a candidate despite
  the earlier ruNNtime-specific source blocker. No new weights, microphone
  capture, inference endpoint calls, or voice-input feature enabled in this pass.

### Speech scope refinement — October 8, 2026

- User chose local STT → existing remote Patch/Pi Durable → local TTS as sufficient
  for the default experience. Updated PATCH-SPEECH-PLAN.md and DECISIONS.md;
  D1 is an optional later experiment and is removed from the default load path.
- Plan reuses durable text history and shared tools. Raw audio remains local;
  transcripts are visible/correctable. STT/TTS initially release sessions between
  phases, with actual loading peaks and physical-device memory as release gates.
- Documentation only: no models fetched, microphone enabled, or inference
  endpoint called. The existing endpoint hold remains active.

### Disk cleanup — October 8, 2026

- Reclaimed approximately 47 GiB; APFS Data volume free space increased from
  5.4 GiB to 52.3 GiB. The main removable buildup was generated Rust targets
  duplicated across Glyph visual-tour snapshots, temporary reviews, and old agent
  worktrees. Removed only confirmed build caches, preserving all checkouts,
  source, assets, benchmark output, financial data, backups, and voice models.
- Preserved the active benchmark worktree and running previews. Existing behavior
  report responds with HTTP 200 after cleanup. Active app updater caches were
  left intact. No automatic retention changes were made to the separate Glyph
  project; repeated snapshot builds can recreate these caches.

### Independent chart-label follow — October 8, 2026

- Added reusable `Follow` presentation trait and `createFollow` behavior in the
  extracted package. `FollowY` adapts it to DOM transforms using the existing
  demand scheduler. It retargets from the displayed coordinate, snaps on first
  appearance/reduced motion, stops hidden work, and releases its entity on teardown.
- BTC crosshair and financial text remain immediate; only the price label eases.
  Direct chart keyboard inspection snaps. No per-frame React updates or extra RAF
  loop. Browser frame samples show one canvas draw for selection while the label
  continues easing; reduced-motion samples match exact projected position on the
  first new selection frame. No browser errors observed.
- Fourteen focused follow/scheduler/market-motion tests, typecheck, strict focused
  lint, and React Compiler report build pass. Report rebuilt and reloaded; evidence:
  previews/market-label-follow.jpg. Touch and physical-device performance were
  not reverified in this slice. No private household deployment or inference call.


## October 8 — Household Patch model settings

- Added owner-managed OpenAI-compatible endpoint + ordinary API-key entry in
  Setup → Patch model. Explicit authenticated discovery lists model IDs; manual
  entry remains available. Optional temperature/output-token/context/reasoning
  settings are validated and saved. Invited members use the connection without
  receiving its key or access to settings; durable history remains per principal.
- Local production pins the managed settings file in the persistent private
  installation. Atomic 0600 writes in a 0700 directory survive release updates.
  Disconnect does not reactivate ambient legacy credentials. Synthetic launchers
  strip operator paths and use disposable settings storage.
- Pi now captures provider configuration for each admitted turn, applies changed
  settings on subsequent turns, retains it during active-request replay/tool
  follow-up, and retires unused key closures. Synthetic regressions cover
  in-flight changes, member access, revocation, restart, cancellation and receipts.
- 31 focused settings/Pi tests, 4 local installation tests, typecheck and targeted
  strict lint passed. Browser verification exercised discovery, selection, save,
  reload, invalid tuning, retained keys and member restrictions. Running synthetic
  API checks verified member chat and disconnect; phone/light and tablet/dark
  layouts were inspected. Device emulation was restored after testing.
- Built and started the current private production release at the existing
  yacht-club-live Portless origin. Production environment health and the
  unauthenticated settings boundary passed; no private records were imported or
  captured and no operator model endpoint was contacted.
- Fixed a reboot/PID reuse launcher lock: it previously mistook an unrelated
  running process for Yacht Club. Identity is checked before clearing the stale
  lock; the unrelated process remains running. Synthetic process regression passes.
- Evidence: previews/patch-model-settings-evidence.json and
  previews/patch-model-settings-tablet.png. Live model compatibility/quality and
  inference remain unverified under the existing operator hold.


## October 8 — API-discovered effort and short-lived Patch sessions

- Supersedes manual tuning in the previous settings slice: discover advertised
  effort values and context/output limits; retain only connection, model, and
  optional exposed effort. Unknown capabilities remain unknown. The server pins
  discovered metadata to the endpoint/key and validates the effort against it.
- Pi forwards the selected raw effort on every model/tool-follow-up call and
  budgets output/compaction from detected context. Synthetic tests cover nonstandard
  effort names, small contexts, captured provider changes, and preserved context.
- Session recovery lasts 30 idle minutes, capped at two hours. Sending Patch home
  clears the thread and metadata, aborts inference and speech, and purges quiescent
  Pi transcript/tasks/documents/receipts. Navigation/control closing/automatic idle
  tuck-away preserve recovery. Startup and minute maintenance expire server records.
  Principal scope is enforced; financial/import records are outside this retention.
- Root browser verification on a freshly started synthetic app proved discovery,
  ultra selection/save, reply, reload recovery, dismissal, physical SQLite cleanup
  and a fresh empty thread. The initial HMR runtime had stale recovery state;
  restarting the isolated app resolved it. No real model endpoint was contacted.
- Fixed a browser-observed control overlap: Patch's anchored hit target covered mute.
  The composer now sits above its actual resting bounds; suggestions clear the
  composer. Inspected desktop, 390 phone and 820 tablet widths in IAB. This is
  responsive Chromium evidence, not native Safari or physical-device verification.
- 48 focused tests and TypeScript passed. Focused lint has no errors; existing
  AssistantPanel Compiler/effect warnings remain. Production build and bundled
  worker smoke check passed, then the private local-live server was restarted.
  Only the current release and one rollback are retained.
- Evidence: previews/patch-session-evidence.json, patch-session-resume.png,
  patch-session-fresh.png, patch-session-phone.png, patch-session-tablet.png, and
  patch-model-effort-settings.png. Existing encrypted backups retain their separate
  lifecycle. Operator endpoint compatibility and quality remain under the hold.


## October 12 — Patch planning and review notifications

- Added deterministic purchase and savings contribution assessment, trusted
  household calendar context, and typed goal/category/obligation proposals to
  Patch's Pi Durable runtime. Normies UI keeps tool arguments and permission
  metadata out of the answer and speech.
- Connected authenticated human apply/reject and exact session elevation/revoke
  controls. Read-only members can propose; financial writes recheck current
  resource permissions, active grants and canonical source revisions inside the
  same SQLite transaction. Permanent receipts prevent replayed writes.
- Added `/plan-requests`, a pending Reviews badge, and visibility-aware updates.
  Plan/Budget refresh on saved-plan events. Restoring chat history now depends on
  the help label rather than each dashboard snapshot.
- Repaired local push-key provisioning and notification deep links; requests use
  the existing durable outbox, current reviewers and safe service-worker routing.
  Explicit VAPID contact updates preserve subscription keys.
- Independent tests and synthetic browser acceptance verify reader propose →
  owner review → persistence after reload, exact category grant → model apply,
  and revoked obligation grant → blocked apply. The 1,384-test suite, typecheck,
  production build and worker startup pass. Browser screenshots are under
  `docs/engineering/previews/patch-planning-*.png`; phone nav labels and badge were
  visually reviewed and checked for overlap after the validator found a collision.
- Published with the normal Portless launcher at
  `https://yacht-club-live.localhost:1355`; verified private environment and review
  route availability. Retained the current release and one rollback.
- Actual user-model inference was not performed. Physical-device push delivery
  remains open: Safari needs an operator mailto/public HTTPS VAPID contact and
  device notification permission. The synthetic push transport proves queue,
  permission, retry/receipt and navigation behavior, not OS delivery.

Final boundary review also added a synchronous retained-session check inside
the agent write transaction. Dismissal, expiry, household and Access identity are
verified after asynchronous source loading; a still-active grant cannot authorize
a dismissed session. The held-load dismissal test, full 1,384-test suite and final
synthetic browser rerun pass. The final production release includes this check.


## October 12 — Additive Patch output-integrity repair

- Removed the silent 4,000-character input-limit slice from restored assistant
  replies. History retains whole recent messages within a 128k character response
  budget; conversation idle/hard expiry is unchanged.
- Snapshot text uses the same bounded delta emitter as streamed and final text.
  Authoritative replacements may use the full 120k visible-reply limit; encoded
  JSON frames account for escaping. Separate bounded wire accounting prevents
  repeated corrective snapshots from exhausting the visible-answer budget or
  growing without limit.
- Restored assistant text uses the same validated semantic-token projection as
  live text. A trailing single bracket after a completed token no longer hides
  the earlier token and remaining prose while streaming.
- Independent regressions verify >32k canonical replies through durable storage
  and restart, large escaped replacements, replacement-flood rejection and the
  trailing-bracket case. The full suite passes 1,389 tests. A synthetic actual
  OpenAI-compatible stream delivered 8,640 visible characters in 12 chunks with
  11 interleaved reasoning chunks; first/middle/last markers and full projected
  text survive DOM expansion and reload. No reasoning appeared in the answer.
- Existing planning browser flows pass unchanged, including role boundaries,
  saved-budget refresh, revocation and responsive layouts. The normal Portless
  production release includes the output repairs and its private environment
  endpoint responds. No inference request was made to the user's actual model.

## October 12 — Question-led Patch compression

- Patch answers the question first and selects only relevant evidence and material
  conditions from tool reports. Simple questions target one to three sentences
  and at most 80 spoken words; precision and explicitly requested detail take
  precedence. This is generation guidance, never character truncation.
- Validated value tags produce display and speech wording. Actions, permissions,
  progress and proposal controls remain typed application metadata. Voice guidance
  selectively adopts plain language, stable names and accuracy from Attention
  Control without its coding-agent checklist or compulsory next action.
- A Pi Durable/OpenAI-compatible integration regression carries a complete >22k
  synthetic report into the follow-up model request with the original question
  and compression prompt. A mocked concise completion verifies streaming and
  display/speech projection, not real model quality. All 1,390 tests, typecheck,
  and focused formatting/lint checks pass.
- `scripts/testing/check-patch-summary.ts` provides an explicit opt-in check using
  the configured model and an isolated temporary synthetic database. Two actual
  attempts returned HTTP 503 before a summary; real model adherence remains
  unverified. No private household facts were read or sent. Rerun with
  `--allow-configured-model --model-config-file <private configuration>` when the
  configured service is healthy.
- Published through the normal Portless production launcher. The worker bundle
  starts with shared SQLite; the live private-environment health check passes.

## October 13 — Authentication resume flow

- A shared browser boundary checks household authentication on entry, foreground
  resume, reconnection, every visible minute and rejected same-origin API calls.
  Confirmed expiry sends users to sign-in with their original route, query and
  anchor. Concurrent checks coalesce; hidden/offline and sign-in pages do not
  start checks. Each probe has a ten-second deadline.
- Provider authentication failures are checked against the household session;
  valid sessions stay on the current page. JSON permission denials and server or
  network failures do not become sign-in loops. Access HTML/redirect responses
  are recognized as identity-gate renewal.
- Local passkey sign-in and hosted Access sign-in preserve a validated local
  destination. External destinations, API paths and authentication loops fall
  back to Plan. No financial write is retried automatically after reauthentication.
- Five boundary regressions pass; the full suite passes 1,395 tests. Typecheck
  and focused lint/format checks pass.
- The shared passkey browser journey passes with real WebAuthn in an isolated
  synthetic app: expire the open session, trigger foreground resume, observe the
  expected session 401 and sign-in redirect, authenticate, and recover the exact
  `/accounts?view=recent#connections` destination. Hosted Access renewal is
  covered by boundary tests; a deployed Cloudflare ceremony remains unverified.
- Published using the normal Portless production launcher; the worker startup
  and live private-environment health probe pass. Disposable test state is removed.

## October 14 — First shared household release

- Integrated owner-created, expiring invitation links, explicit acceptance,
  member role changes and revocation. Capabilities stay in URL fragments; only
  digests are stored. Acceptance rechecks the issuing owner's current authority.
  Local passkeys now bind each credential to a distinct server-issued principal;
  existing credentials are backfilled to the original owner. Invitation enrollment
  is browser-bound and one-use, with no finance access before membership acceptance.
- Added `/spending`, linked from Accounts and card payoff, with native-currency
  card totals, posted purchases/refunds, observed daily rhythm, category-use meters
  and recent-charge attribution. Phone rows are compact. Budget remaining stays
  unknown while current base-currency charges are unassigned. Transfers, card
  repayments, pending entries and superseded sources are excluded from spending.
- Human category corrections and optional merchant rules use one audited SQLite
  transaction and actor-scoped permanent receipts. Exact normalized rules and
  confirmed purchases run first; conflicts abstain. Owner opt-in permits bounded
  model assistance through the configured household endpoint. Model results are
  decoded against exact source identities and current allowed categories.
- Canonical imports enqueue opaque durable receipts transactionally. OpenWorkflow
  processes bounded batches with leases, fencing, bounded retry/backoff and a review
  queue. Human corrections, revoked opt-in and superseded source data defeat stale
  model results. Workflow records never contain financial prompts or credentials.
- Independent Luna validation covers exact money/timezone/currency and permission
  boundaries, durable retry, strict model output, source replacement and in-flight
  human corrections. All 1,437 tests pass, including encrypted restore of sharing,
  assignments and queued jobs; typecheck and focused lint/format checks pass.
- The synthetic production-browser journey passes real WebAuthn on two separate
  browser profiles, invitation acceptance, denied writes, role upgrade, member
  reauthentication, assignment/merchant-rule persistence and reload. Captures at
  1456 dark, 820 light and 390 dark were directly inspected and mobile density fixed.
  Use `tools/patch-preview/verify-shared-household.mjs` with the synthetic production
  launcher and `scripts/testing/seed-shared-release.ts`; no private data is used.
- Created an encrypted online pre-migration household backup outside the repo.
  The configured real-model synthetic recheck returned HTTP 502, so actual model
  adherence remains unverified. The private localhost address is not reachable from
  another device; shared-device use still needs a configured HTTPS host/Access gate.
  Physical iPad and push delivery remain explicitly unverified.
- Published through the normal Portless launcher, retaining the current release
  and one rollback. Migration and shared worker startup complete; the live private
  environment health check passes. Synthetic verification services are stopped.

## November 20 — Real BTC chart and production interaction repair

- Investments mounts the existing authenticated public BTC market panel independently
  of holdings. Removed the nested duplicate under the selected holding's price-source
  controls. Gemini returned 300 actual candles; no synthetic market values or
  household valuation changes were introduced.
- The production crosshair failed with `Inspection requires Inspectable` and
  `Focus requires Inspectable`. The chart imported selection traits by a relative
  path while its composition handler used the public package. Switching the chart
  to `@yacht-club/behaviors/selection` restored canonical trait identity in the
  production bundle; the self-contained demo remains unchanged.
- Typecheck, six market-adapter tests and five collection tests pass. Published
  production build and worker startup pass. In the running authenticated app,
  verified keyboard selection, pointer dragging, selected-candle readout, crosshair
  marker/lines and price label. Direct visual inspection confirmed the crosshair.
- The separate automated Chromium harness stalled before navigation and was stopped;
  production interaction acceptance used the existing in-app browser instead.
