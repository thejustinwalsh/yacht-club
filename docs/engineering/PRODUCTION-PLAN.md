# Yacht Club production plan

Yacht Club is focused on mortgage payoff, debt reduction, savings, and investing
toward the household’s goals. Supporting data and UI must serve these outcomes;
do not expand into generic finance features or copy incidental mockup filler.

This is the entry point for implementation. Read [settled decisions](DECISIONS.md) first. Scope is the complete configurable
household product, not a dashboard demo. [Requirements](REQUIREMENTS.md) maps all
33 source sections; [onboarding](../design/ONBOARDING.md) defines first use;
[DESIGN.md](../../DESIGN.md) defines visual contracts; [waves](BUILD-WAVES.md)
defines dependencies and release gates; [tasks](TASKS.md) assigns work. Later
user decisions override the private source. Personal facts never become defaults.
The budget slice follows the [budget implementation contract](BUDGET-IMPLEMENTATION.md).

## Current priority: connected product acceptance — October 1, 2026

### First shared household release — October 14, 2026

Immediate acceptance target: owner and spouse can independently sign in to one
household, enter card debt and mortgage terms, set goals, import stock lots, tune
the pay-frequency budget and understand spending without interpreting raw records.
Existing code and synthetic tests do not establish real household readiness.

Deliver in bounded slices:

1. **Household sharing.** Owner invites a specific identity, recipient accepts
   into the existing household, owner selects/revokes a role. Verify separate
   devices, expiration/resume, denied writes and proposal review. Existing role
   checks are not a self-service invitation workflow.
2. **Card spending view.** Put spending accounts/cards at the front of the daily
   experience, with period purchases/refunds, remaining category budget, pacing
   and recent charges. Separate statement debt/due/minimum/APR from new spending.
   Preserve source freshness and pending/posted distinctions. Card repayments
   and transfers must never count as a second purchase. Plan carries compact
   decision summaries; detailed tracking belongs on its own connected surface.
3. **Learned charge categorization.** Add household-owned, revisioned category
   assignments separate from immutable imports and ledger transaction kinds.
   Merchant normalization and explicit household rules come first, followed by
   confirmed prior-purchase matches. Only unresolved charges go to the configured
   household model, in bounded batches with an allowed category list and typed
   output. Abstain when ambiguous; retain provenance and corrections. Do not infer
   transfer/paycheck/card-repayment accounting solely from merchant text.
4. **Durable import follow-up.** Commit an outbox intent with each staged import;
   dispatch classification through existing OpenWorkflow infrastructure. Permanent
   receipts include household, transaction source revision and classifier/rule
   version. Recheck current connection and household permissions before commit;
   stale jobs cannot overwrite a human correction. Retry safely and provide a
   review queue plus progress. No hosted inference without explicit authorization.
   Start without embeddings; add similarity retrieval only after measured missed
   matches show value. This is a bounded typed decoder, not an autonomous planner.
5. **Real-data acceptance.** Reconcile opening balances, card purchases/repayments,
   statement terms, mortgage principal/escrow, category totals, goal funding and
   remaining stock quantities/basis against dated sources. Missing APR, basis,
   quotes or ownership costs stay unknown. Exercise save/reload and backup restore.
6. **Shared-device release check.** Validate installed PWA on both users' devices,
   usable sign-in, mobile spending controls and model answers. Push delivery,
   physical iPad performance and the configured model's prior HTTP 503 remain
   explicit verification gaps; do not claim them from desktop unit tests.

Charge processing is deterministic matching plus optional AI-assisted suggestions.
Budgets are planned allocations; actual spending requires posted, reconciled,
category-attributed transactions. Editing a category assignment never rewrites the
raw provider record. Corrections may teach a household rule only by explicit choice.

October 2 connected-data gate: the user requested a persistent local production
installation for real SimpleFIN records and stock/ETF observations, with automated
testing isolated on synthetic staging. This is the immediate prerequisite to
continuing the visual product pass. Enter credentials in the application; never
import real records into the disposable test launcher. Follow
[the local production runbook](LOCAL-PRODUCTION.md). The private original strategy
still needs explicit application; a new database is not evidence that it was imported.

