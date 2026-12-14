# Product visual repair

## Patch authoritative reply repair — October 12, 2026

The previous Pi adapter listened only to text_delta changes, dropping populated
message starts, text starts, whole blocks and whole-message replacements. Its
completion reconciliation repaired only a matching prefix. A streamed tail could
therefore be marked done without its missing beginning. Earlier append-only
fixtures did not cover that defect.

A text projection now handles all Pi text publication forms, excludes reasoning
and tool arguments, and reconciles the exact durable answer at completion. The
bounded browser protocol supports authoritative text replacement; React replaces
the reply rather than concatenating it, and voice cancels superseded narration
before replaying the repaired answer through its bounded queue. The final semantic
projection also releases unfinished literal token syntax instead of hiding it.

Synthetic browser verification started with a sentence fragment and repaired it
to an exact full answer, with expand, pause/resume and complete replay intact.
Projection/transport/durable tests cover populated blocks, replacement, missing
prefixes, excluded reasoning, tool follow-ups, and large answers. No operator-model
inference or private transcript inspection was performed. The screenshot matches
a now-covered failure mode; its individual stored response has not been diagnosed.
The live production release was rebuilt.

## Patch local-model timing — October 12, 2026

Model calls allow five minutes, with a ten-minute whole-turn deadline for local
reasoning and tool follow-ups. Stop and permission checks stay active; retries
remain disabled. Browser submissions send the new input and conversation ID;
Pi resumes its saved transcript and sends the model its current context. This is
durable conversation recovery, not a persistent remote model KV-cache guarantee.

The empty reply now shows its spinner and Thinking label in one row, with no
separate playback-action row until text arrives. The synthetic browser journey,
24 durable-runtime tests (including deadline/Stop cancellation), TypeScript and
scoped formatting pass. The live release was rebuilt.

## Patch reply and playback controls — October 12, 2026

The outer composer owns its focus ring. Each assistant bubble owns its empty
Thinking status, generating/preparing spinner and speech replay/pause/resume
icon. Playback controls remain usable while text is streaming. Pause suspends
the same AudioContext/source; resume keeps its position. Completed-text replay
feeds a bounded sentence queue as playback frees capacity, including long replies.

Long replies begin at their first line in a keyboard-scrollable text pane, with
Show full reply / Collapse controls. All text remains in the DOM. Exact parser,
durable tool-follow-up and receipt-recovery checks found no lost reply prefix or
suffix; response length limits remain explicitly marked incomplete. This does
not establish the cause of an individual earlier live response.

Synthetic running-product checks at 1180px and 390px passed focus ownership,
same-bubble thinking, complete text retention, top anchoring, expansion, source
identity through pause/resume and replay through the final sentence. Audio used
test-only silent PCM through actual Web Audio, not a Kokoro quality audition or
operator-model inference. Actual GLB checks passed thinking into finite listening
beats and suspended drawing when hidden or reduced motion was enabled. Focused
unit checks, TypeScript and scoped formatting pass; existing effect/ref lint
warnings remain. The live production release was rebuilt with this wave.

## Patch animation presence — October 12, 2026

Patch now uses finite attention, looks, thinking, explanation, acknowledgement,
settle, ear-flick and occasional tilt clips from the existing rig. Actual local
audio playback drives speaking; initial synthesis waits, later sentence gaps
open calm eyes, and completed speech returns to idle. Speaking favors blinks over
body accents; idle stays calm rather than implying financial success.

The transient speech snapshot exposes only the active sentence and a completion
count. A fixed target vocabulary maps that sentence to app-owned spending,
budget, mortgage, reserve and paycheck marks. Point only at a fully visible mark
during playback; explicit guidance wins. No arbitrary selector, automatic page
scroll, cat relocation or retained narration text. Stop/mute/route/visibility
changes release the target. Geometry updates are deduplicated, event-driven.

Actual GLB browser checks passed thinking at initial readiness, distinct left/
right idle looks, explaining, repeated blinks, pointing, pause, return,
hidden rendering and reduced-motion settling. Plan integration passed playback,
visible-target pointing, sentence-gap pause and Stop release using intercepted
chat and silent synthetic PCM through AudioContext. This is animation integration
evidence, not a new Kokoro audition or operator inference test. Thirteen focused
phase/bridge/beat checks, TypeScript and scoped formatting pass. Scoped lint has
no errors; effect/ref diagnostics remain. Inspected
[narration composition](../engineering/previews/patch-narration-pointing.png).
Native iPad performance and additional narration topics remain separate work.

## Patch quick-menu dismissal — October 12, 2026

Suggestions now use the existing available-state predicate rather than remaining
visible for an empty chat. Published and verified in the live UI: summon showed
the three-question menu; clicking Talk to Patch displayed the empty composer
with zero radial-menu elements. No message or inference was submitted. Existing
six state-transition checks, TypeScript, scoped lint/format and production build
pass; existing AssistantPanel warnings remain.

## Human-language speech — October 12, 2026

Plain ISO calendar dates and validated date tokens share strict calendar
validation and month/ordinal/year narration, without time-zone shifts. Labelled
opaque IDs, UUIDs and long unlabelled numeric references are named rather than
spelled; semantic identifiers retain exact display values. Monetary precision,
negative signs, percentages, decimal figures and financial quantities remain
distinct. APR/APY expand to their full terms. Plain prose is preserved.

Fifteen focused formatter/token/sentence-bridge checks passed, including
character-by-character date and transaction-ID streaming into the speech sink.
TypeScript, scoped lint/format and production build/worker startup pass. Published
to the local installation. This verifies the speech input, not a fresh audio
intelligibility audition or a model inference run.

## Patch waiting feedback — October 12, 2026

Thread state now exposes a compact floating `role=status` surface: Thinking…
before assistant text, Replying… once text arrives, absent when the run ends.
The dot animates opacity only and is static under reduced motion. No percentages,
invented tool stages, extra page space or per-frame React updates. The shared
synthetic browser harness held an intercepted response to prove visible waiting,
then checked removal after completion and Stop. Inspected
[waiting feedback](../engineering/previews/patch-thinking-status.png).
TypeScript/scoped lint/format pass; existing AssistantPanel warnings remain.
This verifies presentation lifecycle, not real-model latency or answer quality.

## Budget paired visual contract — October 12, 2026

User's 1456×853 Budget capture shows the allocation ring using the left side of
a full-width panel while the right remains largely empty. Pair planned targets
with recorded period purchases/refunds, using the existing Spending rhythm
Koota/TypeGPU composition. Use equal desktop columns, a 16px gap and aligned
tops; stack at constrained component widths. Render spending once, preserve its
table controls, and show a concise missing-activity state rather than invented
velocity. Patch stays overlaid and receives no layout slot.

Implemented through a `secondaryVisual` composition slot in HouseholdBudget;
PlanSpending now renders once beside the ring. Synthetic captures confirm equal
desktop columns (538px each) and one column at 820/390px, with no document
overflow or page errors. Inspected the [desktop pair](../engineering/previews/budget-paired-1456-dark.png).
Existing source TypeScript and scoped lint/format pass. Published with the visible
Patch effort selector to the local production installation; production build and
worker startup pass. The effort browser check used intercepted synthetic settings:
advertised minimal default, complete option list and ultra save payload. No real
inference endpoint was probed. Existing household data and credentials are retained.

## Connected repair and acceptance — October 12, 2026

Seven bounded Luna/high assignments implemented the findings below. Lead review
corrected duplicated allocation rows, the Plan rail breakpoint, and Mortgage's
principal hierarchy before browser acceptance. Paper Desktop was closed; this
pass directly inspected saved boards and contracts, not current Paper edits.

| Finding | Repair | Evidence |
| --- | --- | --- |
| Budget lacked individual period targets behind the graphic | Exact allocation subtotals appear for the pinned group; hover inspects without expanding rows. Payroll and unresolved amounts remain distinct. | [Inspected budget](../engineering/previews/repair-20261012-budget-inspected-1440-dark.png); TypeGPU canvas drew; category activation revealed Groceries and Flexible spending. |
| Accounts lost column labels while scrolling and repeated supporting copy | Column labels live in the scroll region with a sticky header; shortened empty-state copy. | [Accounts](../engineering/previews/repair-20261012-accounts-1440-dark.png); keyboard PageDown kept the header aligned. |
| Mortgage detail buried principal and lacked an editing workspace | Principal leads the payoff explorer; loan terms use grouped inputs and a linked-statement rail where space permits. | [Mortgage](../engineering/previews/repair-20261012-mortgages-1440-dark.png), [tablet editor](../engineering/previews/repair-20261012-loan-terms-820-light.png). |
| Month-end outcome lacked a visual allocation explanation | Koota/TypeGPU flow partitions exact saved surplus into goals and remainder; protected funds stay outside the flow. Accessible destinations support pin, Escape and clear. | Shared month-end journey passed save/reload, reader permissions, renderer draw and selection. |
| Plan payoff lost its metric rail inside the narrower bento cell | Rail responds to its own 42rem container threshold; compact mode puts metrics before the plot. | [Plan desktop](../engineering/previews/repair-20261012-plan-1440-dark.png), [phone](../engineering/previews/repair-20261012-plan-390-light.png). |
| Investments could attach targets to a disposed selection scope after route return | Stable scope store publishes lifecycle changes; target attachment checks current ownership. | Shared Investments lifecycle slice passed initial load, three route returns, pin/Escape and reload. |
| Patch's authored saved-review question incorrectly entered model chat | Exact normalized suggestion prompts use shared typed facts; open-ended questions retain chat-first routing and 204 fallback. | Actual Patch month-end UI returned matching saved revision with zero chat requests. Separate intercepted-204 transport check proved open-ended routing, without inference. |

The disposable authenticated synthetic app produced 39 route/theme/width captures
across Plan, Budget, Accounts, Investments, Mortgage, Paycheck reviews, Month-end
and Setup, with no horizontal document overflow or page errors. Changed routes
include desktop/tablet/phone in both themes; loan editor has three further captures.
Screenshots were visually inspected, including Plan's compact reading order,
Budget's default and selected composition, and Mortgage's hero/editor hierarchy.
TypeScript and scoped formatting pass. Scoped lint has no errors; existing
effect/manual-memoization warnings remain. Behavior (69), allocation/budget
geometry (20), and saved-fact (25) checks passed during the wave.

Still open: actual category spent/remaining attribution, evidence-backed asset
coverage, comparison to the latest Paper edits, native iPad Safari acceptance,
and broader empty/error-state visual coverage. The captures use independent
synthetic records; no private app, provider data, or model was invoked. This is
a verified source repair, not a production deployment or full mockup-parity claim.

## Page-by-page alignment pass — October 12, 2026

Reference set: Afterhours boards 04/05, onboarding 08, accounts 09,
investment decisions 10, mortgage payoff 15, Paper pages Plan/Budget/Mortgage/
Investments/Accounts/Setup, and `FINAL-VISUAL-CONTRACT.md`. Real records and
synthetic fixture records remain authoritative; reference values and unavailable
charts are never copied as data.

| Route | Alignment made or already present | Remaining evidence/gap |
| --- | --- | --- |
| Plan | Payoff projection now shares the lead row with reserve and card-payoff summaries; allocation and recorded-spending charts remain paired below. | Compare fresh desktop, tablet and phone captures to board 05; eligible-asset comparison remains data-dependent. |
| Budget | Period/freshness and saved spendable/reserved summary now lead; pay-allocation and recorded-spending graphics precede the detailed allocation rules. The rules section is labelled “Allocations.” | Its current charts still do not provide the Paper flexible-category plan/spent/left table; add only when supported by authoritative activity. |
| Investments | Selected holding decision/price ladder and portfolio mix now form the first responsive bento; mix is rendered once. | Fresh screenshot acceptance against Paper goal-aware decision and tax-lot pages. |
| Mortgage | A valid payoff explorer now precedes statement and terms disclosures; reconciliation and missing-evidence paths remain intact. | Fresh screenshot acceptance against board 15; detail pages still need a separate visual pass. |
| Accounts | Destination and page title are “Accounts”; the transaction section is “Activity,” with the duplicate Accounts panel heading removed. | Fresh capture acceptance against board 09; provider mapping stays supporting detail. |
| Paycheck reviews | Active mapping and outstanding review rows use the shared attention marker to distinguish work requiring action. | No dedicated Paper board; use the page contract and current review states. |
| Month-end review | Existing saved surplus/protection/allocation result leads, with evidence editing disclosed below. | No dedicated Paper board; review the real outcome chart/table opportunity once representative synthetic evidence is available. |
| Setup | The pay-period preview already renders an exact allocation graphic only when known values support it; unknowns remain explicit. | Fresh responsive capture acceptance against board 08. |
| Sign-in | Single identity action remains the lead; no finance preview or product navigation. | No matching visual board; verify passkey behavior separately. |

Checks for this pass: TypeScript, changed-file lint/format and whitespace checks
pass. The synthetic server could not start from the primary checkout because the
private app already owns vinext's per-checkout dev lock; it was left running and
untouched. No fresh browser screenshot is claimed, and native iPad acceptance
remains separate.

## Order worksheet and Patch clearance contract — October 5, 2026

Board 10 preserves price/ladder/result hierarchy. A compact Order worksheet
disclosure follows a captured comparison and is also available from its recorded
history. Copy its immutable lot/quantity/date/price/fees/outcomes and provenance;
show incomplete tax evidence and broker support as unknown. No invented limit,
stop, time-in-force, session or lot-selection capability. This is a human-review
worksheet, not acceptance of a broker-ready plan or reconciliation lifecycle.

The floating Patch boards keep individual controls around the character, with
the page visible between them. At most three ranked suggestions retain an orbit where
space permits. Placement treats visible chart wrappers and primary controls as
protected regions, stays within the visual viewport above navigation, and
recalculates on meaningful layout events. If an orbit cannot fit, offer a compact
accessible suggestion-list fallback instead of covering a plot. Keep an orbit
within 128px of its preferred position beside Patch; do not move it to a distant
headline. Compact placement is 56×64px, with the model at 56px. The list stays in
page flow above the bottom navigation and uses the existing theme canvas.
No frame polling,
financial data duplication, inference probes or voice changes.

Acceptance uses the shared compiled synthetic harness: worksheet facts/copy,
fresh/stale history and reader access, plus Plan/Investments Patch open/scroll/
resize and light/dark 390/820/1456px captures. Check actual protected-region
clearance, navigation and keyboard accessibility. Native iPad remains separate.

