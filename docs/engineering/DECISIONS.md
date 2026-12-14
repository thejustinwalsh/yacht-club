# Settled decisions and implementation boundaries

Authority: latest explicit user correction wins over earlier transcript, private
spec, generated mockup, agent plan or this file. Preserve decisions across waves
and handoffs. An unimplemented feature is not an undecided feature. Do not ask
again merely because a capability still needs engineering or device validation.

## Settled

| Area | Decision |
| --- | --- |
| Product | Yacht Club; playful name for ordinary households taking control of finances. No anchor, nautical or luxury-yacht branding. Focused product, not an engineering report. |
| Delivery | Full production plan with tasks, dependencies and reviewable working waves. Craft ships in every wave. Root orchestrates bounded Luna/Terra agents; avoid rework through explicit contracts. |
| Incoming corrections | Delegate one-off UI fixes to a bounded implementor while the lead continues the production milestone and integration. The implementor must verify the real product; reporting an unauthenticated page or a passed typecheck does not close a visual correction. |
| Privacy | Public reusable repo. Private original plan, financial values, identities, provider credentials and history stay outside it. Personal inputs are configuration. Synthetic examples must be independent. |
| Hosting | Container-first Linux server behind Cloudflare Tunnel/Zero Trust. Local Apple containers/Orchard are development verification tooling. |
| Database | Local SQLite on persistent storage with migrations, transactions and verified backups. PostgreSQL is superseded; do not reopen the selection. |
| Identity | Cloudflare Access gate with GitHub/Google identity options, application household authorization; passkeys accepted for the local-device/security experience. |
| Planner language | Money movement and trading happen outside Yacht Club by design. Do not repeat no-transfer/no-trade disclaimers in buttons, cards, success messages, or canned help. Use direct actions such as Save plan. Explain uncertainty or a meaningful recorded-status distinction only where it affects the decision. |
| Finance safety | Provider connections read-only; no trades, transfers or withdrawals. App agents can read and explicitly scoped agents can update imports/plans/projections. These are distinct permissions. |
| Budget | Pay-frequency budgets. Confirmed paycheck deposits trigger reviews. Historical underspending informs proposed target tuning; unspent funds go to savings accounting. Month-end reviews allocate excess toward configured goals while tracking remainder and opportunities. Approval does not execute a transfer. |
| Assets and feeds | Configurable providers and future accounts; manual/CSV/local-agent import first-class. Delayed/slower free market data acceptable. Fund-based gold exposure preferred to physical custody. No private provider ownership in repo. |
| Frontend | Modern React 19.3, Compiler, Activity, appropriate Context, vinext, Fate, StyleX and custom accessible composable components. Headless assistant-ui fits our presentation. |
| Visual fidelity | Direct reference-image inspection, measured visual contracts, reusable components and browser comparisons. Figma is excluded, including MCP/Code Connect and fallback workflows. |
| Composition | Image mockups -> primitives -> compositions -> pages. Recursive layout grammar, reusable behavioral traits/systems, no one-off piles of text. Workshop and internal findings are not production navigation. |
| ECS | Koota owns transient behavior/interaction/animation state; domain and data layers own financial truth. Hooks adapt systems to React; no per-frame React state. |
| Vector renderer | Complete multicolor SVG/vector support using pmndrs/glyph Slug + TypeGPU, informed by Slughorn. Existing icon rendering is the starting point. User authored Glyph. Koota-driven vector animation is a core differentiator, not an optional research direction to discard. |
| Text | DOM text only. No GPU text. Locked roles: Anton amounts, Space Grotesk headings, Inter UI, IBM Plex Mono metadata; self-hosted pinned assets. |
| Charts/motion | No direct D3. Rich useful data-driven motion, subtle sheens/rim lights/glints, CSS compositor motion for DOM. Demand rendering across canvases; suspend hidden/settled work and adapt to mobile. |
| Design | User reaffirmed board 05 on September 30, 2026 as the concrete visual acceptance target, including density, hierarchy, and chart variety. Current / Afterhours direction, bold orange/violet/acid accents, subtle cyberpunk influence, excellent light and dark modes. Calm finance guidance, not corporate-bank styling or panic. |
| Theme selection | System color scheme only, including changes while open. No app toggle or saved override. |
| Accounts destination | Use the single title Accounts for desktop/mobile navigation and the /accounts page. Activity remains the transaction section, not a combined destination label. |
| Navigation icons | All seven household destinations have distinct outline geometry, with matching stroke weight and size. No shared navigation glyphs; use semantic icons for allocations, investing, mortgage, reviews, accounts and setup. |
| Devices | Responsive phone and first-class iPad portrait/landscape/Split View, keyboard/touch, safe areas. PWA and actionable push important; encrypted offline snapshots, authentication for fresh data. |
| Patch model | Rigged/skinned 3D original Tripo cat. Preserve accepted geometry; rejected distorted Blender cleanup is not the base. Tail points through IK blended with clips. OLED eye textures/flipbooks can use full kawaii emotes. |
| Patch UI | Floating cat; tiny monochrome head-outline edge pull tab. Pull/tap summons the cat with a jump from offscreen. No literal drawer, tray, cabinet, or lid. Floating questions, composer and individual response bars with page visible between them. No giant panel or Ask Patch button. Click cat toggles controls; tab sends home; idle return. |
| Patch voice | Browser-local WebGPU neural synthesis, preferred calm B/Fenrir direction, warm/flat robot presence, restrained whimsy, gentle upbeat sentence tail. No silent system voice, canned-audio or server-synthesis substitution. Current adapter uses Kokoro am_fenrir at 0.92. October 7: smaller footprint and faster response take priority over exact voice fidelity; alternatives may be auditioned. |
| Assistant | Infra-hosted reasoning intended; local speech independent. Educational, grounded in permitted records, typed highlights/navigation/tail guidance; never clicks approvals or executes arbitrary selectors/code. |
| Assets | Preserve mockups, references, source models and usable exports in repo with provenance/LFS. Paid generation budget is project-wide and kept private; never reset allowance per task. |