October 2 visual gate: the user rejected the product as a tech demo despite its
implementation size. Broad hardening and feature expansion are paused for a
screen-by-screen repair against the selected boards. Follow
[the visual critique and acceptance evidence](../design/PRODUCT-VISUAL-REPAIR.md).
Bounded screen implementors prepare changes; the lead compares running-product
captures and rejects visual drift before moving to the next screen. The product
outcomes below remain required; source and synthetic visual passes do not close them.

The user has rejected a collection of isolated calculators and editors. The
household strategy is the product's shared state: its budget, planned debt
payments, committed mortgage extra principal, reserves, investing allocations,
tax assumptions and sell rules. Setup captures or edits it once. Plan and all
other surfaces consume it; no repeated setup or scenario selection is required.
Keep the approved 04/05/07 visual direction and ship craft with each connection.

1. **One saved strategy.** Reconcile existing setup, budget/review, goal, mortgage
   and investment schemas. Persist versioned allocation policies with explicit
   gross/net bases and payroll-vs-cash funding. Extra principal has one source;
   scheduled obligations and transfers must not be counted twice. Preserve
   existing records; never replace the household with synthetic seeds.
2. **One useful Plan.** Load current spending after committed allocations, debt
   payoff progress, mortgage with committed extra, eligible after-tax mortgage
   coverage, reserves and material investment signals automatically. Dates,
   calculations and charts derive from the same strategy revision and observed
   records. What-if inputs are optional and distinct from committed allocations.
3. **Real account connection.** Collect the SimpleFIN setup token in the app,
   encrypt credentials server-side, explain first-sync state, map accounts and
   reconcile transactions. Use the existing durable daily job and application
   receipts. Do not ask the user for a token file or consume a token in tests.
4. **Patch knows the plan.** Ground explanations and typed page highlights in
   that same authorized snapshot. Explain a changed amount or actionable signal,
   not disconnected canned examples. Preserve inference endpoint testing hold
   until the user releases it; local voice and display behavior remain separate.
5. **Whole-product acceptance.** Walk setup/edit -> sync/reconcile -> Plan ->
   signal/review -> saved changes -> refreshed projections. Verify persistence,
   permissions, push, PWA, phone/iPad/desktop, light/dark and reduced motion.
   Keep SimDeck visible during Mobile MCP tests. Component/typecheck passes do
   not close this gate; neither does a synthetic preview prove a real connection.

Layout work runs alongside these slices: recursively compose Page/Section/Group/
Item through shared Bento primitives. CSS owns responsive structural layout and
semantic reading order; Koota coordinates visibility, finite transitions and
render eligibility. Avoid per-frame React layout, random masonry ordering and
number/card movement during routine updates. Validate on connected pages.

Private original-plan values remain configuration outside the repository; public
examples and screenshots use independent synthetic data only. Missing mappings
must be resolved explicitly rather than silently guessed. The original private
plan is the source for household intent; later session decisions supersede it.

## Product outcomes and routes

| Surface | Real utility | Reused compositions |
| --- | --- | --- |
| Setup | Establish enough verified inputs to make a first pay-period plan, then resume optional configuration later. | SetupShell, FieldGroup, IncomeSourceEditor, ObligationEditor, ReviewRows, DecisionActions |
| Overview | Know safe spending, protected obligations, next review, goal coverage and material opportunities at a glance. | PeriodHeader, AmountSummary, ReviewPrompt, ConvergenceChart, AllocationFlow, FreshnessStamp |
| Budget | Reconcile purchases, transfers and card payments; fund due-date obligations; tune targets from actual history. | TransactionList, ReconcileRow, AllocationEditor, SpendingRhythm, PeriodSelector |
| Goals | Model debt payoff, reserves and mortgage optionality; compare allocations and preserve a livable budget. | GoalSummary, DebtTermsEditor, PayoffComparison, ReserveMeter, ProposalReview |
| Portfolio | Understand holdings, independent lots/vests, estimated tax, diversification and threshold opportunities. | PositionRow, LotTable, ExposureChart, QuoteStamp, SaleEstimate, RuleEditor |
| Scenarios | Change assumptions in an isolated plan and compare exact schedules with market-dependent paths. | AssumptionEditor, ScenarioLegend, ConvergenceChart, ComparisonRows, ChangeReview |
| Reviews | Complete paycheck, month-end surplus, material-event and annual assumption reviews. | ReviewInbox, ReviewRows, SourceBreakdown, DecisionActions, ConfirmationStatus |
| Settings | Manage household access, data connections, agent grants, preferences, devices and operations. | FieldGroup, PermissionSummary, ConnectionStatus, AuditList, DeviceControls |