Published scoped release `16412339-d776-49fc-9936-018f8f143db3`, based on
`213778af-c6fe-416e-9020-bf724df4960b` plus sixteen runtime files and one placement
test. Luna agents prepared the worksheet, placement and shared acceptance;
lead review corrected distant orbits, missing short-list rendering, desktop
compact-size overrides, navigation-obscured controls and the unthemed flow area.
Chart changes only mark existing protected wrappers; their custom renderers and
financial calculations are preserved.

Final compiled synthetic acceptance: `YACHT_INVESTMENT_TEST_SLICE=sale-availability`
with the shared Investments journey passes authenticated comparison save,
history/reload, captured facts and actual clipboard contents, price expiry and
reader access. Inspected the [desktop worksheet](../engineering/previews/sale-estimate-stale-history-1456-dark.png)
and [phone reader worksheet](../engineering/previews/sale-estimate-reader-390-light.png).
The fixture's missing holding-period evidence correctly leaves tax/net unknown;
this is not proof of a completed tax estimate or a broker-ready order plan.

`YACHT_PATCH_CLEARANCE_ONLY=1` with the shared responsive journey passes
1456/1180/820/507/390/320px in both themes: every marked Plan/Investments chart,
visible pointer targets, ranked suggestions, navigation, keyboard, calendar,
chat open/close, tuck and retained unsaved input. No page errors, financial
writes or model requests. The same bounded journey passed normal motion at
1456/390px in both themes before the final canvas-background correction;
the final build's full matrix uses reduced motion. Inspected [desktop chart clearance](../engineering/previews/patch-chart-desktop-dark-Plan-2.png),
[tablet fallback](../engineering/previews/patch-protected-portrait-light-Plan.png)
and [phone price ladder](../engineering/previews/patch-chart-phone-dark-Investments-0.png)
against the floating references. Placement stops hidden model work and uses
layout events, not per-frame React positions.

Scoped TypeScript, formatting, eighteen domain/placement checks, production
build and worker startup pass. Scoped lint has no errors; existing warnings
remain. Published bytes match the seventeen-file scope. Anonymous live routes
return 200 and environment metadata remains private. Current and the verified
`213778af` rollback are retained. Broker capability profiles, imported open
orders/reservations and order reconciliation remain open. Open conversation and
guided-tail compositions are preserved, not newly accepted clearance behavior.
Native iPad, private Setup save and complete mockup fidelity remain unaccepted;
inference hold remains active.
Removed the owned temporary source/build/logs, obsolete release and all five
synthetic fixtures; retained useful synthetic captures. Disk reports 62GiB free.

## Secondary Plan and blocked Investments contract — October 5, 2026

Boards 05/07 guide Plan's compact secondary grouping: the existing graphic
budget summary shares a row with a stack of month-end review and reserves.
Use 16px gaps, an 8:4 desktop split and equal tablet columns; phone becomes
Budget, month-end, reserves in reading order. If Budget already appears beside
allocation, keep month-end and reserves paired without duplicating the ring.
Reserves use one quiet panel, including empty states; populated reserves retain
their exact Koota/TypeGPU meters. No forced heights or clipped financial values.

Board 10 guides Investments: observed price, its freshness and the custom chart
lead. An unavailable/stale price must not expose a large disabled comparison
editor. Keep a compact sale-estimate state and recorded comparison history;
restore the full editor only with eligible evidence. Preserve owner/reader
permissions, manual price/source actions, exact calculations and provenance.
Short labels replace routine instructions, not financial uncertainty.

Acceptance: compiled synthetic save/reload, stale/no-price/fresh/reader states,
saved history with stale evidence, grouped Plan with empty and populated
reserves, light/dark 390/820/1456px captures, no overflow, and existing custom
chart draw/inspection evidence. Native iPad remains a separate requirement.

Published scoped release `213778af-c6fe-416e-9020-bf724df4960b`: the preceding
verified release plus four runtime files. Three Luna agents prepared the
presentation, shared browser journeys and static integration review. Lead
inspection corrected uneven panel bottoms and distributed reserve spacing;
the final grouping uses CSS fill with content aligned at the top, not fixed
heights. Existing custom budget and reserve charts remain in place.

Inspected final [desktop panels](../engineering/previews/plan-secondary-1456-dark-populated.png),
[tablet Plan](../engineering/previews/plan-secondary-context-820-light-populated.png),
and [phone Plan](../engineering/previews/plan-secondary-context-390-dark-populated.png)
against boards 05/07. Compiled synthetic acceptance passed empty and populated
reserves at 390/820/1456px in both themes, aligned tablet/desktop borders, phone
reading order, no overflow, actual fragment destination visibility, reserve save
through the API and SQLite, TypeGPU draws, keyboard inspection and reader denial.
The Budget details already contained reserve controls; the fix waits for their
authorized data before scrolling to the selected fragment.

Compiled Investments acceptance passed missing/stale/fresh price states,
recorded comparison persistence, result retention after price expiry and reader
history navigation. Inspected the [compact missing-price state](../engineering/previews/sale-estimate-no-price-390-dark.png)
and [fresh editor](../engineering/previews/sale-estimate-fresh-820-light.png).
The synthetic comparison lacks holding-period evidence: it correctly retains
its economics and provenance while displaying “Estimate unavailable” for tax;
this is not evidence of a completed tax estimate. Price expiry no longer remounts
the captured comparison, while permission changes still reset the editor.

Root/scoped TypeScript, changed-file formatting, eight unchanged domain/geometry
checks, production build and worker startup pass. Scoped lint has no errors;
existing effect/unused-import warnings remain. Published source matches the
reviewed four-file scope; anonymous live health and private environment checks
pass. Removed owned synthetic fixtures/builds and the obsolete release; retained
current plus `0e5eb208-fe6a-432c-8adc-f5806bab5a86` for rollback, with 56GiB free.
Private Setup save, native iPad, multiple-reserve packing, the Budget-already-in-
activity variant and full mockup fidelity remain unaccepted. Patch overlay
placement and investment order instructions are the next reviewed gaps;
inference hold remains active.

## Card payoff composition contract — October 5, 2026

Boards 05/07 remain the reference: outcomes lead, their charts carry the detail,
and editors live on dedicated pages. Add one compact Plan card-payoff section
after mortgage freedom. Each saved credit account gets its own currency-labelled
balance, exact scheduled payoff/next payment and the existing orange
Koota/TypeGPU payoff line at 112px. Keep 16px gaps/padding, Anton balances,
Space Grotesk headings, Inter labels and muted mono dates. Use paired cells only
when the containing section has room; a lone card fills a short horizontal row.
Phone remains an ordered stream. Preserve
system light/dark surfaces and existing line inspection/keyboard behavior.

Do not aggregate currencies, invent progress percentages or render statement
forms/schedules on Plan. Missing statements, missing payment rules, expired
schedules and stale projections get concise truthful states plus a Budget link.
The detailed card controls remain on Budget, reached through a stable fragment.
Acceptance requires synthetic save/reload, matching authorized projection data,
real GPU draws/fallback, responsive captures and read-only behavior.

Published scoped release `0e5eb208-fe6a-432c-8adc-f5806bab5a86` from the previous
verified release plus five runtime files. Plan now consumes the existing authorized
credit-card book and exact saved-budget projection. Budget retains the statement
editor and CSV schedule; Plan contains neither. Missing statements and payment
rules show short next steps without fabricated dates or curves. Each account
retains its currency; no combined balance is invented.

Three Luna implementors prepared presentation, shared browser acceptance and the
mortgage label correction. Lead comparison against boards 05/07 rejected the
first summary's empty half-row and excessive height, then found clipped chart
dates. The final composition fills a lone row, remains below 310px at tablet/
desktop widths and retains chart label padding. Inspected final
[desktop summary](../engineering/previews/card-summary-1456-dark.png),
[tablet Plan](../engineering/previews/card-plan-820-light.png), and
[phone Plan](../engineering/previews/card-plan-390-dark.png).

Compiled synthetic acceptance passed statement save, paycheck budget save/reload,
exact balance/payment/payoff parity, missing-statement/no-rule states, actual
TypeGPU ink at authoritative geometry, six theme/width summary captures,
compact keyboard popover bounds, unclipped labels, CSV export, reader controls,
settled/hidden rendering and separate SVG fallback on Budget and Plan. The shared
saved-mortgage journey also passed persistence, Plan/detail parity, what-if return
and CSV controls. Twenty-nine domain/service/geometry checks, root/scoped
TypeScript, changed-file formatting, production build and worker start/stop pass.
Lint reports four existing effect/unused-import warnings and no errors.

The final link check found that a URL fragment alone did not reach asynchronously
loaded card controls. A bounded layout effect now scrolls when the authorized
card book becomes ready and that fragment is selected. The shared journey
asserts the destination controls are actually visible, not merely that its URL
changed; the compiled journey passed again after the correction.

Source inspection corrected an earlier review assumption: the mortgage what-if
replaces the saved extra-payment events in that comparison; it does not add to
them. Its label now reads “Monthly extra principal (what-if)”. Calculations and
saved strategy remain unchanged.

The local private app is running at `https://yacht-club-live.localhost:1355`;
anonymous pages return 200 and environment metadata remains private. No private
financial responses/screenshots or household writes were used for acceptance.
Native iPad, populated multi-card packing, the user's private Setup save and
complete mockup fidelity remain unaccepted. The long secondary Plan stack,
blocked Investments and Patch overlay placement remain the next product gaps.
Retained the final release and verified rollback
`95fbe18d-e23f-478b-bdff-95094a0d54a0`, discarded the intermediate build, stopped
the synthetic server and removed its fixture/source/caches. Disk reports 56GiB
free. Current source/provider/household data and backups remain intact.

## Responsive repair — October 5, 2026

Reference: boards 05 and 07, Plan's amount/action pair, full-width mortgage
plot and paired activity charts. Preserve the roughly 2:1 lead pair and 1:1
activity pair while their container is wider than 640px; below that, keep one
ordered stream. Retain 16px composition gaps, readable DOM values and the
existing Koota/TypeGPU charts. Generated illustration values are not fixtures.

The earlier overflow-only check missed a real failure. Grid columns followed
viewport width while Item spans followed content width. At 899px, 900px and
1200px, the full-width mortgage Item occupied only half its section. Navigation
rail expansion reduced content width and exposed the disagreement.

Section and Bento now use one nearest named container for columns and spans.
The frame owns container width; an inner grid queries it. Tablet Plan uses 4:2
lead spans and 3:3 activity spans in six columns; a lone chart stays full-width.
The full navigation rail starts at 1280px, where expanding it leaves enough
content width to preserve the wide grid. This is a shell fit constraint within
the existing width-based design, not device detection or a JS measurement loop.

Development evidence: 48 resize samples across 390–1600px in both directions
keep the mortgage full-width with no page overflow. Directly inspected
[820px](../engineering/previews/resize-after-820.png) and
[1200px](../engineering/previews/resize-after-1200.png) captures against boards
05/07. The compiled production slice then passed 19 widths in both directions,
eight light/dark Plan captures and nested paycheck Bento placement. Directly
inspected [tablet light](../engineering/previews/responsive-layout-plan-820-light.png),
[1200px dark](../engineering/previews/responsive-layout-plan-1200-dark.png),
[phone](../engineering/previews/responsive-layout-plan-390-dark.png) and
[opened paycheck](../engineering/previews/responsive-layout-paycheck-1200-dark.png).
This slice corrects packing; it does not establish full mockup fidelity or
native iPad Safari/PWA acceptance.

Prepared-budget resume also passed the shared synthetic Setup journey: the
completed owner can reopen the stage on Budget; Cancel/reload preserves it;
unmapped candidates keep Save disabled; explicit mapping/Save consumes the
stage and survives reload. Read-only UI excludes the imported review, and a
direct denied mutation leaves SQLite state unchanged. This does not confirm
the user's previously reported private Save-draft failure has been resolved.

Published scoped release `95fbe18d-e23f-478b-bdff-95094a0d54a0`, based on the
previous verified release plus `layout.tsx`, `household-shell.tsx`,
`household-plan.tsx` and `vite.worker.config.ts`. Workspace/scoped TypeScript,
changed-runtime lint/format and production build/worker start-stop passed.
Navigation to Investments/Mortgage passed. Its initial POST-only mutation
assertion was corrected to inspect Fate operation kinds; the observed POST
prefetch was a query, not a write. Unknown request shapes still fail closed.

The private launcher is running at `https://yacht-club-live.localhost:1355`.
Anonymous Plan, Budget, Accounts and sign-in pages return 200; environment
metadata remains private. No private financial response or screenshot was
captured and no setup/budget was activated. Kept that release plus rollback
`d46fab55-b41a-4bb0-93fd-c167ca4b64c4`; stopped the disposable synthetic server
and removed its keys/database plus temporary source/cache. Disk reports 56GiB
free. The 812KiB worker now excludes the redundant browser model tree.

## Current production review — October 5, 2026

Verdict: recognizable Yacht Club compositions now exist, but the complete
household experience and mockup fidelity remain unaccepted. Three Luna agents
audited storage/build size, product integration and fresh screen captures; the
lead reviewed the images and corrected findings that confused optional what-if
inputs or sparse fixtures with defects. This snapshot supersedes the historical
screen critique below where the implementation has changed.

### Goals we are judging

- One saved household strategy drives pay-period budgets, debt payments,
  mortgage extra principal, reserves, investing and tax-aware conditions.
- Plan makes available spending, mortgage freedom, card debt progress, protected
  savings and the next useful decision apparent through charts and short labels.
- Real read-only SimpleFIN records and separately sourced market prices replace
  demo inputs, with provenance, freshness and durable reconciliation.
- Investment decisions explain a condition, sale quantity/lot, after-tax goal
  consequence and usable external order instructions.
- Patch explains the same authorized facts through the shared tool catalog,
  with floating controls and local speech that respect the page.
- Desktop, iPad and phone retain the selected graphic hierarchy; the persistent
  private installation remains separate from disposable synthetic tests.

### Review conditions and evidence