### Paycheck allocation and shared agent tools — October 1, 2026

Budget allocations support **Per paycheck**, linked to a configured household
income source. Derive their dates from that source's pay schedule automatically;
do not require manually duplicating weekly, fortnightly or semimonthly dates.
Planned allocations can reserve existing funds without treating expected deposits
as received income. Missing schedule or percentage bases remain unresolved.

Patch and external agents use one shared typed tool surface, exposed through MCP.
The browser chat may have a distinct streaming transport and session identity
adapter, but must not define a second financial operation catalog. Reuse domain
operations, validation, authorization and audit/idempotency rules. Browser users
and scoped external agents retain their own authorization limits. Typed local
display guidance remains separate from financial writes.

## Behavior component API — October 7, 2026

The behavior family itself is the owning JSX component: use `<Selection>`
(or a named family such as `<Note>`), without a `.Root` suffix. Child roles stay
namespaced on that family. This settles the owner naming; the broader schema
composition API remains under review.

Use `behavior`, `component`, and `components` in the proposed authoring API,
without `define` prefixes or `parts`. The user rejected a fixed `.Target` name;
explore author-chosen entity nouns, following Koota's direct vocabulary. The
mockup currently tries `entity: "Note"` producing `<Inspector.Note>`; this
particular naming mechanism remains a proposal, not an implemented contract.

## Implementation questions that remain open

These do not reopen the choices above: exact Glyph SVG import/paint/clip work;
Slughorn implementation techniques to adapt; device performance/resource budgets;
pinned Fate integration details; operator-hosted reasoning endpoint compatibility;
passkey unlock/recovery compatibility; specific free quote adapter licensing;
provider import formats and schema; container DNS/build validation.