Routes are released only with usable data-backed flows. Component inspection
lives in a development-only workshop; no engineering milestones, shader labels,
implementation findings or component API examples in household navigation.
Keep data freshness, estimate labels and relevant limitations: those help the
user make a decision. Synthetic previews remain honestly labeled until retired
to a separate demo surface.

## End-to-end contracts

1. Access validates identity; server membership and scoped grants authorize every
   request. Public client data is never trusted as household identity or actor.
2. Manual/CSV/provider input stages immutable source records, then reconciliation
   produces canonical ledger facts. Pending/posting, duplicates, opening balances,
   transfers and card repayment have explicit semantics.
3. SQLite transaction commits the mutation, audit record, version and outbox event
   together. Replays use idempotency keys; updates use expected versions. Consumers
   retry persisted outbox jobs with leases/backoff, without duplicate reviews.
4. Domain calculations use exact money, decimal quantities/rates, currency and
   explicit rounding. FX has source/time and conversion policy; never sum unlike
   currencies. Financial dates use household timezone, not browser timezone.
5. Authorized Fate views expose versioned snapshots. SSE/event delivery invalidates
   authorized views; it is not a second ledger. Reconnect resumes or refetches;
   authorization is checked again after expiry/revocation.
6. React renders semantic snapshots. Koota coordinates temporary selection,
   highlights, transitions and eligible render surfaces. GPU geometry cannot
   change ledger values. Patch uses the same typed targets as keyboard inspection.
7. Declarative policies produce explained proposals, never trades or transfers.
   Approval, external execution and reconciled confirmation are separate states.
8. Jobs evaluate quote freshness, schedules and material thresholds server-side.
   Push is a delivery hint; the review inbox is authoritative. No promise of
   exactly-once OS notification delivery; deduplicate logical events and retries.

## Component and motion production order

Every new surface follows **image reference -> primitives -> compositions ->
connected workflow -> verification**. Review an image mockup before inventing
page structure. Image totals and geometry are illustrative, never source data.

The recursive layout grammar is Page/Section/Group/Item: the same Stack, Cluster,
Grid, Divider and Surface constraints operate at each scale. Components expose
small named slots and ordinary children rather than dozens of mode booleans.
A field group composes labels, controls, hints and validation; a review row composes
identity, source, amount, status and action; a review section composes those rows.
Pages assemble sections without bespoke typography and spacing for each field.

| Layer | Build/reuse | Gate |
| --- | --- | --- |
| Tokens | Locked fonts, paired semantic themes, spacing, radii, depth, chart colors, motion durations | Contrast, font loading and layout stability |
| Primitives | Button/IconButton, Field, Text, Amount, Stack/Cluster/Grid, Surface, accessible overlays | Disabled/error/focus/read-only, touch and keyboard |
| Compositions | MoneyField, SchedulePicker, ReviewRow, SourceStamp, StateNotice, ActionCluster, ChartFrame | State matrix and container-width reflow |
| Behaviors | Scoped Inspectable/Selectable/HighlightTarget; visibility/dirty/transition traits | Deterministic precedence, cancellation, unmount/Activity cleanup |
| Charts | Glyph/Slug multicolor SVG + TypeGPU, Koota-driven allocation, spending rhythm, convergence, payoff, exposure | Tested geometry; DOM values/table; touch pin; fallback; observed/projected separation |
| Motion | Data-change flow, focus/rim light, finite number transitions, Patch guidance | Shared demand scheduler, no idle/hidden draws, reduced motion |
| Product | Onboarding and route workflows assembled from the above | Authorized persistence and screenshot review against reference |

