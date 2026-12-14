# Component coverage

## Connected graph audit — October 2, current acceptance

This audit supersedes historical scenario-selection and missing-convergence notes
below. Count connected graphs and renderer evidence, not files or workshop demos.

| Surface | Connected visualization | State |
| --- | --- | --- |
| Plan | Mortgage principal against current eligible after-tax funds | Custom Koota + TypeGPU/Slug; source-backed benchmark, no invented future returns; saved-coverage journey observed real GPU draws |
| Plan | Paycheck allocation flow and daily spending/refunds | Custom GPU compositions connected to the saved plan/activity; distinct data and interaction owners |
| Mortgage | Scheduled vs extra-principal payoff | Custom GPU geometry, Koota line inspection, exact schedule disclosure |
| Investments | Basis/observed/threshold ladder | Custom GPU marks connected to the selected lot/rule |
| Investments | Recorded Alpaca prices | Custom GPU series connected to receipt-backed history, gaps and freshness; focused imported-holding journey observed GPU draws |
| Investments | Priced holdings mix | Connected exact single-currency subtotal; bounded segments + Other; acceptance evidence recorded in TASKS.md |
| Public market panel | Exchange candle/price history | Existing custom market renderer; separate from account holdings and their provider receipts |
| Plan credit-card payoff | Saved statement balance across scheduled budget payments | Connected Koota + TypeGPU/Slug continuous stroke; actual pixels, bounded inspection, persistence and explicit SVG fallback verified in synthetic staging |
| Plan and sale comparisons | Reserve-first goal funding waterfall | Exact after-tax proceeds -> reserve -> goal -> remainder; custom TypeGPU/Slug marks and geometry hit testing; Koota scoped selection in the shared presentation world |

Removed the unreferenced HTML-only compact spending-strip component; the connected
Plan and Budget use the reusable custom SpendingRhythm composition. It now pairs
the daily purchase/refund bars with purchase-intensity cells from recorded days;
dates without purchase records stay visually empty instead of implying zero spend.
The connected chart families represented on the Paper “Chart language” page map
to MortgageAssetChart, AllocationFlow, SpendingRhythm, PriceLadder,
DebtPayoffChart, and FundingWaterfall. The convergence fan is conditional on
saved scenario evidence; the current coverage benchmark does not invent future
asset growth. Whole-page mockup fidelity, the new rhythm layer’s live-route visual
inspection, rich finite motion, and native iPad acceptance remain open.

Allocation branch follow-up: Plan and paycheck reviews retain their parent
ribbons while an exact reservation or strategy partition expands. Expansion uses
the existing selection scope's Koota world; TypeGPU/Slug and SVG share cubic
geometry. Current activity is not decomposed using saved budget targets. Labels
come from authorized setup/strategy maps when the revision matches. At most six
child keys appear; the complete source partition remains in the CSV table.
Root inspected `allocation-branch-{390-dark,820-light,1180-dark}.png` against
board 05's supporting flow region. The shared chart-data harness verified actual
GPU draws and colored raster pixels, exact parent/table totals, retained root
paths, keyboard collapse and CSV equivalence. The current connected fixture has
one commitment; multi-child continuity/conservation is covered by geometry tests,
not claimed as connected visual acceptance or real iPad verification.

Funding waterfall follow-up: the reference is board 05's graph-led mortgage and
supporting graph hierarchy, not its illustrative growth curve. The new four-stage
waterfall replaces coverage metric-only grids on Plan, the current sale alternative,
and retained household sale coverage. It occupies 120–144px of plot height with
four aligned DOM value keys and a compact goal-shortfall/date outcome. Phone keys
stay aligned to the same four projected bars; whole amounts omit redundant `.00`
visually while accessible labels retain exact cents. Unknown proceeds draw no bars.
The shared coverage and generated-sale journeys passed at 390 dark, 820 light and
1180 dark, including exact conservation, projected pointer hits, GPU-only raster,
settled scheduling, reader access and immutable history. Root inspected
`goal-funding-{390-dark,820-light,1180-dark}.png`,
`sale-goal-funding-{390,1180}.png`, `explicit-sale-comparison-1180.png`, and the
full `plan-graph-composition-1456-dark.png`. The local production release contains
this slice. A retained-history failure exposed Koota's 16-world limit; funding
selection now uses isolated entities in the existing render world. A 24-scope
regression verifies identical target IDs do not share selection or teardown.
This is a connected chart addition, not whole-page mockup parity or native iPad
acceptance; richer finite chart motion and the remaining product pass are open.