Restarted the existing private production release
`d46fab55-b41a-4bb0-93fd-c167ca4b64c4` at
`https://yacht-club-live.localhost:1355`. No household setup, account mappings or
budget were changed. Fresh captures use that **same production bundle** on an
independent synthetic instance, with real provider claims and model requests
disabled. They are not captures of private household values or proof that its
prepared plan has been applied.

Reviewed nine routes at 1456px dark, 820px light and 390px dark, plus opened Budget
editor, paycheck review, Setup Pay step, Goals, account connections and Patch.
The 27 route/width checks reported no horizontal overflow, runtime errors or
failed HTTP responses. Most phone/tablet images show the first viewport;
desktop and opened editor captures include full pages. Fixed bottom navigation
in a full-page image does not by itself prove an unreachable control.

The existing saved-mortgage journey passed budget save/reload, Plan/Mortgage
projection parity, what-if return, CSV controls and responsive fit. Initial
missing-contract fixture evidence was corrected before the successful run.
Chart inspection at three positions showed a single line-anchored popover,
changing exact month/amount, remaining in frame and disappearing on pointer
exit. An initial hover too far from the line correctly showed no popover.
The extra interaction pass required refreshing an expired synthetic login;
that 401 was not a failure of the private household's session.

Native iPad Safari/PWA, full motion/performance, push/offline, real provider
freshness and private Setup Save-draft success remain unverified in this pass.
The inference endpoint hold remains in force; no Patch generation was sent.

### Screen findings

| Screen / fresh evidence | What now works | Remaining gap |
| --- | --- | --- |
| [Plan desktop](../engineering/previews/review-20261005-plan-1456-dark.png), [tablet](../engineering/previews/review-20261005-plan-820-light.png) | Dominant amount, payoff metric rail/plot, paired allocation/spending charts; real TypeGPU/Slug draws. | Still a 1562px desktop / 2122px tablet stack. Low-value empty/single-item sections get large footprints. At 820px the lead/action pair stacks. Active card payoff has no compact Plan summary; details exist only on Budget. |
| [Budget](../engineering/previews/review-20261005-budget-1456-dark.png), [editor](../engineering/previews/review-20261005-budget-editor-390.png) | Custom allocation ring, per-paycheck target, editable allocation and flow/rhythm detail. | Phone ring/summary is tall; editor remains a long field stack. Current-period chart and future-dated target row need clearer period context. Published `/budget` does not resume the prepared import review; a source fix exists but is unpublished. |
| [Mortgage](../engineering/previews/review-20261005-mortgages-1456-dark.png), [inspection](../engineering/previews/review-20261005-mortgage-inspect-55.png) | Saved mortgage opens automatically; plot/outcomes and single inspection popover work. No required scenario picker. | “Extra monthly principal” is ambiguous: zero is an additional what-if, while the plotted planned payoff already includes the saved per-paycheck amount. Clarify the label. One tall bordered card and many disclosures still read as a report. |
| [Investments](../engineering/previews/review-20261005-investments-1456-dark.png), [phone](../engineering/previews/review-20261005-investments-390-dark.png) | First holding selected; price/basis/gain, ladder and rule are coherent. After-tax sale comparison and generated evidence exist. | Stale warning repeated; blocked quantity/date/fee estimator remains prominent. Phone toolbar/metadata delay the ladder. External order-instruction review has domain validation but no connected UI. |
| [Paycheck review](../engineering/previews/review-20261005-paycheck-open-1456-dark.png) | Selected saved review leads with remainder, allocation flow and recorded spending; opens cleanly. | Updated-budget action still adds a separate wide panel and repeats its premise. Pending/blocked first-use acceptance needs its own state evidence; a completed-only inbox is not a defect. |
| [Month-end](../engineering/previews/review-20261005-month-end-reviews-1456-dark.png) | Missing priorities yield a specific next step. | Current fixture cannot demonstrate the populated proposal. Goals are reached through Investments, making the household-wide configuration path indirect. Do not invent a proposal to fill the screen. |
| [Accounts](../engineering/previews/review-20261005-accounts-1456-dark.png), [phone](../engineering/previews/review-20261005-accounts-390-dark.png) | Toolbar, compact account rows and aligned activity match board 09 much better. | Phone toolbar wraps across three rows; accounts push activity down. Missing reported balances here are a fixture state, not proof that SimpleFIN is broken. Real connection/mapping acceptance is still required. |
| [Setup Pay](../engineering/previews/review-20261005-setup-pay-1456-dark.png), [preview](../engineering/previews/review-20261005-setup-1456-dark.png) | Active editor plus adjacent preview; clear step/action structure. | Preview caveat repeated three times. Saving basics, reviewing imported sections and activating budget remain too fragmented. User's private Save-draft failure is unresolved, despite passing synthetic regression for the published fix. Tax assumptions/legacy sell-rule source sections do not automatically import. |
| [Sign-in](../engineering/previews/review-20261005-sign-in-1456-dark.png) | Balanced quiet entry screen; no new route error. | No direct approved board and no new passkey/enrollment acceptance in this audit. |
| [Patch](../engineering/previews/review-20261005-patch-1456-dark.png) | Floating character and ranked top-three suggestions; no giant chat panel. Shared financial reads exist. | Suggestions cover spending plot and investment-signal content. Place them using protected page regions. Grounded generation/speech correctness is not accepted merely by opening the character. |

Single-category rings, one-purchase spending bars, missing reserve policy,
unconfigured investment coverage and stale manual quotes are truthful synthetic
states. Their presentation can improve; they are not evidence that the charts,
reserves or quote adapters are absent.

### Next acceptance order

1. Resolve the private Setup save failure and publish/verify the prepared-budget
   resume handoff. Demonstrate the user's reviewed strategy surviving reload;
   confirm read-only account mappings and stock-price freshness separately.
2. Give Plan a compact card-debt summary and pack its secondary decisions into
   the board 05/07 hierarchy. Preserve the tablet lead/action relationship.
3. Compact blocked Investments, then connect reviewed external order instructions
   to the existing after-tax result rather than adding another independent form.
4. Protect chart content from Patch suggestions; compress phone toolbars and
   duplicate Setup/review copy.
5. Validate the populated month-end/coverage/reserve states, native iPad, motion,
   push/offline and grounded Patch when its endpoint hold is released.

### Disk containment

Cleared only the measured uv download/build cache: 95,128 files, 3.1GiB reclaimed.
Available disk reports 57GiB. Kept private databases, keys, encrypted backups,
installed dependencies, QA browsers, source assets and current-plus-one-rollback
production releases.

Each retained release is about 1.8GiB and contains five physical copies of
Patch's browser model tree. The server-only worker was unnecessarily copying
`public/`; `vite.worker.config.ts` now uses `publicDir: false`. Its isolated
temporary build passed with an approximately 812KiB output and no browser asset
tree, saving about 339MB per **future** release. This source change is not yet
published; it did not reclaim the existing release copies.

## Historical baseline — October 1, 2026

The user rejected the current product appearance as a tech demo despite the
implementation volume. Feature expansion and broad hardening are displaced by
screen-by-screen visual repair. The selected mockups remain the acceptance
reference; the current implementation is not an alternative design direction.

## Reference and review conditions

Root directly inspected boards 04 (light), 05 (dark), 07 (tablet), 08 (setup and
paycheck), 09 (accounts), 10 (investment decisions), and 15 (mortgage payoff).
Boards are 1536×1024 composite presentations: compare the relevant application
region, not the decorative device frame, invented copy or sample values.
Current desktop captures are 1456×1000 in `docs/engineering/previews/audit-*`.
These show the actual synthetic installation. It has accumulated 99 accounts,
multiple overlapping paychecks and stale quotes; this is a stress fixture, not
an acceptable household demonstration. Do not erase those facts to disguise
layout failures. Use a separate coherent synthetic household for final normal
state comparisons, alongside the existing unknown/stress state.

The first Investments/Paycheck captures caught loading transitions. They were
replaced after waiting for loaded controls/content. Do not critique those blank
frames as final page layouts. Their transition behavior still needs examination.

## Shared visual contract

Intent: a household sees what is available, what moves mortgage freedom closer,
and which decision needs attention. The signature is the relationship between
income flow, investment triggers and mortgage outcomes. Reject a catalog of
calculators, equal-weight nested panels and a database administration aesthetic.

Retain carbon/graphite and bone/chalk, orange commitments, violet assets, acid
primary actions; Anton only for dominant amounts, Space Grotesk hierarchy, Inter
controls, sparse Plex metadata. Use quiet thin boundaries and 4px spacing rhythm.
The desktop rail serves the page; it must not be followed by a second persistent
navigation column that squeezes the main decision. Preserve 44px interaction
areas while making visible controls and metadata compact.

Target hierarchy at wide widths: approximately 8/4 lead/action, a dominant
full-width outcome plot, then complementary 6/6 supporting regions. Use existing
container layout controls. Tablet preserves relationships when they fit; phone
becomes an ordered linear stream. Unknown values get a designed explanatory
state, not a giant amount font. Never invent amounts, asset growth, confidence
bands or a crossover to copy artwork.

## Screen critique and repair order

### 1. Plan — failing composition

References: 04/05 overview, 07 tablet; current `audit-plan-desktop.png` and
`audit-plan-full.png`.

- The account-data banner is ahead of the primary household outcome. Its status
  should remain accessible without consuming the lead visual position.
- “Not yet known” is set as a giant number and collides with Reserved. This is a
  real layout defect, not a consequence of synthetic data.
- The page is a roughly 4300px sequence of independent sections. The mockup's
  lead → mortgage → flow/rhythm → month-end relationship is lost.
- A tall payoff calculator dominates, but investment coverage is much farther
  down. This does not visually explain the household's mortgage freedom strategy.
- Multiple empty debt cards and verbose evidence descriptions compete with the
  plan. A missing allocation still leaves a large chart-sized blank footprint.
- Budget editing is at the far end of the document instead of feeling connected
  to the current pay-period allocation.

First repair: reorder and compose existing facts, preserve the 8/4 lead/action,
fix unknown-state typography, restore supporting pair and compact month-end,
then group secondary debt/budget detail. Do not hide requested functionality or
fake a combined financial projection where the model does not supply one.

### 2. Investments — recognizable parts, wrong emphasis

Reference: 10; current `audit-investments-desktop.png`, plus
`generated-sale-coverage-1180.png` / `generated-sale-coverage-390.png` for open
comparison/history.

- Permanent holdings column consumes another fifth of the work area after the
  app rail. The price/rule decision gets squeezed, and price loses its hero role.
- Price ladder is a thin bare line with floating labels; the reference has a
  strong observed mark, meaningful threshold/distance relationship and rule peer.
- After-tax work reads as a full-width input form followed by stacked nested
  outputs. It should read as one sale consequence with subordinate inputs.
- Current and recorded comparison sections repeat headings and disclosures.
  Expanded history grows into a long technical report, particularly on phone.
- Staleness is repeated in multiple places while the actionable refresh path is
  remote from the warning. Preserve staleness, consolidate its explanation.

Repair: stable holding context with compact selection, dominant price/basis/gain,
ladder beside rule, compact outcome then goal consequence. History/evidence is
secondary. Retain all financial provenance behind clear disclosures.

### 3. Mortgage — scenario UI still owns the experience

Reference: 15, with 13/14 for editors; current `audit-mortgages-desktop.png`.

- Add statement is isolated on its own line. Principal summary is oversized
  compared with the decision chart and uses excessive vertical height.
- A saved scenario name, scenario picker, Edit scenario and New scenario appear
  before the payoff tool. This contradicts the selected single mortgage tool.
- Nested panels repeat Mortgage freedom and create a boxed report appearance.

Repair: title/statement context and compact principal, one comparison control,
large plot, three aligned outcomes and schedule disclosure. Move historical
experiments to optional detail; the saved household mortgage loads immediately.

### 4. Paycheck review — an inbox before a plan

Reference: right side of 08; current `audit-paycheck-reviews-desktop.png`.

- The default is a large queue with raw “blocked” statuses and Open review
  buttons. It offers no compact explanation of what the household should do next.
- Opened review (`audit-paycheck-open.png`) occupies only the left half of the
  desktop workspace, repeats Unavailable across several metrics and puts the
  actual blocking explanation near the bottom. The selected blocked state should
  lead with the missing decision and compact known deposit, then reveal details.

Repair: retain inbox selection, make the selected review's amount/flow and
income/commitment/savings rows the decision surface. Give blocked states a
specific next action. Avoid turning status codes into product language.

### 5. Month-end — ledger form rather than a review

References: 05 compact month-end action and 08 review grammar; there is no
separate approved detailed month-end board. Current `audit-month-end-reviews-desktop.png`.

- Long explanatory text and several similar amounts compete; the editor is
  equally prominent whether entering evidence or reviewing a saved proposal.
- The orange hero styles available surplus like a commitment. Labels and verbose
  source fields dominate the page.

Repair: proposal leads, protected amounts form a concise breakdown, allocations
are aligned rows, and evidence editing opens deliberately. Keep uncertainty and
reconciliation requirements explicit without presenting everything at once.

### 6. Accounts & activity — excessive administration density

Reference: 09; current `audit-accounts-desktop.png` / full capture.

- Four global actions sit below the title rather than a deliberate toolbar.
- Every unknown balance repeats a large warning/value and multiple metadata
  lines. Account rows become tall and dominate the activity relationship.
- Refresh floats midway across the heading. Activity lacks the reference's
  immediately legible column-header hierarchy in the captured first viewport.
- Connected provider panels produce a very long document. The fixture's many
  connections exaggerate this, but disclosure/selection should handle volume.

Repair: compact account identity/balance rows, cohesive toolbar, clearly aligned
activity table, and a deliberate connection-management region. Missing balance
must remain truthful, but should not be the dominant repeated typographic object.

### 7. Setup, device settings and sign-in

Reference: 08 (active editor + preview), 24 for agents; current `audit-setup-desktop.png`.

- Setup mixes one-time household capture, account connection and device settings
  in the same short page. Several unrelated acid buttons compete with Continue.
- Step labels are small; the preview has ordinary-value typography and little
  relationship to the editor. The composition reads as a generic settings form.
- Opened device settings (`audit-device-settings.png`) continue the page into two
  more setting columns and an oversized Approved agents heading. Their visual
  hierarchy competes with setup. Sign-in still requires direct review.

Repair: one active task and one relevant preview, a consistent step/action row,
clear separation of subsequent household editing from device administration.
Keep SimpleFIN entry in the app. Do not add slogans from the generated reference.