Hooks adapt a component to a behavior scope; systems own cross-component
transitions. Native focus, form validation, text entry and route history retain
native/React ownership. Do not make a generic ECS replacement for every hook.
One authoritative writer per trait, explicit conflict precedence and teardown.
One shared render coordinator; investigate shared GPU resources before scaling
canvas count. CSS transform/opacity performs finite DOM motion; GPU handles
vector marks. No GPU text, direct D3, or permanent RAF for decorative sheen.

## Reviewable delivery milestones

| Milestone | End-to-end demo and required scope | Work packets |
| --- | --- | --- |
| W0/W1 foundation | Real reusable visual foundations, floating Patch, truthful synthetic route, working container | Existing W1 gates; no completion from a screenshot alone |
| W2 first useful household | Fresh install -> authorized owner -> resumable setup -> manual/CSV account facts -> first paycheck -> due-date reservations -> persisted budget/review | Storage/auth; setup drafts; income/schedules; obligations; staged import; Fate; composed forms and reviews |
| W3A debt and resilience | Enter card/mortgage terms -> exact payoff/reserve view -> configurable priorities -> month-end excess proposal and remainder | Card terms/strategies/promos; escrow-separated mortgage; reserve floors; goals; bonus rules |
| W3B full financial plan | Benefits/match and independent lots/vests -> after-tax coverage -> scenario comparison -> explicit plan change -> annual review | Payroll/retirement; grant/lot model; assumption sets; coverage/concentration; independent priority predicates; reports |
| W4 ongoing data | Read-only provider/manual sync -> reconcile changes -> delayed/free quotes -> explainable threshold opportunity | Provider adapters; FX/history/freshness; declarative ladders/drawdowns; job outbox/retry and source corrections |
| W5 grounded Patch and agents | Ask about a permitted record -> cited explanation + highlight + local speech; scoped bot imports; revoke and deny | API/MCP transport auth; grants; streaming/cancel; bounded display tools; separate reviewed financial mutations |
| W6 daily use and operation | Install on phone/iPad -> actionable push -> authenticated review -> encrypted offline unlock -> restore backup | Device preferences; passkey/recovery; encrypted cache; push; deployment and restore drills |

PWA architecture, secret boundaries and mobile performance constraints apply from
W2, even though real-device acceptance closes in W6. Local voice already has a
bounded working proof; W5 integrates authorized content, W6 validates devices.
Visual craft, states and motion land with every milestone, never in a last polish
wave. W3A and W3B separately demo before later integrations expand scope.

## Parallel execution discipline

The lead owns contracts, dependency changes, integration, review and acceptance.
Up to three Terra workers handle bounded domains with tests and owned paths;
use Luna for isolated documentation or mechanical work after contracts are clear.
Do not trade away review quality to reduce token cost.

Current integrated W2 routes cover setup, plans, accounts/imports and paycheck
reviews. Container restore and device/accessibility gates remain open. In parallel,
the investment preparation packets now cover exact lot/rule evaluation, immutable
SQLite observations and versioned rules, and the mockup-backed decision component.
The authorized manual lot/quote/rule flow is now connected and locally browser
verified. Optional immutable decision history is also integrated and browser
verified. The next investment work is goal-aware sale comparisons, tax inputs,
and broker-specific order worksheets under [SALE-PLANNING.md](SALE-PLANNING.md)
and [TAX-STRATEGY.md](TAX-STRATEGY.md). Journaling is not the primary workflow.
This does not close W3 or the outstanding W2 production gates. Keep provider automation and tax estimates
explicitly separate until their inputs and contracts are ready.

Worker handoff includes files, public API, invariants, tests and omissions. Root
reviews differences, runs cross-layer checks, visually inspects and records the
gate. No task marks itself production verified. No new parallel worker writes the
same files as another. When a contract changes, update dependents before coding.

## Release evidence and unresolved decisions

Each milestone needs authorized happy/denied/retry paths, restart persistence,
financial invariants, provenance, loading/empty/error/partial states, both themes,
keyboard/touch, reduced motion, responsive screenshots and measured rendering.
Real-device iPad/phone results are explicit, never inferred from desktop emulation.