Current Plan uses matching statement/loan terms and the saved household strategy,
not a saved-scenario selection flow. The graph inventory above supersedes older
missing-convergence and missing-rhythm reports. Historical captures remain useful
for comparison, but do not describe the current release.

### Acceptance correction — connected graphs versus the delivered product

The October 2 recheck of the shared chart-data journey confirms TypeGPU ribbon
pixels, retained parent geometry, exact child conservation, keyboard collapse and
CSV equivalence at 390, 820 and 1180px. Direct comparison with board 05 still
rejects whole-page fidelity: the mortgage/coverage composition is too tall,
supporting graphs lose their first-screen prominence, and the resting curves and
ribbons lack the reference's depth and restrained lighting. Renderer success
does not resolve these visual failures.

A populated synthetic fixture also does not prove household readiness. The
initial installation must connect provider account mapping to the authoritative
strategy and supply matching mortgage/holding evidence. Verify that path
separately; otherwise working renderer modules coexist with an empty Plan. Keep
private installation records and screenshots outside this public evidence ledger.

Mortgage-axis follow-up: `previews/mortgage-axis-{390,820}.png` were recaptured
and directly inspected after fixing stretched y-label positioning and duplicate
near-start timeline ticks. Whole-unit prices, separated DOM axis gutters,
restrained grids, and unclipped date labels now render in both widths. The
underlying projection and dash geometry are unchanged. These workshop captures
verify the reusable chart, not the full connected mortgage page in every state.

This inventory describes the reusable UI and the representative states still needed in the component workshop. It is an implementation map, not a list of generic finance features. The current workshop uses synthetic values and is a useful primitive smoke test; connected pages remain the evidence for real data, permissions, and persistence.

The composition contracts are grounded in `DESIGN.md`, `docs/design/08-onboarding-paycheck.png`, `docs/design/09-accounts-activity.png`, and `docs/design/10-investment-decisions.png`. Those references define hierarchy, density, color, and responsive intent; they do not replace domain or accounting rules.

## Reusable surface already present

| Area | Existing components and files | Reuse status |
| --- | --- | --- |
| Layout and hierarchy | `Surface`, `Stack`, `Cluster`, `SectionHeading`, `KeyValue`, `Metric`, `ReviewCard` in `packages/ui/{surface,layout,financial}.tsx` | Good base for bento cards and narrow stacked layouts. |
| Amounts and inputs | `Amount`, `MoneyField`, `CalendarDateField`, `SelectField`, `Field`, `FieldGroup`, `GoalPolicyEditor` | Good primitives; connected forms still need consistent loading, invalid, and forbidden states. |
| Review and feedback | `ReviewRow`, `Status`, `DecisionActions`, `SetupProgress`, `SourceStamp`, `Reveal`, `SaleOutcome` | Covers concise explanation plus a focused action. Needs a shared stale/error presentation. |
| Paycheck and plan | `ReviewConfigurationEditor`, `PaycheckReviewSummary`, `PaymentAssignment`, `SavedPlanSummary`, `OfflinePlanSummary`, `AllocationFlow`; `app/components/{household-plan,plan-allocation,paycheck-activity-panel}.tsx` | Core composition exists. The workshop does not yet show a completed review, assigned activity, or unavailable activity. |
| Debt and mortgage | `MortgageEligibility`, `MortgageBalanceComparison`, mortgage fields and terms editors, `MortgagePayoffChart`; `app/components/{mortgages-page,mortgage-payoff}.tsx` | Domain-specific pieces exist. There is no compact debt decision composition showing reserve protection, payoff effect, and next action together. |
| Investing and tax | investment decision/record/history components, `InvestmentPriceLadder`, `TaxAssumptionEditor`, `TaxLotMetadataEditor`, `ManualLotEditor`, `SaleOutcome`; `app/components/{investments-page,tax-assumptions-panel,tax-lot-details}.tsx` | Workshop now composes the decision, price ladder, exact lot economics, and blocked/known tax outcome. Connected persistence and broader state acceptance remain separate. |
| Accounts and imports | `AccountEditor`, `ManualEntryEditor`, `TransferMatchEditor`, `LedgerCsvImport`, provider mapping and transaction review; `app/components/{accounts-page,account-connections,provider-account-mapping,provider-transaction-review}.tsx` | Functional composition exists in pages. ActivityRow now shares date, account, amount, provenance, status and action slots between Accounts and workshop; connected regression remains the acceptance gate. |
| Access, device, and offline | `AgentGrants`, `PushDeviceControls`, `OfflineDeviceControls`; `app/components/{agent-grants-settings,push-device-controls,offline-device-controls}.tsx` | Workshop includes local read-only/editor, active/revoked grant, and configured/unconfigured push controls. Encrypted snapshot recovery and native push delivery remain outside this specimen. |
| Patch and assistant | `route-assistant`, `assistant-panel`, `use-patch-speech`, `plan-help`, `ledger-help` | Behavior is split across route and page helpers. There is no small, composable Patch prompt/status surface that can sit beside a chart without blocking it. |