### 8. Floating Patch and secondary editors

References: patch-floating boards override the docked Patch in 07. Latest durable
chat screenshot proves restoration, not design acceptance. Inspect open Patch,
suggestions, budget editor, tax/lot editors and statement editor after their
parent screens. Preserve separate floating elements and the visible page.

Opened editor observations:

- `audit-budget-editor.png`: editing expands every allocation into repeated
  eight-field blocks. This is the database schema exposed as a form. A compact
  allocation list should retain context and expand the one allocation being
  edited; common amount/paycheck changes should be quick. Keep advanced fields
  available without making every edit use them.
- `audit-tax-editor.png`: the entry point is a full-width revision list with
  repeated date ranges and account metadata. Scope it to the selected holding
  context and distinguish current assumptions from history. The detailed tax
  form still needs its own inspection.
- `audit-statement-editor.png`: old principal hero remains ahead of a new blank
  statement form. The form's balance/payment groups are directionally related
  to board 13, but the wrong lead takes nearly half the viewport. In edit mode,
  prioritize the active statement and keep the previous statement as a narrow
  reference rather than a second dominant section.

## Execution and acceptance

One screen implementor at a time, root owns critique and final browser acceptance.
First delegated screen: Plan. No backend changes, dependencies or new generic
frameworks for this pass. Simplify existing compositions before adding components.

For each screen: record owned files; inspect reference; capture before; repair;
compare after at desktop, tablet and phone in both themes; open primary controls;
verify keyboard and reduced motion. Screenshot/DOM overflow checks are diagnostic,
not approval. Root must reject an implementation whose proportions and hierarchy
still look unlike the selected board. Record remaining deviations honestly.

## First Plan revision — not accepted yet

The implementor reordered the lead/mortgage/flow/month-end sequence and demoted
account administration, moved coverage next to the mortgage section, and removed
the unavailable allocation's chart-height reservation. Root inspected
representative desktop, tablet and phone after captures. Desktop ordering
improves, but this is not yet the selected
composition: the mortgage chart and coverage remain separate, secondary content
still dominates page length, and the current fixture has incompatible mortgage
identities and incomplete pay-period evidence.

Root rejected the phone capture: requested width390 produced a453px image;
“Not yet known” overflowed the card because numeric responsive rules and a
nowrap child still applied. Assigned a separate text treatment with no animated
number wrapper, then required first-viewport phone captures and element-bound
checks. No claim of mobile acceptance follows from the first revision.

Follow-up: root inspected `audit-plan-phone-first-light.png` and
`audit-plan-phone-first-dark.png`. Plain unknown text now fits, document width is
390px, and summary/text bounds remain within the card. That defect is accepted
as fixed. The overall screen is still not accepted: title/period, summary and
review consume so much vertical space that the mortgage plot has not entered
the first phone viewport. Assigned a second bounded Plan composition refinement
to reduce repeated context and vertical chrome without shrinking targets or
hiding uncertainty. Remaining screens retain their queued repair contracts.

## Normal-state comparison — October 2

Root prepared a separate temporary synthetic household using the existing
authenticated fixture and demo seed, then added matching mortgage terms and
three independent budget targets through storage APIs. No operator records or
the canonical stress fixture were changed. The new budget awaits paycheck
review; its extra principal must not appear as already adopted in the saved
projection. The delayed synthetic quote remains dated and visibly stale.

Root inspected `audit-plan-coherent-desktop.png`,
`audit-plan-coherent-phone.png` and `audit-plan-coherent-full.png`. The normal
screen is about 2700px tall. Reordering helps, but the approximately 700px
mortgage region still pushes the flow/rhythm pair below the first desktop
viewport. “Your saved budget” and a second principal context row add unnecessary
space ahead of the plot. The numeric lead also wastes space: Reserved falls to
a separate phone row and sits low on desktop. These are composition defects
independent of the stress fixture. Assigned a Plan-only explorer refinement and
known-amount summary repair; no financial calculations or adoption semantics
change. The second unknown-state phone revision is accepted for spacing and
overflow, not for whole-screen fidelity.

Investments and Mortgage implementors now have bounded, non-overlapping route
ownership. They are directly inspecting their selected boards and simplifying
existing compositions. Browser verification remains serialized; root inspects
each result before acceptance. Accounts, reviews, setup and secondary editors
remain queued with the critiques above, not marked finished.

Root also captured `audit-patch-suggestions.png`, `audit-patch-open.png` and
`audit-sign-in.png` in the coherent fixture and compared Patch with
`patch-floating/01-desktop-chat.png`. Suggestions have the requested three-item
arc, but “More suggestions” and the acid Open chat action crowd its lower edge.
Opening an empty conversation repeats all seven suggestions and places a bare
introductory paragraph directly over the chart. This loses the reference's
individual floating message surfaces and duplicates the suggestion hierarchy.
Keep the composer separate, limit ranked suggestions consistently, and give
actual conversation messages their own readable surfaces; avoid another large
chat box. The successful capture uses Open chat after summon. The earlier
audit's assumption that clicking Patch opens the composer was incorrect, not
evidence that chat was broken.

Sign-in is a quiet centered card using the locked typography and theme. Its
large empty space below the primary action is mainly the reserved error slot.
It is less urgent than the connected screens; preserve stable action geometry
when reducing that space. No standalone sign-in mockup has been approved.

## Bounded repairs reviewed

Investments: root inspected `investments-repair-desktop-dark.png`,
`investments-repair-phone-light.png`, `investments-repair-ipad-portrait-light.png`
and the open rule editor against board 10. The permanent holdings column is gone,
the price is primary, ladder/rule are peers, and the stale-price action is adjacent
to the warning. The unavailable estimate is a compact next step rather than a
disabled form. These hierarchy changes are accepted. Secondary editor placement
and overall phone density still need refinement; this is not full product visual
acceptance. The fixed navigation crossing a full-page screenshot is a capture
artifact, not evidence by itself that the page cannot scroll past it.

Plan: root inspected desktop light, tablet light and phone dark
`audit-plan-composition-*` viewport states and
accepted removal of duplicate budget copy and the repaired summary. The whole
mortgage region is still too tall. Root has taken the remaining overview-specific
work: compact chart viewport, remove duplicated endpoint metadata from visual
reading order, align the three outcomes correctly on phone, and restore the
what-if label/Return to saved budget action that was inadvertently hidden by the
copy cleanup. The financial model, series and saved state do not change.

Shared shell: the compact 88px rail visibly clipped “Investments” in a 1180px
capture. Root increased it to 104px with matching content inset. The active accent
now sits 8px inside its item, following the user's explicit correction; wide
items reserve space for that accent. Browser reinspection remains required.

Patch: root removed the empty transcript's routine introductory paragraph and
reused its existing ranked top-three suggestions instead of repeating all seven.
No assistant/backend behavior changed. Browser reinspection remains required.

## Root browser review and rejected revisions

Root's isolated coherent-fixture run captured `visual-plan-root-desktop.png`,
`visual-plan-root-phone.png`, `visual-nav-root-tablet.png` and
`visual-patch-root-open.png`. The overview plot is now 240px, the navigation label
fits at 1180px, the active accent is inside the item, and the open empty Patch
conversation contains three suggestions without the routine intro. A what-if
comparison exposed Return to saved budget; using it restored the saved projection
and removed that action. These bounded controls and fixes are verified. The
whole Plan is still about 2500px; investment coverage and supporting flow remain
visually separate rather than the fully unified reference composition.

The first Mortgage source revision failed in the running browser: an unsupported
StyleX descendant selector caused a compile error despite TypeScript passing.
Root removed it and implemented the compact amount through component props.
The next actual capture (`visual-mortgage-root-desktop.png`) was rejected because
details still pushed the plot to roughly 650px. The second source revision moves
secondary statement/terms details after the comparison. Root restored a visible
comparison input for the dedicated Mortgage page and removed duplicate saved
budget copy. This final composition awaits the next capture.

The Mortgage implementor attempted the existing Chrome tab rather than the
required isolated harness, stalled at authentication, and captured no evidence.
Root stopped that attempt, took browser verification over and retained source-only
ownership for the remaining correction. No acceptance is based on that attempt.

Accounts actual desktop capture (`visual-root-unexpected.png`, named for an
incorrect test locator expecting Refresh rather than Refresh records) shows
paired panels, aligned activity columns and disclosed provider administration.
The page itself loaded; the locator timeout was not an application failure.
Unknown balance rows remain taller than the reference, and phone/current-state
captures still need review before whole-screen acceptance.

Reviews: root inspected `reviews-paycheck-blocked-desktop-light.png`,
`reviews-month-end-saved-desktop-dark.png` and
`reviews-month-end-unsaved-phone-light.png`. The blocked deposit and next action
lead, and saved month-end proposal precedes its evidence editor. These hierarchy
repairs are accepted. The implementor's 18-state read-only matrix passed without
overflow or browser errors. The unsaved phone form remains long and the empty
Saved proposal panel/copy still needs refinement; this is not full visual parity
or native iPad Safari/PWA acceptance. No financial forms were submitted.

## End of this repair wave

Root inspected final Mortgage desktop light/phone dark captures and Accounts
phone light. Mortgage now reaches the plot in the first phone viewport: one
statement needs no redundant picker, principal leads, the comparison input is
visible, and payment/source detail lives below the tool. Multiple statements
still offer their picker; reconciliation blockers still precede an unavailable
comparison. Source/date/revision and all payment components remain available in
Statement details. Statement edit mode opens directly without the previous hero.
The 12 Mortgage/Accounts viewport/theme checks passed without browser errors or
horizontal overflow; Add statement → Cancel also passed without saving.

Root inspected Setup desktop light and phone dark after captures. Active task
and period preview have a clear relationship; secondary connection/device areas
are collapsed. Phone preview follows the action row, so the instruction/order
deserves another polish pass. Only the initial setup step was exercised; Continue
saves the draft and was intentionally excluded from these visual-only checks.

Root inspected the compact budget editor, then restored the active allocation's
visible name, which the first simplification had accidentally hidden. The final
six-state matrix passed: one active allocation, amount/schedule immediately
editable, advanced Destination available, switching allocations retains one
editor. No Save action was submitted. Final unsaved month-end captures also
verified removal of the misleading empty Saved proposal panel and shorter copy.

Root formatting and TypeScript checks pass. Investments, Setup, Budget, Reviews,
Mortgage, Accounts, Plan, shell and Patch received bounded visual repairs; this
does not certify the entire product as matching the boards. Remaining priorities
are a genuinely unified Plan coverage/flow composition, secondary investment/tax
editor placement, assistant overlay ergonomics and native iPad Safari/PWA
acceptance. Sign-in was reviewed and retained. Broad architecture/hardening work
remains displaced by these visual acceptance gaps.

An intermittent vinext virtual-module 404 interrupted a Setup/Budget capture;
the exact failing URL subsequently returned 200 and fresh isolated runs passed.
No server restart or certificate changes were made. Its cause is not established
and it must not be described as a fixed application issue.

## Follow-through: one mortgage decision and mobile setup order

Board 05's central mortgage region is the reference for this slice: one full-width
surface, a 240px overview plot, aligned payoff metrics and subordinate investment
coverage. Coverage now sits inside Mortgage freedom and consumes that selected
mortgage's ID. A policy for another mortgage cannot appear as its estimate. Keep
the actual evidence and configuration action; the board's illustrative investment
growth/crossover curve is not supported by these records and is not fabricated.
Phone reading order is plot, payoff metrics, coverage, then paycheck activity.

Board 08's setup task and adjacent preview remain the desktop composition. At
phone widths, the active step precedes the period preview, which precedes Continue.
Actions span the desktop footer. This is a source-ready contract pending root's
running-product comparison in desktop/tablet/phone and both system themes.

### Root acceptance — October 2

`visual-composed-{plan,setup}-{desktop,tablet,phone}-{light,dark}.png` records
the actual routes in the independent coherent fixture. Root inspected Plan dark
desktop and Setup light desktop/dark phone against boards 05/08. All twelve
states loaded without browser errors or overflow; phone preview ends before
Continue begins. Coverage configuration opened, displayed its missing-goal action
and cancelled without saving. The original long mortgage comparison was rejected
again; payoff metrics now sit beside the plot at wide component widths and stack
on smaller widths. Coverage belongs to this same mortgage surface and a saved
policy for another statement is explained rather than shown as its totals.

The supporting allocation and spending card boundaries now align exactly in the
wide Plan, with a 140px spending plot. Root inspected the corrected composition;
the aligned pair was 386.55px high in the tested state. Compare a monthly extra
payment → Return to saved budget passed without changing the budget. The top
review card also follows the available summary's height without stretching its
button. Secondary obligations, budget and record health remain below the overview.

The bounded investment implementor worked from board 10. Root rejected the first
duplicate sale-outcome implementation, then the oversized consequence cards.
The shared SaleOutcome now leads with net proceeds and shows quantity, gross,
fees and tax once. Its provenance is disclosed. Goal review moved to its header;
goal evidence and aggregate coverage evidence are secondary. Visible copy still
distinguishes proceeds of this sale from coverage across all selected holdings.
Existing browser journeys now open the date/fee disclosure through the shared
form helper, instead of relying on permanently expanded fields.

Root inspected `visual-sale-current-desktop-dark.png` and phone light after the
final density revision. Six viewport/theme states passed for a current read-only
estimate, and six passed for an existing recorded estimate. One clearly labelled
synthetic quote was appended to the disposable stress fixture for the current
estimate; subsequent checks reused it. All generated reader estimates were
transient, and persisted comparison IDs remained unchanged. Stale evidence kept
Estimate disabled. Calculation evidence and coverage editing remained accessible.
A first historical capture failed on the harness's outdated label; correcting it
to the actual After-tax proceeds label passed without an application change.

TypeScript and scoped formatting pass. Scoped lint reports the existing effect
warnings; they are not a strict clean gate. Native iPad Safari/PWA, real household
setup/connection and complete visual parity remain open. These captures use
synthetic data; no provider token, hosted inference or private records were used.

## Tax-detail composition and chart inspection acceptance