Resolve through bounded spikes before their owning feature: pinned Fate server
integration; self-hosted agent protocol/model endpoint; passkey PRF support and
recovery fallback; market provider licensing/limits; provider export formats;
container DNS/build and restore environment. No private account connection or
paid subscription is required for W2; real manual data is a first-class path.
Tax assumptions are versioned configuration; rate updates need sourced review.
No private data is sent to a hosted model without explicit authorization.

## Investment decision experience is the centerpiece

User clarification: the differentiator is understanding investments and acting
on explicit sell/rebalance triggers in service of mortgage freedom, debt
reduction, savings, and investing goals. Budgeting supplies reliable cash-flow
inputs; do not let CRUD accounts or a generic dashboard become the destination.
Bring the existing portfolio/tax-lot/concentration/rules work forward as a designed
vertical experience: holding explanation, goal contribution, user-defined trigger,
observed condition and freshness, reviewable alternatives with tax/mortgage
consequences, and an auditable decision. Triggers prompt review and notification;
read-only provider permissions remain in force and no trading is executed.
Mockups must show this decision experience, not merely holdings balances.

## Patch conversational planning — October 12, 2026

Build two connected flows: purchase/affordability assessment and tracked-plan
create/update for goals, budget categories and obligations. Follow the inherited
edit-access decision in DECISIONS.md. Supply the current household calendar date;
reuse exact domain projections and pay-frequency schedules, and return missing
inputs explicitly. Connect server-issued session elevation to resource-specific
user permissions and existing grant/audit/idempotency mechanisms. Verify vacation
savings, recurring financing obligations and discretionary budget updates through
chat, persistence and reload, including read-only denial, revoked/downgraded access,
stale revisions and durable replay. User-facing UI shows status, answer and relevant
action; encoding, reasoning and tool diagnostics remain internal.


### October 12 implementation evidence

- Patch has three registered tools: saved facts, deterministic affordability/goal
  assessment, and tracked-plan proposals/application. The trusted household date
  and current permissions are injected into each model context.
- Human review and scoped, revocable session elevation are authenticated browser
  controls. No model tool can elevate itself. Writes recheck roles, exact grants
  and canonical revisions inside the SQLite transaction; permanent receipts
  prevent a durable replay from applying the same change twice.
- Read-only members can propose; Reviews shows an eligible pending-request count
  and opens `/plan-requests`. Stale proposals remain rejectable. Proposal hints use
  the existing durable push outbox, current recipient permissions and safe
  service-worker navigation.
- The local production launcher now provisions stable, private push encryption
  and VAPID keys. An explicit `YACHT_PUSH_VAPID_SUBJECT` can update contact metadata
  without rotating subscription keys. Safari push requires a public HTTPS or
  mailto contact: the local application origin is not accepted by Apple.
- Independent synthetic Pi/HTTP/storage tests cover role downgrade, revocation,
  stale sources, malformed requests, concurrent/replayed writes and restart.
  The full one-shot suite passes 1,384 tests. Browser evidence has verified a
  reader's vacation proposal, owner review and persisted reload, an exact category
  create grant and model application, and a revoked obligation apply remaining
  pending without a financial write. The browser flow also passes at 1,280,
  820 and 390 pixels. Direct image review caught a mobile badge collision missed
  by overflow checks; the repaired badge and all seven labels now pass measured
  non-overlap checks. The normal Portless production launcher built and published
  the update; the private environment endpoint and `/plan-requests` respond.
- No private household data was sent to a model during this validation. Actual
  model inference, physical-device push delivery and physical iPad acceptance
  remain unverified; tests use a local synthetic OpenAI-compatible provider and
  simulated push transport.

Final boundary review also added a synchronous retained-session check inside
the agent write transaction. Dismissal, expiry, household and Access identity are
verified after asynchronous source loading; a still-active grant cannot authorize
a dismissed session. The held-load dismissal test, full 1,384-test suite and final
synthetic browser rerun pass. The final production release includes this check.