`packages/ui/index.ts` exports the core layout, amount, field, financial, setup, status, surface, text, motion, and goal-policy primitives. Several domain components are intentionally imported from their leaf files, so the workshop should show their real import path rather than adding a broad barrel export only for convenience.

## Workshop groups and missing representative states

The workshop should become six compact groups. Each group should use the same `WorkshopCard`/bento shell and expose one meaningful state transition; it should not become a second application or a long control catalogue.

| Group | Compose these existing pieces | Add these representative states | Suggested ownership and acceptance |
| --- | --- | --- | --- |
| Paycheck / plan | `MoneyField`, `ReviewRow`, `AllocationFlow`, `PaymentAssignment`, `SavedPlanSummary`, `PaycheckReviewSummary` | Draft pay period; completed allocation with `savedAt`; assigned bill consuming a reserve; flexible remainder; overlapping or unavailable activity; narrow phone layout | `app/components/component-workshop.tsx` owns synthetic composition; `packages/ui/payment-assignment.tsx` owns assignment mechanics; `app/components/household-plan.tsx` and `paycheck-activity-panel.tsx` own connected behavior. Acceptance: one deposit is visibly partitioned once and the hero amount agrees with rows. |
| Debt / mortgage | mortgage terms fields, `MortgageEligibility`, `MortgageBalanceComparison`, `MortgagePayoffChart`, `DecisionActions` | Missing statement; eligible payoff scenario; reserve-protected extra payment; comparison after a changed rate; read-only role | `packages/ui/mortgage-*.tsx` owns primitives; `app/components/mortgages-page.tsx` and `mortgage-payoff.tsx` own connected composition. Acceptance: assumptions, resulting balance, and action are adjacent and clearly labeled. |
| Investing / tax | `InvestmentDecision`, `InvestmentDecisionRecord`, `InvestmentPriceLadder`, tax lot fields, `SaleOutcome`, `GoalPolicyEditor` | Holding with price/basis/gain; price ladder selection; estimated tax assumptions; sale proceeds after tax; missing quote and read-only states | `packages/ui/investment-*.tsx` and `tax-*.tsx` own pieces; `app/components/investments-page.tsx`, `tax-assumptions-panel.tsx`, and `tax-lot-details.tsx` own connected flow. Acceptance: a selected price leads to a visible tax/net/goal consequence without implying a trade. |
| Reviews / accounts | `AccountEditor`, ledger editors, provider review/mapping, `ReviewRow`, `SourceStamp`, `Status` | Empty accounts; pending import; reconciled transfer; posted purchase/refund; payment assigned to an obligation; permission-denied mutation | `packages/ui/ledger*.tsx` and provider components own forms; `app/components/accounts-page.tsx` and provider pages own data. Acceptance: every activity row identifies source, status, and available next action. |
| Setup / device / access | `SetupProgress`, `DecisionActions`, `AgentGrants`, push/offline controls, `FieldGroup` | First setup; saved setup reload; revoked agent; unavailable push key (exact service state); offline snapshot locked/unlocked; 401/403 cleanup | Device/access leaf components own controls; `app/components/{agent-grants-settings,push-device-controls,offline-device-controls}.tsx` own connected views. Acceptance: forbidden actions are disabled or absent and private view state clears after authorization loss. |
| Patch | `Text`, `Status`, `Reveal`, `Button`, `use-patch-speech`, assistant route helpers | Collapsed hint beside a chart; expanded explanation; speaking/muted; interrupted speech; reduced motion; narrow viewport | `app/components/route-assistant.tsx`, `assistant-panel.tsx`, and `use-patch-speech.ts` own behavior; add the smallest shared surface under `packages/ui` only after two pages need it. Acceptance: Patch never covers the primary chart/action and all copy remains in the DOM. |