Root directly inspected board 12 before delegating the bounded tax-lot field
repair. The initial editor lacked the holding hierarchy, permanently exposed
optional evidence, and left unrelated investment controls and a distant close
action around the form. The implementor repaired the deliberate desktop columns
and evidence disclosure. Root then composed that editor with the holding's exact
quantity and an adjacent confirmed saved-details summary. On phone the fields
follow Account → profile → original basis → adjusted basis → Source → evidence,
with saved details below the actions. Cancel sits beside Save; unrelated rule and
market controls stay outside the open tax editor. Original basis remains
read-only, and unsaved values never enter the saved summary. The shared FieldGroup
has an optional quiet presentation to avoid nested form panels; its default
presentation is unchanged.

Root rejected an unsupported StyleX ancestor selector when the running compiler
failed, then verified the correction. Final `visual-tax-details-*` (unknown) and
`visual-tax-saved-*` (confirmed metadata) captures cover desktop/tablet/phone in
both system themes. All twelve states loaded without errors or horizontal
overflow. Root inspected saved desktop dark and unknown phone light against
board 12. Evidence disclosure, cancellation of an unsaved Source edit, and
read-only disabled controls passed. No tax edits were saved. The existing
investment journey now opens the optional evidence disclosure before choosing
its source; no second permanent browser suite was added.

Mortgage inspection was verified rather than rewritten. The existing Koota
projection resolves a recorded sample within a 32px screen-space corridor; its
single popover clears the slope and connects to that sample. A transient 650
monthly-payment comparison separates the two lines. Both lines' opening, middle
and ending regions passed plot containment at all three widths and both themes,
with touch cancellation and keyboard Home/End/Escape. The interaction plane has
no pointer border or shadow. `visual-mortgage-inspection-*` captures record this
state; root inspected phone dark. An initial immediate DOM measurement raced the
pending React commit; measuring after two animation frames passed. This was not
treated as a confirmed production chart defect. Nine existing inspection
behavior tests also pass.

TypeScript and scoped formatting pass after integration. Existing effect/ref
lint warnings remain. The tax-policy editor, assistant overlay ergonomics,
complete reference parity and native iPad Safari/PWA acceptance remain open;
these source and synthetic-browser checks do not complete the full product goal.

## Tax assumptions and floating Patch — October 2

The bounded tax-policy agent replaced the repeated record list with one picker
and selected scope/rate summary; all 19 stress-fixture sets remain reachable.
Scope and rates lead the editor; account selection and evidence are disclosures.
Root paired the short/long rates, restored disclosure indicators, and checked
Cancel isolation, evidence entry and read-only controls. Twelve summary/editor
captures (`visual-tax-policy-*`) cover desktop/tablet/phone in both themes.
Root inspected desktop dark summary and phone light editor against board 12's
form grouping. This is a secondary policy surface, not full board parity.
No tax assumptions were saved during this pass.

The bounded Patch CSS agent inspected the floating desktop/iPad/phone references
and consolidated conflicting conversation layout overrides. Root repaired missing
message-role attributes, removed the duplicate empty-thread suggestion row, and
added a compact persistent mute control with Stop shown only during a reply or
speech. The composer now sits above phone navigation; the transcript scrolls
within the available viewport and reserves space for Patch. Root rejected the
first phone result because the bubble edged into the cat and the pull tab covered
Send, then corrected both. More switches the suggestion arc to a bounded list.

Twelve `visual-patch-*-chat.png` states passed at desktop, tablet portrait,
landscape, phone, Split View and short phone widths in both themes. Root inspected
desktop light, phone dark and short-phone light against the floating references.
A complete local synthetic reply, top-three limit, 44px composer actions,
Escape/outside dismissal and device mute passed. Expanded suggestions and a
simulated visualViewport resize also passed; this does **not** establish native
iPad/PWA keyboard behavior. Hosted chat was intercepted with 204, so no operator
inference ran. TypeScript, scoped formatting and 18 existing domain/drawer tests
pass; existing effect/ref lint warnings remain. Full screen parity and native
acceptance remain open; the product goal is still active.

Accounts: the bounded agent worked from board 09 and owned only the route,
its styles and AccountSummary. Root rejected the extra disclosure row because
it made the accounts taller, then narrowed the row's stacking breakpoint after
the first browser check still clipped the fourth desktop account. The row itself
is now the disclosure: identity and balance remain visible; observation, source,
available balance and last-entry evidence expand. Known older observations keep
a visible warning. Refresh sits in the page toolbar and the desktop peer panels'
lower edges align. Root inspected desktop dark and phone light captures against
board 09. Six width/theme states, keyboard expansion, Add account/entry/import
opening and cancellation, connection access and read-only restrictions pass.
All four coherent accounts fit on desktop; phone uses a bounded scroll list.
Keyboard focus also reached the last of all 99 stress-fixture accounts.
The mobile toolbar still has greater density than the reference's editor frame,
and known provider balance variants still need direct visual acceptance.
No account, activity or connection changes were saved.

Final Patch inspection caught a styling failure that viewport containment alone
missed: StyleX's generated button specificity overrode ordinary CSS on the
More/Fewer control. Root removed those competing overrides, used the supported
secondary button variant and placed alignment on an unstyled wrapper. Expanded
list mode now contains all seven ranked Plan suggestions instead of hiding the
top three while showing only additional items. The short-screen check verifies
the last item remains reachable through the list's own scroll region, the
control has a visible surface, and its right edge aligns with the floating group.
The conversation viewport adapter remains verified only with simulated keyboard
geometry; native device acceptance remains open.

## Plan overview density — fresh October 2 critique

Root re-captured the coherent fixture as `visual-current-plan-*` after loading
the mortgage and coverage state. Compared directly with board 05, the hierarchy
is improved but the mortgage remains a tall calculator, and the supporting pair
is about twice the board's relative height. These prevent the overview from
reading as one household decision. The absent asset-growth curve remains an
intentional truth constraint, not permission to replace the selected composition
with a full financial report.

Bounded mortgage ownership: `mortgage-payoff.tsx`, `plan-mortgage-scenario.tsx`
and `plan-investment-coverage.tsx`; compact Plan mode only, preserving the plot,
three outcomes, schedule, what-if and coverage controls. Root owns the shared
ChartFrame compact density and its allocation/spending consumers. Contract:
16px supporting-card insets, 8–12px related gaps, compact supporting plots,
aligned outer panel edges and a naturally growing expanded data state. Phone
retains the semantic linear stream. Default chart frames and the dedicated
Mortgage page retain their existing density. No amounts or missing reasons are
removed to imitate the board; no fake purchases or projected assets are added.

Root rejected the first mortgage revision's retained 240px overview plot. The
180px Plan plot, quiet series controls, side-by-side utilities and outcome rail
now reduce the desktop mortgage region to 486px. The dedicated Mortgage plot
remains 300px. Desktop allocation and spending cards share a 312.5px height and
aligned lower edges. Allocation uses a 120px plot and spending uses 100px.

The phone agent's first container threshold still stacked the legend because it
counted padding as content width, producing a 440.5px card. Root corrected the
threshold to 18rem of content width; the 390px phone allocation is now 329.3px
with the legend beside the flow. Narrower content retains a linear fallback.
The page itself retains semantic vertical ordering, rather than desktop bento
positions on a phone. Root also reserved two status lines on narrow spending
cards after a selection exposed a 15px height jump; selection and clear now keep
the 330px phone card stable.

Six width/theme captures (`visual-density-plan-*`) pass overflow and transient
schedule/what-if/return checks. Root inspected desktop dark and phone light
against board 05, accepting this bounded density repair. Mortgage line
inspection remains verified at 1456/820/390px. Allocation drilldown/return and
spending selection/clear pass on desktop and phone; commitment labels now use
existing obligation names instead of internal IDs. CSV copy/export remains
verified. TypeScript and scoped formatting pass; existing lint warnings remain.
No financial changes were saved.

This is not full overview parity. The visual gate and full-product goal remain
active; native iPad/PWA acceptance remains open.

The bounded budget agent owned only `packages/ui/household-budget.tsx`. Closed
rows now show destination and exact amount, with shared cadence/source once.
Mixed schedules, percentage basis, missing sources and payroll withholding stay
visible where they affect interpretation. Funding, full schedule policy and dates
remain in the existing sticky-header CSV table disclosure. The editor and
financial semantics are unchanged. Root rejected the first wide summary's tall
stacked group labels and required a quiet left group column at wide container
widths; phone retains the stacked groups. Root inspected desktop dark and phone
light crops (`visual-budget-summary-*`). Six width/theme states, policy table
opening, local editor changes followed by Cancel, and read-only restrictions
pass. No saved budgets were changed. Narrow allocation controls also fit at
320/360/390px; the 360px fallback uses two legend columns where they fit.
Copied policy CSV matches the exported file. Root inspected the opened table and
aligned text columns to their headers while retaining end-aligned amounts.
TypeScript and scoped formatting pass after that integration correction.

## Plan priorities and account strip — October 2 acceptance

Root delegated only `plan-investment-signals.tsx` and `plan-account-data.tsx` to
the bounded craft agent, retaining `household-plan.tsx` integration ownership.
Signals now sit beside commitments immediately after the allocation/spending
pair, before month-end and Budget. Both are direct peer surfaces in the existing
responsive Group; they share outer edges on desktop and landscape tablet and
stack in the semantic stream on narrow screens. No new layout engine was added.

Root rejected the first signal revision's repeated stale-price explanation and
loose spacing. The revised card uses one observed-time explanation, a readable
stale status, separate asset/rule hierarchy and a specific condition action.
Exact timestamps remain in `dateTime`, accessible labels and full titles. Ranking,
top-three limit, source failure reasons and exact holding/rule links are unchanged.
The unconnected account strip no longer repeats zero mapped accounts and
awaiting-first-sync metadata; connection and reconciliation warnings retain their
precedence and role-scoped actions.

Root directly inspected desktop dark and phone light captures against boards 05
and 10. Twelve width/theme states (1440, 1180, 820, 507, 390 and 320px) pass
overflow, panel alignment and 44px link containment. The synthetic stale quote,
deliberately failed refresh, Retry recovery, exact holding/rule navigation and
reload, and read-only account action pass. Captures are
`visual-plan-priorities-*`, `visual-plan-account-strip-*` and
`visual-plan-cohesion-*` in engineering previews. No financial changes were saved.

Native readiness was checked with the pinned SimDeck PR 87 compatibility build
`f996ec7` at its direct `http://localhost:4784/` viewer, without a proxy or service
restart. The iPad Pro 11-inch M4/iOS 18.5 simulator
`87D99A1B-9912-4773-BE01-EA483718EE4C` was booted without erasing its data and
selected in the visible viewer. Mobile MCP inventory matched the UDID, opened the
isolated synthetic Plan URL, and returned Safari's Plan/sign-in accessibility
state. SimDeck confirmed display-ready Streaming and live rendered video frames.
The authenticated fixture session is absent in native Safari, so this proves
viewer/device coordination and the unauthenticated page only. It does not establish
native chart, keyboard, PWA or full Plan acceptance. The visible viewer remains
open; no credentials, trust settings or financial records were changed.

## Paycheck review — fresh October 2 composition contract

Reference: the right-hand review region of board 08 (1536×1024). Fresh coherent
captures `visual-review-craft-before-desktop-dark.png` and
`visual-review-craft-before-phone-light.png` expose a tall summary stretching its
chart peer, repeated income metadata in the lead, and a distant budget decision.
The completed review has an unapplied budget revision; it must not be represented
as a new unreviewed deposit or silently replaced with the current budget.

Contract: full-width amount/period summary, then compact allocation flow beside
completed-period activity where width permits, then the pending budget decision.
The summary leads with flexible remainder and subordinate commitments/savings;
confirmed income stays visible, while optional gross/expected/variance evidence
is disclosed. Use one Surface boundary, 16–24px insets, 8–16px related gaps,
Anton for the one hero and Space Grotesk for subordinate amounts. Phone keeps
this reading order in a linear stream. No amount semantics, missing reasons,
shortfall guidance, receipts, authorization or deep-link behavior change.

Bounded implementor owns `packages/ui/paycheck-review.tsx` and its StyleX file,
summary region only. Root owns connected page composition and acceptance. The
existing configuration editor remains unchanged. Compare after at desktop,
landscape/portrait tablet, Split View and phone in both themes; exercise income
disclosure, allocation data/inspection, budget savings choices, local editor
navigation/return and read-only state without submitting financial writes.

## Paycheck review — October 2 bounded acceptance

Root rejected the first revision's 327px wide summary and retained repeated
income evidence. The final summary is approximately 228px at 1440px: one flexible
remainder hero, quiet confirmed income, commitments and savings reservation, and
an Income details disclosure. Currency and cents remain exact; dates have readable
calendar labels with their ISO values retained in semantic attributes. The
configuration editor remains unchanged.

Root composed the compact allocation and activity panels as aligned wide peers.
Recorded spending explains why current remaining cash differs from the review's
original flexible allocation. The pending budget has dated targets beside explicit
savings choices at wide widths, stacking in order on phone. Selecting additional
savings previews USD 130.00 flexible; choosing the budget's Family reserve instead
previews USD 630.00. Neither preview changes the recorded review. No new layout
engine or financial calculations were added.

The coherent synthetic completed-review state passes twelve width/theme captures
(1440, 1180, 820, 507, 390 and 320px). Root directly compared the closed desktop
dark and phone light views with board 08 and inspected expanded Income details and
payment-assignment views at both widths. Wide allocation/activity outer edges
align; amounts, labels and radio targets fit without horizontal page overflow.
Keyboard disclosure, allocation table controls, local assignment followed by
Cancel, inbox return focus, deep-link reload and read-only restrictions pass.
The before/after digest of saved review, proposal and strategy rows is unchanged.
TypeScript passes. Scoped lint retains existing effect warnings; it is not a clean
lint result.

Captures: `visual-review-craft-*`, `visual-review-income-open-*` and
`visual-review-assignment-open-*` in engineering previews. This accepts the bounded
completed-review composition repair, not full board parity or every review state.
Fresh native iPad/PWA, unknown/shortfall and broader product visual acceptance
remain open. The full-product goal and visual gate remain active.

## Month-end review — fresh October 2 composition contract

Reference: board 05's compact month-end amount/action relationship and board 08's
review hierarchy (both 1536×1024). There is no approved standalone detailed
month-end board. The current saved September review still gives seven metrics
equal emphasis, repeats provenance and places the month selector in a separate
lead block. The coherent household without a goal policy also shows a nested
setup panel and generic explanation rather than a specific missing prerequisite.