Runtime Wouter and a separate statechart library were suggestions, not required
additions. Choose them only if a concrete workflow benefits; canonical URL
routing remains with vinext. The user's general SVG direction supersedes earlier
“bounded optional experiment” language. The latest floating Patch contract
supersedes earlier responsive assistant sheets. Browser speech supersedes earlier
server synthesis recommendations. OLED emotes supersede fixed eyelid-only eyes.

## Status must not masquerade as a decision

The repo has technical foundations and isolated storage/security packages, not a
complete production app. Selected features retain their place in the plan even
while incomplete. Record implementation evidence in TASKS.md; keep settled
requirements here and product copy free of engineering status.

## Product purpose — explicit scope guard

Page and section titles generally stand alone; remove redundant subtitles and
quips. Keep decision-relevant explanations, input help, and uncertainty labels.

Tax strategy is part of investment decisions: preserve independent lots and
date-sensitive holding periods; compare after-tax outcomes, harvest candidates,
wash-sale conflicts, and the effect on configured goals. Do not automatically
favor waiting or turn an estimated deduction into guaranteed savings. Missing
household tax assumptions and account/import coverage remain explicit.

Investment understanding and user-defined sell/rebalance triggers are the
centerpiece, not a secondary balances screen. Connect each decision to its
holding/lot, supporting observations, freshness, tax assumptions, alternatives,
and configured goals. Explain why a condition is met, not met, or unknown.
Price movement alone is not a recommendation; a trigger creates a review.

The primary investment experience is goal-aware sale planning with researched
order instructions for external execution, not manual decision journaling.
Keep/revisit history is optional; preserve generated-plan evidence automatically.
Plans explain quantities, lots, estimated after-tax goal progress, supported order
types, limit/stop/trailing parameters, time in force and failure scenarios.
Mathematical correctness is required; future profitability is never guaranteed.
See [sale planning](SALE-PLANNING.md) and [tax strategy](TAX-STRATEGY.md).

Yacht Club turns each paycheck into progress toward mortgage freedom, debt
reduction, savings reserves, and goal-driven investing. These are the product's
central jobs. Accounts, imports, calendars, charts, and Patch are supporting
capabilities, not invitations to build a generic finance dashboard. Do not add
shopping wishlists, generic insights feeds, lifestyle tracking, or unrelated
finance modules because a generated mockup included them. Month-end excess
allocation serves the configured goals; paycheck reviews protect commitments
and choose the next useful allocation. No invented goal percentages or personal
financial facts belong in public examples.

### Patch voice default — September 29, 2026

The user superseded the earlier opt-in voice decision: Patch speaks by default
after interaction. Remember mute on the device, stop current and queued speech
immediately when muted, and preserve that preference across reloads. Store only
the preference, not financial narration. Continue using in-browser WebGPU Kokoro
am_fenrir; no system or server voice substitution. No page-load autoplay.

### Private Patch reasoning transport — September 29, 2026

Use the operator's OpenAI-compatible model server over ZeroTier with an API key.
The Yacht Club container makes model requests; browser clients receive only the
authorized reply stream. Load the key from a private mounted server secret file.
This is independent of local Kokoro speech and external ChatGPT MCP connections.
See [private inference](PRIVATE-INFERENCE.md) for configuration and remaining gates.

### Inference validation hold and single-session constraint

The operator's inference endpoint is occupied by validation and benchmarking.
Do not probe, list models, run evaluations, or send inference requests until the
user explicitly releases this hold. No live endpoint testing is authorized during
the hold, even if credentials become available. The endpoint permits only one
open inference session; Yacht Club must not initiate concurrent generations or
automatically retry busy responses.

October 12: the user released the hold for authenticated model metadata discovery
only (`GET /models`). Generation/evaluation access remains on hold. No financial
context accompanies discovery.

### Public market observations — September 29, 2026