## Behavior composition evidence

The existing workshop already demonstrates several useful composition patterns: `SelectionProvider` with `useSelection` and `useInspection` keeps chart selection separate from card rendering; `useRenderCoordinator` gates canvas work; `Reveal` handles settled entrance motion; and local form state stays in the owning editor. `AllocationFlow` and the investment/mortgage chart packages keep geometry out of React presentation.

Connected pages use Fate clients with `network-only` reads and preserve drafts in local state. `app/components/mortgage-household-session.tsx` is the strongest existing lifecycle reference: it uses an abort controller, identity/epoch guards, visibility refresh, `retain`/`dispose`, and a single in-flight request. Those rules should be extracted before adding per-page polling. A shared authorized-view coordinator should own visibility/online/pageshow refresh, deduplicate requests, suspend hidden work, and broadcast invalidation; each page should only provide its view key, fetcher, and merge policy. On exact 401/403 it should clear cached/private snapshots and selection or reveal state; on transient failures it should retain the last authorized view and expose a compact status.

Connected refresh must merge by stable record IDs and preserve active drafts, selected rows, and amount reveal preferences. It should clear a selected item only when the refreshed authorized record no longer contains it. This is especially important for `household-plan.tsx`, `accounts-page.tsx`, and `paycheck-reviews-page.tsx`, which currently perform one-shot reads and hold independent local editing state.

## Implementation split

1. **UI primitives:** keep domain rules in the existing leaf files under `packages/ui`; add only shared states that appear in at least two groups (for example, an authorized stale/error banner or an activity row with `SourceStamp`). Avoid turning `packages/ui/index.ts` into a catch-all export.
2. **Workshop integration:** extend `app/components/component-workshop.tsx` with the six groups above, using synthetic fixtures that cover success, empty, busy, invalid, forbidden, and reduced-motion states. Keep the bento grid responsive at the existing 1/6/8/12-column breakpoints.
3. **Connected compositions:** page owners wire Fate records and permissions in the listed app components. `PaymentAssignment` remains the reusable assignment editor; it should receive reviewed occurrences and emit a bounded split draft rather than owning persistence.
4. **Shared refresh lifecycle:** extract the session lifecycle pattern from `app/components/mortgage-household-session.tsx` into one authorized-view hook/coordinator used by plan, accounts, and reviews. Do this before adding refresh behavior to individual pages.
5. **Verification:** extend the shared browser harness with one real connected journey per group, plus responsive light/dark captures. Verify persistence and authorization through the existing fixture/database paths; unit snapshots alone do not establish workflow completion.

The main coverage gap is composition and state evidence, not a missing catalogue of controls. The next implementation slice should make the six groups reviewable in the workshop, then connect the same compositions to real page records without duplicating accounting or permission logic.

## Route and overlay coverage ledger

This is the concrete page/surface map used for the next layout pass. `Fate view` names the connected read model where one exists; storage and service names identify the boundary that supplies or mutates it.