Contract: page heading/navigation, compact month context, then one saved proposal
surface. Lead with exact surplus using a separate small currency label; protected
cash and remaining after goals are subordinate. Goal allocations are aligned rows
beside the lead at wide container widths, below it on phone. Protection components,
closing cash and zero shortfall belong in a deliberate breakdown disclosure;
a nonzero shortfall remains visible. Retain unavailable reasons, saved evidence
and role restrictions. No new charts, fake progression or calculation changes.
Use existing Surface/Amount primitives, 16–24px insets and 8–16px related gaps.
Evidence editor follows deliberately; no duplicate general subtitle/provenance.

Bounded agent owns ReferenceResult, Metric and their styles in the month-end page
files only. Root owns page context, prerequisite presentation and final browser
acceptance after agent completion. Verify saved and unsaved months, missing policy,
evidence disclosure and local inputs/reload, read-only controls, both themes and
desktop/tablet/Split View/phone widths. Never submit a financial form during this
visual pass; compare persisted synthetic records before and after.

## Month-end review — October 2 bounded acceptance

The bounded agent repaired the saved-result composition in the existing page and
StyleX file. Exact surplus now has a separate small currency label and Anton
numeric lead. Protected cash and remaining after goals are subordinate; aligned
goal allocations sit beside them at wide Surface widths. A native Protection
breakdown retains exact obligations, reserve floors, earmarks, closing cash and
zero shortfall. Nonzero shortfall remains visible without opening it. Saved
unavailable reasons remain unchanged.

Root integrated the month control beside review navigation, removed the general
subtitle and repeated saved provenance, restored a visible native evidence marker,
and replaced the nested prerequisite boundary with one quiet group. Missing setup
now names only absent inputs; the coherent fixture needs goal priorities, not a
second timezone or strategy entry.

The first unsaved captures still separated amounts from their evidence sources.
Root paired those existing controls and tightened repeated copy without dropping
inputs or reconciliation requirements. Direct portrait inspection then rejected
three columns despite successful overflow checks: wrapping labels staggered the
inputs. The final portrait treatment uses three aligned amount/source rows;
three columns apply only at wider Surface widths. Browser assertions now check
input alignment as well as page bounds. Phone retains the semantic linear stream.
The manual evidence form remains long; this repair does not claim automatic
provider reconciliation or a complete real month-end workflow.

Root inspected final saved desktop dark/phone light, unsaved desktop dark/phone
light/portrait light, missing-setup desktop dark/phone light, and opened breakdown
and imported-evidence captures against boards 05/08. Saved, unsaved completed
month and missing-policy states pass six widths (1440, 1180, 820, 507, 390, 320px)
in both system themes. Keyboard disclosure, exact breakdown values, local input
editing followed by month selection/reload, unchanged saved evidence, and
read-only controls pass without browser errors. No Save review action was used.
Before/after digests of month-end reviews, goal policies and strategy snapshots
are unchanged in both independent synthetic fixtures.

TypeScript and scoped formatting pass. Scoped lint has one existing memoization
warning for the household-timezone dependency; strict lint is not clean. The
existing mutation journey's checkbox locator follows the shorter acknowledgement;
its write path was not rerun for this presentation-only pass. Temporary capture
checks reuse the shared browser harness; no second launcher or dependency was added.

Captures are `visual-month-craft-*` in engineering previews. This is bounded
composition acceptance. Saved-unavailable/shortfall runtime captures, native iPad
Safari/PWA/keyboard acceptance and the complete connected product gate remain
open. SimDeck transport and live inference remain outside this visual pass.

## Setup and established plan editing — fresh October 2 contract

Board 08's left active-editor/period-preview region remains the reference, with
its right amount/flow hierarchy for the final preview (1536×1024). Fresh five-step
read-only captures `visual-setup-craft-before-*` show that a completed household
still enters Household setup and must traverse a First plan wizard. The final
preview occupies only the left desktop form column; the unused preview column
remains blank. Currency dominates the narrow period preview, and repeated
fieldset/step labels and separators add administration density.

Preserve resumable first-use saves and completion. Existing households instead
enter a clearly labelled preview of their plan-basics configuration, can select
the relevant section directly, and keep local changes while navigating. Section
navigation must not save or apply those changes. Final application retains the
existing explicit, authorized save/completion operations; no second catalog or
automatic financial writes. This preview uses the setup draft and must not claim
to be the live household spending balance or complete budget/investment strategy.

Composition: one active editor with the relevant period preview at wide widths;
linear editor → preview → actions on phone. Final preview uses all available form
width, with summary and compact allocation as peers where they fit. Keep exact
values, required/missing/estimated states, source evidence, role restrictions and
all fields. Use existing Surface, FieldGroup, SelectField, Amount and progress
controls, container-aware reflow and locked fonts. No slogans or fake outcomes.

Root owns the shared optional progress-selection control, route mode wiring and
serialized acceptance. Bounded implementor owns SetupFlow, its styles and
SetupPlanPreview only. Verify all five steps, first-use versus established mode,
local edit preservation/discard by reload, role controls, both themes and all six
widths. No financial form submission is required for this visual/navigation pass.

### Setup repair and acceptance — October 2

The bounded agent repaired SetupFlow, its styles and SetupPlanPreview. Root
wired established households to edit mode and added optional native section
buttons to shared SetupProgress. First-use setup retains its default wizard and
Continue-save behavior. Established editing starts at Changes preview; section
selection, Continue and Back preserve only the local draft. Save draft and Apply
changes to plan are explicit, separate actions using existing services.

Root inspected board 08 and before/after captures directly. The final preview
now occupies the full form width: aligned amount/allocation peers on desktop,
one semantic stream on phone. Intermediate editor fields and side previews use
container widths. Root corrected oversized currency in the side preview,
negative-currency parsing in SavedPlanSummary, the false green ready state for
a shortfall, and the empty chart column when allocation cannot render. Required
fields, exact values, income schedule semantics and provenance remain visible.

Serialized acceptance used the running design fixture at `/setup`, the shared
GPU-enabled browser harness outside macOS Seatbelt and independent synthetic
records. All five sections passed at 1440, 1180, 820, 507, 390 and 320 pixels in
both system themes (60 section/width/theme combinations). Root inspected final
desktop dark, phone light, editor desktop dark, commitments portrait light and
shortfall desktop dark against the reference. Captures are
`previews/visual-setup-craft-{0..4}-*` and
`previews/visual-setup-craft-shortfall-desktop-dark.png` under engineering.

Local edits survived section navigation and were discarded on reload; shortfall
hid the allocation, View data exposed its table/copy/export controls, Back to
plan navigated to the real Plan, and read-only fields/actions stayed disabled
while section navigation remained available. No mutation requests were sent;
hashes of setup drafts/save receipts/applied plan and strategy snapshots were
unchanged. TypeScript and scoped formatting passed; lint has the existing
revision-change effect warnings. The existing observed-balance journey was
adapted for established edit navigation and explicit Save draft rather than
duplicated; its syntax/format checks passed, but its mutating journey was not
rerun as part of this visual-only pass.

This was bounded setup composition/navigation acceptance, not complete board 08
parity. First-use persistence and explicit application were still open at this
stage; the subsequent acceptance below covers those workflows. Real iPad
Safari/PWA and complete Patch/setup visual parity remain open. The product visual
gate stays active.

## Device and agent settings — October 2 repair contract

Reference: board 24's dark desktop region (x28–1063; approximately 28px inset,
compact rows, subordinate add form) and light phone region (x1095–1511; 20px
inset, linear fields and inline confirmation). Board 08 governs separation from
the primary setup task. Current before captures `visual-settings-craft-before-*`
show reminders isolated left, offline plus oversized agent heading right; the
two unrelated columns leave an unbalanced blank region and duplicate group
headings without useful navigation. There is no approved device-specific board;
carry the same type/surface/spacing grammar rather than inventing one.

Within the existing Device & access disclosure, compose reminders and offline
as top peers at wide container widths, then Approved agents across full width.
On narrower containers all three follow one semantic stream. Remove redundant
wrapper headings, retain native disclosure and real controls. Agent title is a
subsection in this embedding; its standalone default/reference remains intact.
Use an optional contextual heading API if required, not route-specific selector
overrides. Agent form reflows by available container width, including long IDs.
No new settings route, framework, policy, inference, credentials or fake state.

Bounded implementor owns setup-route.tsx/stylex and packages/ui/agent-grants.tsx
only. Root owns connection review and integrated browser acceptance. Verify
closed/open settings, owner/non-owner, empty list and open/cancel add form,
keyboard/native disclosure, six widths and both themes. Financial/credential
writes, browser permission prompts and offline enrollment are not needed for
this composition pass; persistence/security gates remain separately required.

### Device, agent and connection acceptance

The bounded agent repaired the existing settings composition and agent container
reflow. Root simplified embedded heading configuration to an ordinary prop,
aligned the top surfaces and add-form actions, and removed bordered containers
around collapsed token controls. Direct populated-list testing found a React
cross-component update: token loading ran inside the child state updater. Root
moved that request into the click handler; the rerun has no browser errors.

Root repaired `/accounts#connections` so Setup's link opens the native disclosure,
including reload; non-owners no longer see an empty connection disclosure. The
connection heading/actions use the same compact hierarchy. Existing token claim,
disconnect, readiness, authorization and mapping operations remain unchanged.

Shared-harness acceptance on the running synthetic design fixture covered empty,
open add-form, connection-unavailable and non-owner settings at 1440/1180/820/
507/390/320 in both themes (48 combinations), plus keyboard disclosure,
add/cancel and connection link/reload. The separate existing synthetic fixture's
six agent rows passed desktop/portrait/phone/narrow checks, revoke/cancel and
metadata loading. Settings/strategy/plan/grant/credential hashes stayed unchanged.
Root inspected `visual-settings-craft-{empty,add,connections}-*` and
`visual-agent-settings-craft-{populated,token-panel}-*` directly against board 24.

The existing connection verifier passed after adapting its route entry to the
disclosure link and explicitly reloading between intercepted state changes:
authenticated real metadata GET, blocked synthetic claim, synthetic intercepted
claim/disconnect, token clearing, uncertain no-retry, queued/running/complete,
401/403/household-change clearing and phone/tablet geometry. This is UI evidence,
not real SimpleFIN linking. No real token or provider request was used. Typecheck
and scoped formatting pass; lint retains the existing connection effect warning.
Real push permission/delivery, passkey/recovery enrollment, live linking and
native iPad Safari/PWA remain open. Full product and visual gate stay active.

## Floating Patch — October 2 follow-up composition contract

Directly inspected `patch-floating/01-desktop-chat.png` (1536×1024) and
`03-phone-tab.png` (three phone states). Fresh `visual-patch-craft-before-*`
captures use the coherent synthetic Plan, local mute and intercepted chat;
no inference endpoint is contacted.

Observed drift: desktop composer spans 600px (~42% of 1440px), versus the
reference's compact lower-right cluster (~30% maximum). The available-state
suggestions sit in a remote triangle above the cat; More and Open chat stack
into another two-row control pile. Phone suggestions consequently obscure the
review action and mortgage heading. The Send text action is heavier than the
reference's compact arrow. The earlier audit already removed title/status clutter;
retain that improvement. This is a bounded placement/control repair, not a
new assistant runtime, character or backend.

- Keep individual bubbles and transparent page gaps. Desktop composer 420–440px;
  tablet adapts to available width; phone keeps a full usable input above navigation.
- Bring ranked top-three suggestions into a compact staggered arc immediately
  beside/above the cat. Use one quiet action row for More and Open chat, never
  overlap suggestions. The user-requested top-three supersedes the generated two.
- Preserve 44px hit targets, native focus, local mute, Stop, cat/outside/Escape
  dismissal, route cancellation, safe-area/visualViewport handling and transcript
  scrolling. Send becomes a labeled arrow icon through existing IconButton.
- Preserve exact model, guidance, durable history, financial tools, ranking and
  authorization. Do not submit financial edits or change inference configuration.
- Root acceptance compares desktop dark, portrait light and phone light captures;
  check six widths and both themes, reduced motion, More/list/close and typed
  deterministic local reply. Viewport fit alone does not close visual acceptance.

### Floating Patch follow-up acceptance

The bounded agent narrowed the composer and supplied the labeled Send arrow.
Root rejected its almost-linear suggestion arrangement and click-through More
control, then placed the choices along a compact three-point arc with one quiet
More/Open chat row. Root also moved replies above the cat, enlarged the bounded
transcript enough to preserve the current complete summary bubble, kept the
expanded list left of the cat, and moved the home tab to the clear upper edge
while chat is open. All text and response content remain unchanged.

`visual-patch-craft-{suggestions,more,chat,reply,commitments}-*` captures cover
1440px dark desktop, 820px light portrait and 390px light phone. Root directly
compared these with the actual floating desktop and phone boards. The 440px
composer now occupies about 31% of the desktop, down from 42%. Phone uses the
available width, with a separate cat gap and no enclosing assistant panel.
The real deterministic commitments response establishes a short-bubble state;
the longer exact summary remains available through the bounded transcript.
Generated sentence brevity is not evidence of real agent output: conversational
verbosity and native guidance/keyboard ergonomics remain acceptance work.

The shared harness verified six widths (1440/1180/820/507/390/320), both themes,
three suggestions, scroll access to all seven, native suggestion submission,
exact local replies, persistent mute, cat/outside/Escape/home dismissal, touch
control containment and absence of browser errors. Chat requests were intercepted
with 204 and local speech muted; no inference was contacted. Selected saved
financial/authorization table hashes remained unchanged. Typecheck and scoped
formatting pass; scoped lint reports existing effect/ref warnings. Thirteen
existing drawer/semantic-token/money-speech tests pass. These are synthetic visual
and local interaction checks, not native iPad/PWA or complete-product acceptance.

## Budget editor — October 2 focused follow-up contract

Fresh `visual-budget-craft-before-{desktop-dark,portrait-light,phone-light}`
captures supersede the old eight-field audit: the current editor already opens
only one allocation. Compared with board 08's active form and narrow supporting
context, the wide form still stretches two controls over ~1100px and mixes the
other allocation rows below it. Save sits outside the editor and Cancel can fall
under the phone navigation. The active Per paycheck source is buried in More
settings; percentage pay basis is likewise decision-relevant and must be visible.
No fabricated cross-frequency total or forecast belongs beside this form.