Use a 60-second price refresh cadence; subsecond/tick streaming is unnecessary
for the current product. Gemini is primary and Coinbase can provide a backup.
Keep each snapshot's history and latest trade on the same exchange, label the
source, and do not average or alternate quotes into an artificial price series.
Public market feeds require no household account credentials. Account linking is
separate; evaluate direct read-only APIs and aggregators without assuming exact
institution/product coverage. See ACCOUNT-CONNECTIONS.md.

### Account linking — SimpleFIN selected

SimpleFIN is the primary account-linking provider, selected by the user on
September 29, 2026. Plaid and Teller were evaluated alternatives, not parallel
implementation requirements. Market prices remain a separate public
Gemini/backup Coinbase feed. Start account synchronization daily, with a
configurable bounded schedule respecting SimpleFIN's documented request limits.
Keep unsupported liability details and tax lots explicit and importable. Do not
reopen provider selection because a specific institution still needs a coverage
check. Direct read-only adapters remain optional for demonstrated coverage gaps.

### Shared durable workflows

Use OpenWorkflow inside the container against the existing persistent SQLite
file for durable server jobs, not a SimpleFIN-only scheduler or a separate
PostgreSQL service. SimpleFIN is the first consumer. Engine retries and run-key
deduplication never replace permanent business receipts, financial reconciliation,
or durable request limits. Follow skills/yacht-durable-workflows/SKILL.md.

### Durable Patch conversations — October 1, 2026

The user selected Pi Durable for Patch's model-backed execution. Run it on the
server against the same private persistent SQLite file, with authenticated
conversation ownership and request receipts. The browser restores permitted
history and streams responses; it does not own authoritative conversation state.
Keep the shared bounded agent operation catalog as the tool boundary. OpenWorkflow
continues to own scheduled synchronization jobs, and domain services retain
financial calculations, authorization and transactional receipts. This decision
does not lift the hold on the operator's live inference endpoint.

### Mortgage tool — October 1, 2026

Plan automatically loads the household mortgage and its scheduled payoff. No saved
scenario, scenario picker or save-before-view step is required. Extra-principal
adjustments are part of the same tool. Investment coverage must ultimately compose
into this mortgage tool from explicit household assumptions; do not silently pick
an arbitrary saved investment experiment. Existing saved comparisons may remain
advanced detail, never the entry gate to seeing the mortgage on Plan.

### Connected product pass — October 1, 2026

The saved household strategy drives all surfaces. Known committed extra mortgage
principal is not a zero-default calculator input. Setup is one-time capture and
subsequent editing, not a prerequisite to re-enter established inputs. SimpleFIN
setup token entry belongs in the application. A dedicated layout pass extends
shared Bento/behavior primitives and connects real pages; it does not replace
the unified product milestone with another workshop demo.

### Household priorities and responsive packing — October 1, follow-up

The budget must be visible and editable, including its breakdown, credit-card
payoff commitments, extra mortgage principal, reserves and investing. It should
express this household's configured priorities and what freed debt payments fund
next; do not substitute a generic category dashboard or make Patch explain a
separate model. Private family values remain configuration outside the repo.

Automatic wide-layout bento uses no-rotation rectangle-packing constraints
(MaxRects direction), with component minimum/preferred footprints and allowed
placement areas. Desktop and tablet have distinct profile priorities/masks.
Tablet includes portrait, landscape and Split View; select profiles through
available width and interaction capabilities rather than device-name sniffing.
Mobile bypasses packing and becomes a full-width linear semantic stream. Routine
value updates do not repack cards. Preserve logical reading/focus order and all
essential information. Koota coordinates finite transitions/render eligibility;
CSS owns the resulting layout geometry.


### Patch voice footprint — October 7, 2026

The user explicitly prefers a smaller, faster local speech model even if its
voice is less perfect. Exact Fenrir timbre and the Kokoro model choice are no
longer constraints on candidate evaluation. Keep the warm adult masculine
intent where practical, intelligible amounts/negations, interruption and mute,
and browser-local neural synthesis. Compare actual model/cache bytes, memory
and latency rather than treating parameter count or source-file size as GPU
allocation. Do not silently introduce system voices or remote synthesis.