| Route or surface | Actual component | Fate view / storage / service | Overlay or adjacent surface | Current composition / gap |
| --- | --- | --- | --- | --- |
| `/plan` | `app/components/household-plan.tsx` | `householdPlanView`; plan and paycheck activity storage | `RouteAssistant` / Patch | Current plan and activity are connected; needs final bento proof for overlap/unavailable activity. |
| `/setup` | `app/components/setup-route.tsx`, `setup-flow.tsx` | `setupView`; setup storage and revisioned mutations | Push, PWA update, offline, approved agents, Patch | All surfaces are mounted; route-level grouping and responsive hierarchy are the active layout pass. |
| `/accounts` | `app/components/accounts-page.tsx` | `ledgerView`; ledger storage/import service | Account connections, provider mapping/review, Patch | Accounts and recorded activity are connected; account summaries and activity now follow the reference’s stacked hierarchy; activity uses a shared container-responsive row. |
| `/paycheck-reviews` | `app/components/paycheck-reviews-page.tsx` | `paycheckReviewsView`; review/attribution storage | Paycheck activity, Patch | Inbox-to-review-to-plan flow is connected; outstanding reviews and completed history are separated; active review uses a container-responsive summary and equal-width chart composition, with browser-verified focus round trips. |
| `/mortgages` | `app/components/mortgages-page.tsx`, `mortgage-payoff.tsx` | mortgage Fate view; mortgage storage/service | Patch | Mortgage eligibility, terms, balance comparison, and payoff chart exist; financial layout pass is separate. |
| `/investments` | `app/components/investments-page.tsx` | investment Fate view; quote/lot/decision storage | Tax assumptions, lot details, Patch | Holding, ladder, tax, and goal decision surfaces exist; decision composition is separate. |
| `/sign-in` | `app/sign-in/page.tsx` | Access/session service; passkey WebAuthn boundary | None | Passkey create/sign-in/error states are real and must remain separate from offline unlock. |
| Offline shell | `app/offline-entry.tsx` | offline envelope repository, authorization, and plan controller | `OfflineDeviceControls` | Encrypted snapshot lock/unlock/recovery is a first-class shell; no online record editor belongs here. |
| PWA/update | `app/components/pwa-registration.tsx`, `pwa-update-controls.tsx` | service worker update event | Setup/device group | Update waiting/ready/error states should stay compact and never displace setup draft actions. |
| Push reminders | `app/components/push-device-controls.tsx`, `packages/ui/push-device-controls.tsx` | push key/device service | Setup group | Unsupported, permission-denied, configured, and subscribed states need visual evidence. |
| Approved agents | `app/components/agent-grants-settings.tsx`, `packages/ui/agent-grants.tsx` | agent-grants service and credential inventory | Setup/access group | Active/revoked, create, credential inventory, masked handoff, and 401/403 cleanup are covered by the real component; workshop now has a synthetic bounded-scope specimen. |
| Patch overlay | `app/components/assistant-panel.tsx`, `route-assistant.tsx`, `use-patch-speech.ts` | assistant service plus local Patch behavior | Persistent floating companion | Keep outside page cards; verify collapsed, expanded, speaking, muted, interrupted, and reduced-motion states at phone widths. |
| Projection surfaces | `app/components/dashboard.tsx`, `investments-page.tsx`, `mortgages-page.tsx`; `packages/data/src/mortgage-client.ts` | projection/read-only views; no write-through from charts | Patch explanation | Projections must be labeled scenarios and remain visually distinct from posted records and proposed allocations. |

The new `app/components/workshop-operations.tsx` specimen covers the accounts, device, and agent portions with controlled synthetic props. It deliberately does not call a Fate view or service and does not display a credential. The connected routes above remain the authority for persistence, authorization, and private-data lifecycle.

## Current implementation evidence

The operations specimen now has functional local transitions: account save updates the visible account list, agent create/revoke updates the synthetic grant inventory, the scope toggle changes capabilities, and push switches between subscribed and unconfigured states. The 390px dark preview at `docs/engineering/previews/design-bento-operations-390-dark.png` exposed duplicate “Review reminders” and “Approved agents” headings; those wrappers were removed so the real controls provide their own focal heading.

The shared `tools/patch-preview/verify-workshop.mjs` journey passed on September 30, 2026 against the existing HTTPS Vite app: 390/820/1440 widths, system light/dark changes, plan review, allocation selection, mortgage amount entry, and account save in local synthetic state. Captures were directly inspected. This is component interaction evidence, not connected persistence or native device acceptance. Keyboard/reduced-motion coverage for these new compositions, grant/revoke interactions, and connected page comparisons remain outstanding.


## Connected-page evidence, September 30

The production build and worker startup check passed. The existing ledger journey
passed against a fresh disposable production fixture: accounts, manual entries,
transfer matching, staged CSV, pending posting, scoped agent import/replay,
review save/reload, payment assignment, rolling spending, and read-only controls.
The connected Plan now uses the shared 8/4/12 bento composition. Saved captures
`paycheck-plan-{1180,820,390}.png` and `ledger-820.png` were directly inspected.