Repair uses only the existing HouseholdBudget composition and inputs. At a named
container width near 44rem, use a ~28% allocation rail and ~72% focused form;
keep labels/amounts/schedules in the rail and one active allocation. At smaller
widths use a compact Allocation picker before the same form, preserving keyboard
and reading order. Keep amount/rate, amount type, per-paycheck income source and
percentage pay basis/source in the active task; start dates, destination/funding
and other less common settings remain available in disclosure. A new allocation
must expose its label immediately. The editor owns one Cancel/Save decision row,
with Add allocation available near its selector. Do not alter the financial
save payload, permissions, idempotency, revision-conflict behavior, rounding,
schedule semantics or snapshot preservation. Existing records remain intact.

Reference: board 08 left active form / narrow context and right concise review
rows; board 05's shared thin-boundary/density language. This is an inline Plan
allocation editor, not onboarding and not a generated budget calculator. Root
compares real existing, add, advanced and percentage states at desktop/tablet/
phone in both themes. Common changes remain local until explicit Save; switching
allocations retains drafts. Root verifies the actual save/reload in a disposable
synthetic fixture after visual acceptance, not against the household installation.

### Budget editor follow-up acceptance

The bounded Luna implementor changed only `packages/ui/household-budget.tsx`.
Root inspected the actual desktop dark, tablet portrait light and phone light
`visual-budget-craft-editor-*` captures against board 08 and the shared board 05
density. The allocation rail now provides the supporting context at wide
container sizes; phone uses the compact picker and one ordered form. Paycheck
source and percentage basis are visible in the active task. Save and Cancel
belong to the editor, and naming a new allocation no longer requires opening
advanced settings. No new component framework, dependency or backend behavior
was added.

The shared harness passes six widths (1440/1180/820/507/390/320) in both system
themes with reduced motion, one active editor, visible pay context, contained
44px actions, accessible advanced settings and no horizontal overflow. Switching
allocations retains the typed draft; Cancel/reload restores the saved amount.
The visual run blocked strategy mutations and reported no browser errors.

Separate fixed-amount and percentage journeys used a new disposable synthetic
installation. Actual Save/reload preserved exact cents, pay frequency, percentage
basis/source and 325 basis points. An invalid 101% rate stayed invalid through
an unrelated name edit. Editing and cancellation preserved saved values; a
read-only identity could view the saved rules and had no Edit budget control.
Existing domain/money-input tests pass (12), as do typecheck, scoped lint and
formatting. Related browser selectors were adjusted to the single active editor,
its new Allocation name label and explicit advanced disclosure.

The existing cross-tab refresh journey also passes: remote changes preserve a
local draft, a stale Save cannot overwrite the newer stored revision, Cancel
rebases to that revision, and a settled visible plan refreshes without reload.
The incomplete-plan, credit-card and saved-mortgage journey selector adjustments
received syntax/format checks; those entire financial journeys were not rerun
in this focused visual slice.

The temporary source copy initially failed module resolution with its dependency
cache outside `node_modules`, then stalled while transforming prebuilt bundles.
Final verification used a private cache inside the temporary `node_modules`,
with dependency entries linked to the existing workspace and the working app's
Node runtime. This was test setup, not a product fix or evidence that a Node
version caused the failure. No dependency installation, certificate trust change
or restart of the existing household/visual app was required. Native iPad Safari,
PWA and on-screen-keyboard acceptance remain open; desktop emulation does not
establish them. Full product visual acceptance remains open.

After acceptance, root stopped the owned verification server and issuer, verified
fixture cleanup, and removed the temporary source copy and both private caches.
The existing workspace dependencies and household/visual servers were retained.

## Mortgage statement editor — October 2 focused follow-up contract

Fresh `visual-statement-before-*` captures supersede the old audit's principal
hero observation: the payoff and old statement are already hidden during entry.
The remaining form fills the workspace with four bordered fieldsets; account
links occupy a separate full-width panel and the payment column extends below
the first desktop viewport. Repeated currency hints and padding make phone
entry especially long. Board 13 instead has open balance/payment groups, thin
dividers, compact links, one action row and a narrow statement reference.

Use board 13 (`13-mortgage-statement.png`, 1536×1024) with its documented
overrides in `mortgage-statement-prompt.md`. The active form occupies roughly
three quarters of a wide container, with the selected saved statement in a
narrow reference titled Saved statement (it may be a selected historical record).
This reference is saved evidence,
never an unsaved draft preview. Stack it after the form on narrow widths; do
not repeat it when no statement exists. Within the form, account/bill links lead,
Balance and Payment are quiet groups divided vertically when they fit and
stacked in semantic order otherwise. Source and one Cancel/Save row conclude
the task. Keep all fields, independent Total payment, nullable components and
explicit zero behavior. Use container width, shared tokens/primitives and 44px
controls. Preserve submit parsing, roles, IDs, receipts and financial arithmetic.

Payment decomposition uses exact, uncertainty-aware domain projection, not
invented amounts or implicit zero. DOM segment widths are bounded visual ratios;
reconciliation remains exact integer arithmetic in the domain. The bounded
composition pass must not invent a preview or perform duplicate financial
calculations to fill the reference's space.
Root reviews actual add/edit/read-only states, edits and cancels synthetic
drafts, and compares desktop/tablet/phone in both themes before acceptance.

### Mortgage statement editor follow-up evidence

The bounded implementor replaced the four bordered form panels with compact
links and quiet Balance/Payment groups. Root compared board 13 directly with
`visual-statement-after-1440-dark.png`, `visual-statement-after-820-light.png`
and the phone first-frame/action-row captures. Root rejected the first narrow
reference (its compact variant hid payment/rate/date), the premature tablet
stack, and the full-width Source row that pushed desktop actions out of frame.
The revised reference shows saved evidence, Source sits below Balance when the
columns fit, and phone keeps Balance → Payment → Source → actions in DOM order.
The statement-specific grid is isolated from the existing loan-terms grid.

The shared browser harness passes six widths (1440/1180/820/507/390/320) in
both system themes with reduced motion, contained 44px actions, no horizontal
overflow and no browser errors. Desktop actions fit the 1440×1000 reference
viewport. Local drafts do not change the saved reference; unknown/mismatch
states remain explicit, invalid optional text cannot save as unknown, and
Cancel/read-only paths pass. The decomposition uses exact domain arithmetic;
only bounded visual proportions become CSS percentages. Confirmed zero remains
in its input but does not add a redundant zero segment/legend entry.

A separate disposable installation verified authenticated statement Edit →
Save → reload. Exact principal cents, unknown insurance, confirmed zero,
independent total and source all persisted. Cancel left the saved principal
unchanged, and read-only controls prevented adding records. The earlier Add
attempt was rejected because the same account/bill already belonged to a
mortgage; it was not a native validity failure. This exposes a remaining flow
critique: Add statement sounds like recording the next monthly statement, but
currently creates a separate mortgage link. Keep that distinction on the product
follow-up list; this visual pass does not claim to resolve it.

Eight focused domain/money-input tests, typecheck and touched-file formatting
pass. Scoped lint reports existing MoneyField effect, mortgage-page Compiler/
effect and domain control-regex warnings; it is not a clean strict gate. The
owned test server/issuer, database, source copy and private dependency caches
were stopped/removed; shared app servers and dependencies were retained.
Native iPad Safari/PWA/keyboard and full product visual acceptance remain open.

## Loan terms — focused follow-up contract

Board 14 and `mortgage-terms-prompt.md` govern the next bounded screen. Fresh
`visual-terms-before-*` captures show Loan terms is already correctly named,
but its evidence strip exposes revision metadata and four large fieldset boxes
still dominate the form. Repeated currency hints lengthen Contract. The action
row is compact but the reference's open groups, thin dividers and clean context
are missing. Entry also retains the old page scroll position; the title can be
clipped before any form interaction.

Use quiet Loan structure/Extra payments and Contract/Source groups in two
columns when the form's available width permits; use one semantic stream on
phone/Split View, with all Contract and Source fields preserved. Keep existing
accessible select/date/money primitives, one concise currency context, explicit
unknown values, independent contractual facts, free-text source and one
Cancel/Save terms row. Use the existing selected account and saved statement date
for the supporting strip; draft Effective date is not the saved statement date.
Do not expose revisions/IDs as routine product decoration. Preserve the stale
statement-link review and its explicit action, all parser/permission behavior,
unknown penalties and nullable amounts. Do not infer savings from this form.
Use dedicated terms layout styles so this pass cannot alter the accepted
statement grid. Root owns route context and entry scroll; the implementor owns
only the terms editor and its styles. No new framework, dependency, backend,
model request, financial record mutation or browser session is delegated.

Root's direct comparison rejected the first revised desktop capture: the groups
are quiet, but every label still sits above its control, so the action row falls
below the reference viewport. Board 14 uses label/control rows on wide fields.
Use an opt-in shared field layout that responds to each field's available width;
retain stacked labels on narrow fields, the existing accessible controls, and
44px targets. Save/Cancel should align to the end of the wide form. The first
12-state fit check is useful behavior evidence, not visual acceptance.

### Loan terms follow-up evidence

Root compared the revised `visual-terms-after-1440-dark.png` and
`visual-terms-after-820-light.png` directly with board 14, plus the phone entry
and scrolled action captures. Field-local rows activate at 28rem; narrower
fields retain stacked labels. Loan structure and Contract now share their first
row baseline. Currency appears once above the groups, and desktop actions fit
the 1440×1000 viewport. Existing stacked Field/Select/date markup remains the
default; only Loan terms opts into the shared row composition.

The final shared-harness run passes six widths (1440/1180/820/507/390/320) in
both themes: contained controls, visible saved statement context, unknown penalty,
invalid-input rejection before a write, Cancel/Back and read-only access.
Screenshot review caught colliding bottom-navigation text at 320px; compact
Investing replaces Investments while its accessible name remains Investments.
Text-range checks confirm navigation labels stay inside their own tap targets.
The existing Budget and Mortgage statement matrices also pass after integration,
including draft retention, exact payment breakdown, unknown/mismatch handling,
saved-reference isolation and Cancel/reload. These checks made no record writes.

A disposable authenticated installation separately passed Loan terms Add →
Save → reload: exact principal cents, rate, original term, unknown contractual
payment/penalty and source persisted. Invalid money text and Cancel preserved the
saved record; read-only access could view but not save terms. Twelve focused
domain/money-input tests, typecheck and scoped formatting pass. Scoped lint still
reports the existing MoneyField effect and Mortgage page effect/Compiler warnings;
this is not a clean strict lint gate. No model endpoint, provider claim, personal
record or dependency change was involved. Native iPad Safari/PWA/keyboard and
full product acceptance remain open.

The owned Loan terms verification server and issuer stopped, their disposable
fixture disappeared, and the isolated source/cache copy was removed. Shared
servers and node_modules remain intact.

### Current side-panel navigation check

The user-facing side-panel tab responded to Plan → Investments and a normal
coordinate mouse click to Mortgage without a reload. The Mortgage URL and
heading both changed. Captured browser logs contain TypeGPU implicit-conversion
warnings but no errors. The original intermittent lockup is not reproduced or
explained; no navigation code fix is claimed. Evidence: 
`docs/engineering/previews/navigation-current-mortgage.jpg`.

## Recording the next mortgage statement — connected flow contract

Board 13 and the accepted statement editor remain the visual reference. The
existing storage appends immutable statement revisions for one mortgage, but
Add statement currently starts a different mortgage ID and fails when the account
and monthly bill are already linked. On an existing mortgage it should record
new evidence under that same identity and optimistic revision. Only account,
bill and currency carry forward; amounts, dates, rate and source start blank,
so an earlier observation cannot silently become a newly confirmed statement.

Keep the quiet Balance/Payment/Source composition, exact payment breakdown,
saved-reference aside, 44px controls and phone semantic stream. Existing links
are visible and locked for the new observation; first entry can choose links.
Use Add statement with a quiet Back to Mortgage action for the new observation.
Edit statement remains the correction path. A menu containing separate mortgage
identities should be named Mortgage, with account names rather than pretending
it is statement history. Terms remain pinned to their saved revision until
explicitly reviewed; this pass does not build a historical evidence viewer.
Root owns real authenticated Save/reload, previous-revision/receipt evidence,
Cancel, invalid input, read-only and responsive visual review.

### Next-statement flow evidence

The bounded implementor changed the page and its existing statement editor only.
Root ran the existing Mortgage journey in focused continuation mode against a
disposable authenticated installation, with an independently seeded mortgage.
The actual Add → Save → reload path appends one revision to the same mortgage
identity, retains its account and bill, preserves exact cents/date evidence,
unknown insurance and confirmed zero, and retains the previous revision byte
for byte. SQLite receipts increase by one; saved plan snapshots and original
terms stay unchanged. Blank entry, Cancel, Back, correction Cancel/reload and
read-only controls pass. Existing term-review controls still require explicit
review before linking the new statement. Eleven domain/storage tests pass,
including revisions/replays/conflicts and unchanged reservations. Typecheck and
touched-file formatting pass; existing mortgage Compiler/effect warnings remain.

The focused journey checks six widths in both themes. Root directly inspected
`statement-next-1440-dark.png`, `statement-next-820-light.png` and
`statement-next-390-light.png` against board 13, plus
`statement-next-side-panel.jpg` from the actual user-facing tab. Quiet grouped
fields and the saved-reference distinction remain intact. Partial payment
evidence adds supporting rows, so its desktop action row requires scrolling;
this is not a claim that every state fits one viewport. The phone capture also
shows the existing Patch edge tab partly covering the calendar control at that
scroll position: overlay clearance needs a follow-up before full phone visual
acceptance. Native iPad/Safari/PWA/keyboard remains open.

The main tab successfully entered the new blank observation with its existing
links locked, then Back returned to Mortgage without saving anything there.
Only the disposable installation received test writes. It stopped cleanly and
its fixture and isolated source/cache were removed; shared app servers and
dependencies remain. The legacy broad Mortgage journey was updated to use
same-mortgage continuation rather than treating another account as statement
history, but only the focused continuation mode was run for this slice. No
whole-journey, original private plan, provider, model or production acceptance
claim follows from this result.

## Patch home-tab clearance — focused contract