### Patch speech input architecture — October 8, 2026

The user selected browser-local STT and TTS as sufficient for the default voice
experience. Send the finalized transcript through the existing authenticated
remote Patch/Pi Durable conversation; the agent handles interpretation and tools.
Keep raw audio local. Reuse the same tool services exposed to MCP, existing grants,
durable receipts, speech normalization, interruption, and mute preference.

D1 classification is an optional later experiment, not a prerequisite or default
model download. Begin with mutually exclusive STT/TTS sessions and verify actual
resource release, loading peaks, and whole-page physical-device memory. Preserve
the preference for smaller intelligible TTS. This direction does not lift the
private inference endpoint hold. See [the speech plan](PATCH-SPEECH-PLAN.md).


### Patch overlays page content — October 12, 2026

Patch and his controls always render over the product UI. His resting tab stays
at the bottom edge. Never reserve a grid cell, spacer, empty landing area, or
page-flow region for him. Page composition is independent of assistant placement;
use the existing floating-surface treatments for readability. Chart overlap is
not a reason to leave empty space in the page.

## Household Patch connection — October 8, 2026

The model endpoint is OpenAI-compatible and authenticates with an ordinary API
key entered in the app. The owner discovers models explicitly and selects one.
Context/output limits and reasoning capability come from exposed API metadata;
the only model control is effort, drawn from the advertised list. Unreported
capabilities remain unknown. The connection serves invited household members;
each member retains existing permissions and an isolated conversation history.
Credentials stay server-side, outside the checkout. The private production launcher
pins the managed settings path so updates survive release replacement. The live
operator endpoint hold is unchanged; synthetic compatibility evidence does not
release it or prove the deployed model's quality.

Patch conversations are a resumable cache, not permanent memory: 30 minutes idle,
two hours maximum. Sending Patch home ends and clears the conversation; ordinary
navigation, control collapse and disconnect preserve short-window recovery.
Server cleanup removes scoped Pi conversation records and unloads document caches;
it does not alter the household plan or financial/import receipts.

## Patch planning and inherited edit access — October 12, 2026

The user confirmed two conversational flows: assess a purchase/affordability and
create or update a tracked plan. The tracked-plan flow supports savings goals,
budget categories and obligations as distinct records. Return human-facing answer
text separately from typed proposal state and actions; do not narrate response
instructions or schema labels. Supply trusted current date and household timezone
for relative dates, and calculate contributions using the household pay schedule.

Patch's planning permissions derive from the signed-in user's current permissions
for the specific resource. An eligible user can elevate Patch to scoped planning
edit access when needed; a read-only member cannot elevate beyond read access.
The user does not need to create a separate external-agent API credential to use
built-in Patch. Do not grant unrelated administrative privileges from an owner
role. Model text cannot grant permissions or click approval controls.

Recheck membership and the effective session grant inside every write boundary.
Bind grants to the household, user and Patch session, allow revocation, and expire
session grants with the conversation. Record the user and Patch as actors, apply
revision checks, and use permanent idempotency receipts so durable replay cannot
repeat a write. An explicit request to save/create/update authorizes that specified
change within the effective grant; an exploratory affordability question does not.
Keep proposed plans distinct from saved plans and recorded financial activity.

The implementation exposes `read_saved_plan`, `assess_purchase` and
`manage_tracked_plan`. Goal-policy and budget-category changes remain owner-only;
obligations retain the setup service's owner/editor rights. Human review and
session elevation are authenticated application actions, never model tools.
Read-only members can submit immutable proposals. Eligible household reviewers
receive an in-app Reviews badge and, on subscribed devices, a minimal durable push
hint linking to `/plan-requests`. Rejecting an outdated request does not require
applying its changes; financial writes still require current source revisions and
exact live resource rights. Goal targets are not funded balances or scheduled
contributions.