The mortgage journey reached save/reload, payoff, reconciliation, and sign-out
checks but failed its final console gate: unconfigured offline key returned 503,
and the explicit expired-session check produced 401 console entries. This is
not recorded as a passed journey. Last mortgage source edits also postdated the
build and require a fresh build before final visual acceptance.

The page pass is incomplete: Plan still needs the approved goal comparison and
spending-rhythm compositions backed by real domain data. Existing field-heavy
mortgage sections need a more compact chart-led arrangement. Neither passing
ledger persistence nor the bento workshop proves those visual requirements.
# Connected design verification — September 30 follow-up

The refreshed production mortgage browser journey passes statement/account/bill
links, revision persistence, loan-term eligibility and stale linkage, payment
reconciliation, responsive checks, and read-only controls. The fresh fixture has
its own offline signing key; intentional expired-session requests are checked in
a scoped rejection window rather than hiding unrelated browser errors.

Canonical local `/plan` was directly inspected after seeding persisted synthetic
activity. Mobile order is summary, review, allocation, commitments; source dates
are formatted and an absent review no longer implies a confirmed deposit.
The full board-05 hierarchy is not yet achieved: review density is still being
trimmed, mortgage axes are in progress, and convergence/spending-rhythm data
compositions remain missing. These checks do not establish complete visual or
native PWA acceptance.

### Connected investment hierarchy — September 30

Reference: board 10, holding price/valuation/ladder region. Preserve the real lot,
quote freshness, rule and tax evidence; omit artwork filler. The holding is the
first content after its picker; management actions and tax evidence follow it.
The shared valuation uses container width: price and metrics align horizontally
when there is room, then stack without forcing every metric onto a separate row.
Exact unit prices retain currency decimals and any additional fractional precision.
Acceptance requires the connected seeded holding, not just workshop fixtures;
phone/tablet/desktop and tax editing must remain usable. Browser inspection caught
a seed scale mismatch ($1.50 rather than intended $150), assigned for correction.

Connected verification: inspected `connected-investment-390-dark.png` and
`connected-investment-1180-dark.png`; also captured 820 dark and inspected 820
light. Real persisted quote now renders USD 150.00 and value USD 1,800.00.
All three widths fit the document; light-tablet tax details open/close restores
the holding without losing selection or quote. Browser harness reports no errors
for that journey; typecheck passes. Remaining reference gaps: the desktop holding
rail is too long with accumulated fixtures, price ladder needs board-10 labels
and spatial hierarchy, and the rule composition needs a seeded rule state.
These captures do not establish whole-page mockup fidelity or native iPad QA.

Follow-up: compact holding buttons now occupy a bounded scrolling desktop rail;
through 64rem the picker preserves the chart width. The price ladder exposes
DOM label/value pairs above the Slug surface, with 44px marker hit targets driven
by the same selection scope as the labels. Browser checks confirmed shared pin
state and Escape clearing, with no page errors at 390/820/1180. The exact rational
ladder test and typecheck pass. Direct capture review caught inline label layout;
a nested grid now keeps labels above values. The threshold/rule state and live
hover lighting still need full visual acceptance against board 10.

Saved-rule follow-up: synthetic demo now includes a permanent 2× basis / 25%
review rule. Selecting a holding selects its first saved rule; a single rule no
longer adds a redundant picker. Chart and rule compose as adjacent regions at
wide container sizes and stack on phone. Exact $200 threshold and stale-quote
state were verified through the persisted product, including edit/cancel.
Selected Slug/SVG markers use layered local lighting without continuous frames.
Captured and inspected `investment-rule-1180-dark.png`,
`investment-rule-390-dark.png`, and `investment-estimate-820-light.png`.
The latter confirms the repaired sale form layout; the original broad input
intersection check also counted hidden calendar inputs, so acceptance uses
visible field containers. Existing investment browser verifier was updated for
compact holding rows, the tablet picker breakpoint, and marker/label selection;
its entire financial write journey has not been rerun in this design pass.

### Connected setup and devices — September 30