The next-statement phone capture proves that the fixed home tab covers part of
a calendar control. The accepted phone-tab board and assistant contract require
a small monochrome edge affordance with the page visible around it, plus usable
touch/keyboard targets. Preserve all floating cat/chat compositions. Repair the
home handle by selecting clear space along the viewport edge from actual visible
control bounds; keep an existing safe placement and move only when needed.
DOM supplies interactive geometry, not financial values. Coalesce explicit scroll,
resize, focus and layout events; no perpetual work or per-frame React renders.
Keep the handle stable while pressed, preserve its summon/home semantics, and
remove event/observer/frame resources on teardown. No global page narrowing or
navigation redesign. Root checks actual pointer hits on the previously covered
calendar and nearby controls at six widths in both themes, scroll and route
changes, keyboard activation, reduced motion and open/home transitions. Native
keyboard/Safari/PWA acceptance remains separate.

### Patch clearance and navigation evidence

The existing user-facing side-panel tab accepts normal clicks from Mortgage to
Plan, Investments and Accounts, without reloading. All six sidebar link centers
hit their own anchors and captured browser error logs are empty. The reported
sidebar lockup remains unreproduced; this is not a claim that its cause was fixed.
The resulting Accounts view is captured in `navigation-current-accounts.jpg`.

The home handle now retains a safe edge slot or chooses the nearest clear one,
with a fully visible 44×48px hit target and the reference's small monochrome head.
It stays fixed while held and remeasures on explicit layout/input events. The
observer ignores inline animation styles; it does not schedule a permanent loop.
No-fit is explicitly reported as unavailable and retains the previous position;
no runtime no-fit case appeared in the tested layouts.

Root ran navigation, calendar pointer hits, held-pointer stability, keyboard
summon, chat dismissal, tuck, unsaved-field preservation and route return at six
widths in both themes with reduced motion. Directly inspected phone/light,
tablet/light and desktop/dark captures show the phone calendar clear of Patch.
Normal-motion verification initially reproduced a separate return deadlock: the
CSS exit moves the observed model offscreen, pausing rendering before its return
completion reaches the drawer. The actual DOM exit animation now also releases
that phase, preserving offscreen GPU suspension. Phone and desktop then passed
in both themes with normal motion, with no browser errors, model calls or financial
writes. These checks extend the existing responsive journey through
`YACHT_PATCH_CLEARANCE_ONLY=1`; `YACHT_PATCH_NORMAL_MOTION=1` selects that focused
animation check. Ten drawer/geometry tests, typecheck and touched-file formatting
pass; existing AssistantPanel lint warnings remain. Native iPad/Safari/keyboard,
and the original intermittent sidebar freeze, remain unverified.

## Setup first-use persistence and application — October 2

The follow-up uses board 08 and the existing Setup journey, with a fresh synthetic
SQLite installation and signed owner/read-only assertions. Root inspected fresh
desktop dark, tablet light and phone light captures, then saved desktop light and
applied desktop/phone dark previews. Missing initial fields now retain quiet
group borders; overdue commitments retain their warning. Step headings still
receive focus for navigation, without a browser outline on the noninteractive
heading. Withheld/unknown values, shortfall, missing prerequisites and completion
eligibility remain intact. Patch's authored editing help now distinguishes local
navigation, Save draft and Apply changes to plan from first-use Continue saves.

`verify-setup.mjs` passes the real empty/missing → shortfall → corrected Save setup
→ Complete → Plan journey. Established editing preserves local changes across
section navigation, saves a draft without changing Plan, restores the saved draft
on reload while discarding unsaved changes, and explicitly applies a new amount
that persists through reload. Read-only fields, Save draft and Apply remain
disabled while section navigation works. Muted Patch suggestion interactions
verify the editing guidance and reserve explanation without model or speech
initialization. The existing journey now uses current accessible field names,
waits for saved step navigation, follows the actual suggestion choreography and
settles visual captures; no second harness was introduced.

Root independently read the disposable database: the original and newly applied
snapshots both remain, the latest draft agrees with the applied revision, and
permanent save receipts are present. Only the disposable installation received
test writes. TypeScript, touched-file formatting and script syntax pass; scoped
lint retains three existing SetupFlow revision-effect warnings. Fresh captures
are `previews/setup-first-use-*`; settled applied captures are
`previews/setup-edit-applied-*` under engineering. Viewport emulation is not native
iPad/Safari/PWA acceptance. Real provider, original private household strategy,
whole-product acceptance and complete visual parity remain open.

The isolated Vite copy initially failed when its custom dependency cache was
outside `node_modules`: an external cache could not resolve React DOM, and a
source-local cache was processed by Babel, followed by a Node heap OOM. The
disposable copy now has local dependency links with its own conventional
`node_modules/.vite` cache; first-use rendering and the full journey then pass.
No shared dependency, certificate, proxy configuration or app server changed.
An unrelated issuer occupied one Portless allocation; it was identified and left
untouched, and the final fixture used distinct stable Portless names.

Root also rechecked normal sidebar clicks in the actual side-panel tab: Mortgage
→ Investments → Plan reaches each matching heading and URL. The tab is left on
Plan. `previews/navigation-current-investments.jpg` records the intermediate
route. The reported intermittent freeze is still unreproduced; no navigation
root-cause fix is claimed.

## Broker instructions and native iPad pass — October 5

Board 10's decision → exact outcome → action hierarchy remains the reference.
Add a compact order editor below a saved comparison: quantity stays bound to that
comparison; explicit limit price and lot choice sit in two equal columns, with
Day / regular session as concise facts. Saved drafts show the same fields, a
short verification checklist and a copy action. No execution controls or invented
broker verification. Phone stacks the editor; iPad retains columns only when the
surface width supports them. Reuse Field, Button, disclosure styles and exact
price parsing. Native Safari acceptance uses only the isolated synthetic fixture,
with visible SimDeck on the same iPad, touch, rotation, keyboard and PWA checks.

Published scoped release `1660755e-531f-402a-8b56-4b7eac29e9e0` from the preceding
verified release plus fourteen reviewed implementation files. Parked source
work and private records did not enter the build. The new server route stores
an immutable order draft and copy events, with stable retries and household
permission checks. Quantity comes from the saved comparison; limit price and
lot method require explicit input. Internal account/lot IDs are confined to
Verification details; the primary account fact says Unverified. The shared
compiled browser journey proves save, exact copy, reload, expiry and reader
denial. `previews/order-draft-820-light.png` shows the inspected final editor.

Robinhood public documentation is recorded in
[the capability evidence](../engineering/ROBINHOOD-ORDER-CAPABILITY.md).
Account/instrument mapping, price ticks, actual lot instructions and trusted
position/open-order imports are missing. The application consequently cannot
produce broker-ready instructions yet. Provider-as-of and received timestamps
must both be fresh; missing coverage is unknown, never an invented zero.
Review deadline is distinct from broker expiry. Nothing submits an order.

Native acceptance used an iPad Pro 11 M4 simulator on iOS 18.5, with the existing
direct CLI SimDeck viewer visible throughout Mobile MCP control. Safari and
the installed Home Screen PWA both completed native passkey sign-in. Verified
portrait/landscape, actual OS Split View (504px Safari / 330px PWA), navigation,
native form keyboard, native lot selection, clipboard copy and live system
appearance changes. The original portrait/light state was restored. The
synthetic passkey and fixture are retained for review; no device or keychain
reset was performed.

The native pass found touch inspection disappearing at finger lift. Koota now
retains the touch selection and clears it on outside interaction, scroll,
cancel, blur or Escape; mouse/keyboard behavior is preserved. Two separate taps
selected November 2028 and August 2031 with exact projected balances and one
line-anchored tooltip. Inspected evidence under engineering `previews/`:

- `ipad-native-pwa-chart-touch.png`: touch tooltip anchored to the projection.
- `ipad-native-pwa-keyboard.png`: editor controls and Patch above the keyboard.
- `ipad-native-split-view.png` and `ipad-native-split-view-dark.png`: actual
  Safari/PWA paired windows, light/dark system appearance.
- `ipad-native-order-draft-copy.png`: native copy confirmation and exact limit;
  captured before the final internal-ID label cleanup.

Native simulator acceptance does not establish physical iPad GPU/performance,
offline, push or full product fidelity. Patch clears the mortgage plot in the
tested view but overlaps part of the nearby unavailable-assets label. Compact
suggestion actions can intentionally flow after the route when no safe nearby
slot exists; their discoverability and native conversation entry remain open.
No generation was invoked. The final compiled browser pass ran after a clean
server restart; state observed while rebuilding served chunks was excluded.

Thirty-five focused domain/availability/storage/service/HTTP/chart-behavior
checks pass, along with TypeScript, formatting, new order scoped lint and the
production build. The exact final release passed the shared synthetic browser
journey. Live anonymous environment reports private, sign-in responds and the
order API denies unauthenticated access. No private financial payloads were
inspected. Current plus one verified rollback retained; duplicate temporary
builds and the obsolete release removed. The small synthetic native fixture
and launch recipe remain outside the repo so SimDeck can keep showing this
accepted release; inference hold remains active.

## Native Patch conversation entry — October 5

Published scoped release `8868d4f0-1f8f-400f-b634-9296fa4b99a3`, based on the
preceding verified release with only the drawer behavior changed. The previous
Talk to Patch action switched between suggestions and a companion-only state;
only the separate Open chat CTA could open a conversation. That CTA could flow
below the route when no safe nearby suggestion rectangle existed. The launcher
now opens chat directly and closes back to suggestions. A tap during visible
emergence also opens chat immediately; late animation completion cannot close it.
No new overlay surface or alternative assistant transport was introduced.

Native iPad Pro 11 M4 / iOS 18.5 simulator evidence on independent synthetic
storage: Safari direct tap reveals Ask Patch; typing an unsent test draft keeps
the composer above the on-screen keyboard. Tapping Patch closes and hides the
keyboard; reopening retains that draft. Tapping the mortgage heading dismisses
the conversation. The installed Home Screen PWA was closed/relaunched to load
the new compiled assets, then verified direct entry and outside dismissal in
light and dark system appearances. Original light appearance restored. No native
Send action or inference request was issued.

Inspected captures: `previews/ipad-native-patch-keyboard.png`,
`previews/ipad-native-pwa-patch-entry.png` and
`previews/ipad-native-pwa-patch-entry-dark.png` under engineering. The mortgage
plot and primary navigation stay clear in these views; the open companion still
overlaps part of the secondary Spending rhythm content. This closes native
conversation entry, not complete overlay clearance or visual fidelity.

The shared compiled browser journey covers direct launch, pet/outside/Escape
close, reopen, mute preference and authorized deterministic saved-plan answers.
Model chat was intercepted, preserving the inference hold. Six drawer behavior
tests, TypeScript, scoped lint/format and the production build pass. Existing
journeys were corrected for direct launch while retaining Open chat CTA coverage;
no second browser harness was created. Live anonymous environment/sign-in and
authorization checks pass; no private financial contents were inspected.

The user confirmed no physical iPad is available and requested simulators only
for now. Hardware GPU/frame pacing, thermal/battery behavior and chart plus voice
contention remain deferred; simulator observations do not establish those gates.
The verified current release and one rollback are retained. The synthetic native
review session uses that release directly, so the owned temporary build can be
removed without ending the visible SimDeck session.

## Patch Budget coherence — October 6

Published scoped release `80a78717-50a4-4880-ac0d-1e119ea50d0c` over the accepted
`8868d4f0` release. Opening chat cleared the pet's placement coordinates, moving
it 178px; the return tab also had a forced top position. Both anchors now persist
across chat toggles. Recommendations previously fell into hidden document-footer
flow. Three ranked bubbles now stay near Patch, using a compact arc where needed,
with More exposing the remaining list. Viewport/keyboard changes still clamp the
controls; motion is finite and reduced-motion aware.

The production speech worker inherited vinext's client `typeof window` define.
That folded a Transformers environment guard into an unguarded `window.document`
access, crashing the worker. A worker-only Vite define fixes the guard without
changing the main client or dependency code. The exact error and enabled voice
setting were confirmed through narrowly scoped live metadata; private financial
contents were not inspected. Interaction preloads local Kokoro/Fenrir, first
speech awaits loading and audio unlock, and failures expose a small retry notice.
Stop and the persistent device mute preference remain interruptible.

The compiled shared synthetic Budget journey passes at 390, 820 and 1440px:
three ranked recommendations are fully opaque and in frame, More works on phone,
pet and return-tab coordinates remain stable, local speech emits non-silent PCM
(RMS 0.108, 81,600 samples, running AudioContext), Stop cancels, mute survives
reload and charts settle. Model chat is intercepted; deterministic authorized
saved-plan guidance provides the response. No inference or native Send was used.
Fifteen focused speech/sentence/drawer tests, TypeScript, touched-file formatting
and the full production build pass. Scoped lint has no errors; existing warnings
remain. No dependencies or paid assets changed.

Native iPad Pro 11 M4, iOS 18.5 simulator Safari, UDID
`87D99A1B-9912-4773-BE01-EA483718EE4C`: Let Patch out reveals all three bubbles;
tapping Patch opens Ask Patch while the pet remains at x678/y433, 128x129, and
the return tab remains at y1041. This Safari runtime lacks WebGPU voice and shows
“Voice isn’t supported in this browser.” No substitute voice is used. SimDeck
PR 87 build f996ec7 (reports 0.1.35) remains visible at its direct loopback viewer
on port 4784, with Mobile MCP serialized against that same device.

Inspected synthetic captures:

- [Native Budget](../engineering/previews/ipad-native-patch-budget-coherence.png).
- [Phone recommendations](../engineering/previews/patch-suggestions-390-dark.png).
- [Tablet recommendations](../engineering/previews/patch-suggestions-820-dark.png).
- [Desktop recommendations](../engineering/previews/patch-suggestions-1440-dark.png).

This closes the reported missing bubbles, click teleport and supported-browser
speech startup failures. It does not close all overlay clearance: the native
composer still covers part of secondary Spending rhythm content. Full visual
fidelity, model-backed conversation, voice/chart contention and physical iPad
performance remain open; the user deferred physical testing. Anonymous live
checks report private environment, working sign-in and denied assistant access.
The separate synthetic server uses the accepted release with its existing test
session. Current plus one verified rollback retained; the owned temporary build
and obsolete generated release were removed without touching household storage.