Board 08 informs the focused setup flow; board 24 governs agent controls.
Configured households now have a Back to plan link in the brand header. Removed
repeated first-plan marketing copy and duplicate insets; setup and settings share
a left edge, with device/update and access/offline groups stacked through tablet.
Inspected phone and desktop `setup-connected-*-dark.png` captures, with 820 also
captured. First desktop capture exposed shrink-to-content centering; the flow
now explicitly fills available width and browser bounding-box checks confirmed
shared section alignment. Three-width overflow and return navigation passed.

The server without an offline signing key now returns authenticated boolean
capability information and shows the configuration limitation truthfully. The
setup browser no longer requests a failing key endpoint. Anonymous capability
request returns 401; mounted/absent-key runtime tests and typecheck pass.
Existing saved envelopes are checked before capability discovery, retaining
local unlock. Real-device offline/push and both-theme setup acceptance remain.

September 30 mortgage selection pass: the connected page now selects one saved
statement, initially the latest dated observation, while retaining a selector across current loan statements and the existing
revision/terms/payoff gates. This selector does not browse historical revisions. Account/date/budget context
uses stacked label/value fields; screenshot review rejected generic ReviewRows in
three narrow columns because they squeezed labels vertically. Corrected phone and
desktop captures are `mortgage-selected-390.png` and `mortgage-selected-1180.png`.
Typecheck passed. Multi-statement selection and the complete mortgage persistence
journey still require verification after this change; stale-budget-link evidence
in the shared synthetic household is preserved, not silently repaired.

Mortgage summary composition contract: derive the principal-first overview from
board13, with source/date/revision and a compact total-payment / note-rate /
next-payment group. Use one MortgageStatementSummary in the real page and the
financial workshop. Keep unknown payment totals explicit. Full payment breakdown,
linked-bill comparison and eligibility remain available in the connected detail;
summary must not infer payoff readiness. At narrow container widths, reflow metrics
without clipping dates or money. Currency stays subordinate to the Anton amount.

`HeroMoney` now shares the subdued ISO currency + exact animated numeric amount
composition across MortgageStatementSummary and InvestmentDecision. It accepts
formatted strings, never computes or rounds domain values. Size derives from the
containing surface; investment price establishes its own container when paired
with adjacent valuation metrics. Financial workshop cards align at the top and
collapse by available container width. Mobile payoff axes must fit inside the
chart's actual height, not merely inside the page viewport.

Plan review prompt contract (board05 top-right): use the existing ReviewCard with
one clear state icon, review title/date and full-width action with a directional
cue. On phones it follows the available-funds hero; on desktop it occupies the
adjacent one-third column. Preserve the current saved-plan semantics: this is not
a fabricated newly received paycheck. Link to the exact deposit source instead
of sending the user to an unrelated inbox position. Completed links open the saved
review read-only as before, without re-completing it. Convergence, spending rhythm
and month-end panels remain missing product work, not implied by this visual pass.

Plan allocation legend refinement (board05 paycheck flow): chart remains the
primary visual, with exact DOM values and 44px inspection targets. AllocationKey
is now shared by the connected Plan/review charts and the workshop; behavior
hooks supply hover/focus/pin without the primitive knowing Koota. Swatch, flexible
left-aligned label and fixed exact amount compose inside each key. Grid reflows
by available width; desktop labels must not split ordinary words. Confirmed
paycheck amount/date supplies meaningful chart context. The phone available-funds
hero uses more of its available width, preserving cents and currency distinction.

Recorded spending rhythm composition (board05 lower-right): pair with the
paycheck allocation in equal desktop columns; stack by available width on tablet
and phone. Use violet purchases and yellow-green refunds with explicit labels,
a shared gross scale, date spacing across the real pay period, and exact daily
values in a DOM table. Missing days are gaps, not synthetic transactions. The
selection readout and reserved clear-control slot do not shift on pinning. This
is recorded activity, not a forecast or proof that unimported spending is zero.
Koota owns transient date selection; Slug/TypeGPU owns bar vectors and finite
selection lighting; shared demand scheduling stops settled/hidden rendering.

Plan period header contract (September 30): use board05's title/period pairing,
with the page title primary and a compact Space Grotesk calendar range alongside
it at available widths. Source/freshness is secondary metadata, not the headline.
Reuse HouseholdShell with an optional header slot and a PlanPeriodHeader
composition; narrow layouts wrap the complete group without truncating dates.
Calendar-only values retain their exact day independent of device timezone.
Do not add inactive period arrows: history navigation needs a real data contract.
Connected /plan browser acceptance for this header is pending.
Header acceptance: inspected plan-header-390.png, plan-header-820.png (system light),
and plan-header-1440.png (dark) on authenticated /plan. Title/period align on the
wide row, phone stacks the full date group, and no viewport overflow or runtime
errors occurred. Exact calendar strings are formatted without timezone conversion.
The connected page still needs a denser allocation composition and the planned
mortgage convergence surface; this is not full board05 equivalence or native iPad
acceptance. Type checking and focused Oxlint passed.

Allocation density contract: board05 lower-left uses a short flow beside direct
endpoint labels. Connected Plan will compose the existing AllocationFlow with
stacked AllocationKey controls in a two-column group (flexible chart / 10.5rem
labels), 180px chart, 8px gap. Below 17rem available content it stacks honestly.
Retain existing bidirectional Koota inspection, pointer/touch selection, keyboard
buttons, exact amounts, SVG fallback, and demand-driven GPU motion. Remove the
routine instruction caption; keep accessible View data. No invented income or
unrecorded outflows are added to reproduce the illustration.
Allocation acceptance: allocation-compact-{390,820,1440}.png inspected directly;
820 uses system light, others dark. At 320px the narrow container stacks; all four
widths passed canvas readiness, hover-linked selection, pointer pinning, Escape
clear, Enter selection and no horizontal overflow/runtime errors. The connected
card is approximately 350px tall at normal phone/tablet/desktop card widths,
with labels next to endpoints and unchanged exact totals. Typecheck, focused
Oxlint and three existing allocation geometry invariants passed. Physical touch
and native Safari acceptance remain open.

### Connected Mortgage hierarchy — September 30

Reference: board05's hero-to-convergence sequence. On the Mortgage route, real
principal/payment facts replace the Overview's spendable-money hero. The reusable
MortgageStatementSummary now precedes the saved scenario chart, with a 1.3:1
hero/metrics layout above 42rem and two-column supporting metrics below it.
Insets remain 16px with 12–16px group gaps. The account/statement selector is
secondary context; source provenance remains attached to its principal amount.
The same summary is no longer duplicated below the chart. No forecast returns
or uncertainty bands are invented to reproduce the reference.

The convergence composition reserves only a compact selection-action slot.
Authenticated synthetic owner create/edit/save/reload and read-only inspection
passed through the existing mortgage harness, including TypeGPU pin/clear and
390 dark, 820 light and 1180 dark captures. `mortgage-page-390.png` and
`mortgage-page-1180.png` were directly inspected after compacting the summary;
the hero amount was settled before capture. Remaining differences: scenario
selection still occupies more space than the reference; the connected chart is
contribution-only, not an investment-return forecast. Native iPad checks remain
open. This is a route improvement, not full application visual acceptance.

### Sale scenario density — September 30

Board10's outcome strip maps to quantity, gross proceeds and net proceeds as the
primary facts. The shared InvestmentDecision now uses Metric composition for
those facts and a native disclosure for rounding, adjusted-basis evidence, fees
and tax detail. Removed repeated proposed-status decoration; the heading remains
Sale scenario, and unknown net proceeds retain their explicit dependency on fees
and tax. No calculation or permission rule changed. Directly inspected
sale-summary-390.png and sale-basis-390.png. The existing full investment browser
journey passed with both disclosure states, tax evidence revision/save/reload,
exact fractional proposal, goal comparison, reader behavior, GPU selection and
responsive captures. Typecheck and focused lint pass. The remaining full-page
visual pass and native tablet acceptance are separate gates.

### Investment composition width contract — September 30

Board 10 uses most of the decision width for the holding, ladder and rule, then
a compact outcome section. At 1180px the current secondary holdings rail removes
roughly a quarter of the available content width, pushing valuation into extra
rows. Use the existing holding selector through 80rem; retain the rail on wider
desktop screens. Preserve real selection and source state, with no new data.
Convert the sale estimator's fieldset-shaped outer wrapper into the shared
Surface/heading composition while preserving its named group and form controls.
Keep explanatory text only for fee entry and unavailable source consequences.
Verify connected 390/820/1180 states through the existing investment journey.
