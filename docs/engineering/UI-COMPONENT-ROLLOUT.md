# UI component rollout

This is the visual and component rollout contract for the next UI wave after the
durable SimpleFIN pipeline is integrated. It is grounded in the approved image
references, the current component tree, and the saved synthetic browser captures.
It does not reopen the Current / Afterhours direction or add product areas.

## References and evidence

The paired starting direction is [04-current-afterhours-light.png](../design/04-current-afterhours-light.png)
and [05-current-afterhours-dark.png](../design/05-current-afterhours-dark.png),
both 1536×1024 boards. They establish the overview reading order: restrained
rail, pay-period header, safe-to-spend amount, reserved/savings support values,
one large decision chart, then paycheck flow and spending rhythm. The light board
uses bone/chalk surfaces with orange and violet series; the dark board uses
carbon/graphite surfaces with hot orange, light violet and acid selection. Their
sample text, dates, totals and chart geometry remain illustrative.

The investment decision reference is
[10-investment-decisions.png](../design/10-investment-decisions.png), 1536×1024.
Its contract is a decision surface rather than a holdings dashboard: a clear
decision title, one selected holding, observed price and provenance, price ladder,
rule evidence, proposal with explicit unknown tax state, goal comparison, and
Patch guidance. The saved-decision continuation is
[11-saved-investment-decisions.png](../design/11-saved-investment-decisions.png).

Patch’s approved floating contract is split across
[01-desktop-chat.png](../design/patch-floating/01-desktop-chat.png),
[02-ipad-guidance.png](../design/patch-floating/02-ipad-guidance.png), and
[03-phone-tab.png](../design/patch-floating/03-phone-tab.png). The access tab,
cat, questions, response bars, composer and close control remain individually
positioned. The page stays visible between them; there is no enclosing drawer,
modal veil or giant chat box.

The latest saved product evidence is the synthetic route set under
`docs/engineering/previews/`. `responsive-plan-*` shows the current Plan route
at 1440, 1180, 820, 507 and 390 CSS pixels in both themes. `investment-1180.png`,
`investment-820.png` and `investment-390.png` show the connected Investments
route and its narrow reflow. These are browser captures, not claims of real-device
Safari or PWA acceptance.

Observed in those captures: the shared shell, typography tokens, theme switching,
accessible chart disclosures, exact investment evidence, and responsive route
mounting already exist. The Plan capture is structurally usable but visually
quieter and more nested than the approved Current / Afterhours hierarchy. The
Investments capture is a long, dense editor/list flow; it does not yet read like
the focused decision composition in reference 10. The current assistant markup
has a conversation section and controls, but its visible grouping and spacing must
still be compared against the floating Patch references at each width.

Assumed for planning: durable SimpleFIN will provide authorized freshness,
partial/error state and provenance data through a stable view. Until that contract
lands, UI work uses synthetic or explicitly unavailable data and does not invent
connected balances, transaction completeness or quote freshness.

## Reusable component contract

The base layer remains the existing StyleX and semantic DOM system:
[tokens.stylex.ts](../../packages/ui/tokens.stylex.ts) owns the paired themes,
font roles and semantic colors; [layout.tsx](../../packages/ui/layout.tsx) owns
`Stack` and `Cluster`; [surface.tsx](../../packages/ui/surface.tsx) owns bounded
surfaces; [text.tsx](../../packages/ui/text.tsx) owns UI/meta text; and
[financial.tsx](../../packages/ui/financial.tsx) owns `Metric`, `SectionHeading`,
`ReviewCard`, `KeyValue` and `ChartFrame`. Reuse these before creating variants.
The only new primitive work justified by the references is to close measured
gaps in existing slots, chiefly a compact status/source treatment and a bounded
floating control anchor. Do not create screenshot-specific coordinate props.

The component map is:

| Layer | Existing owner | Rollout use |
| --- | --- | --- |
| Primitive | `Button`, `IconButton`, `Field`, `Amount`, `Status`, `Timestamp`, `Surface`, `Stack`, `Cluster`, `ChartFrame` in `packages/ui` | Keep semantic focus, disabled, error, read-only and touch behavior in one place. |
| Evidence | `ReviewRow`, `KeyValue`, `SourceStamp`, `Status`, `Timestamp` | Use for freshness, provider/source, unknown tax and review consequences; never use color without text. |
| Chart | `packages/charts/allocation-flow.tsx`, `mortgage-payoff-chart.tsx`, `market-series.tsx`, `price-ladder.tsx` | Wrap each in `ChartFrame`; preserve DOM labels/table fallback and Koota selection scope. |
| Decision composition | `packages/ui/investment-decision.tsx`, `investment-decision-record.tsx`, `app/components/investment-price-ladder.tsx`, `sale-estimate-panel.tsx`, `tax-assumptions-panel.tsx` | Compose selected holding, rule, estimate, tax assumptions, decision recording and history as one evidence path. |
| Overview composition | `app/components/dashboard.tsx`, `dashboard.stylex.ts`, `plan-allocation.tsx`, `use-overview-data.ts` | Keep safe-to-spend first, then review, goals/debt context and allocation detail. |
| Connected page | `app/components/investments-page.tsx`, `app/components/household-plan.tsx`, route files under `app/*/page.tsx` | Integrate authorized snapshots and route-level loading/error/partial/read-only states. |
| Patch behavior | `app/components/assistant-panel.tsx`, `route-assistant.tsx`, `guidance.tsx`, `packages/patch`, `packages/behaviors/patch-drawer` | Keep Patch controls independent, interruptible, permission-aware and visible around charts. |

`SelectionProvider` and the scoped behavior adapters in
`app/components/selection.tsx` plus `packages/behaviors/selection.ts` remain the
single owner for hover, focus, tap-to-pin, linked table state and Escape. The
render coordinator in `app/components/render-coordinator.tsx` and
`packages/behaviors/demand-scheduler.ts` remain the single owner for demand-driven
canvas work. React owns semantic values, forms, focus and route history; Koota
owns transient selection and presentation state.

## Prioritized rollout packets

### UI-FOUNDATION-01 — Shell and status vocabulary

First, align the shared shell and status primitives with the paired references.
Use `HouseholdShell`, `ApplicationNavigation`, `Surface`, `SectionHeading`,
`Status`, `SourceStamp` and `Timestamp` rather than page-local headings and
metadata styles. Preserve the current routes and the existing desktop rail/mobile
bottom navigation. Add only the missing named states needed by connected data:
loading, stale, partial, unavailable, read-only and confirmed freshness.

Acceptance: Plan and Investments show the same semantic spacing and typography in
light and dark system themes; Anton is limited to hero amounts, Space Grotesk to
headings, Inter to UI/chart labels and IBM Plex Mono to metadata. Status text
explains the consequence of stale/partial data. Every interactive item has a
44px target and visible keyboard focus. No page-level horizontal overflow occurs
at 390, 507, 820, 1180 and 1440 CSS pixels.

### UI-INVEST-01 — Decision composition

Make `InvestmentDecision` the primary composition on `/investments`, with the
holding picker/list as supporting context. Preserve the current exact domain
facts and read-only safety boundary. Arrange the decision title, source/freshness,
price ladder, rule evidence, sale estimate/unknown tax state, goal comparison,
`InvestmentDecisionRecorder` and immutable history in the same reading order as
reference 10 and the saved evidence in reference 11. Reuse the existing
`InvestmentPriceLadder`, `SaleEstimatePanel`, `TaxAssumptionsPanel` and record
components; replace only page-local nesting that obscures the decision path.

Acceptance: selecting a holding changes every linked evidence region without
duplicating domain truth; stale, missing and delayed quotes remain visibly distinct;
missing tax assumptions say `Unknown` and expose the next input; a decision never
places an order. At 1180 the holding context and decision surface remain readable
side by side. At 820 and below the picker becomes a touch-sized control and the
evidence stacks without hiding the decision recorder. Keyboard selection, touch
selection, read-only mode and save failure all retain the selected holding.

### UI-CHART-01 — Chart frame and inspection states

Standardize chart composition through `ChartFrame` and the existing chart modules.
The mortgage chart must expose present/as-of, observed versus projected paths,
scenario range and an inspectable crossover. Allocation flow must conserve the
paycheck and retain its exact table. Market series must show source, observation
time, stale state and exact candle inspection. Use the existing `dataDisclosure`
and `dataTable` slots instead of parallel accessibility markup.

Acceptance: each chart has loading, empty, partial/error, reduced-motion, GPU
fallback and selected states; DOM values remain available when GPU rendering is
disabled. Hover/focus is transient, touch pins, Escape or close clears, and linked
tables reflect the same selection. Charts stop drawing when settled or hidden.
Captures are reviewed against the corresponding region in references 04/05 and
the saved responsive plan captures, with no invented market movement.

### UI-PATCH-01 — Floating Patch composition

Refine `AssistantPanel` and its global classes around the three approved Patch
references. Keep the edge pull tab, separately floating cat, response bars,
suggestions, composer, voice mute/stop and close control. The page remains usable
between controls; Patch must never cover chart labels, the active form field or the
primary action. Use the existing guidance target geometry and interruption hooks;
do not move financial content into assistant state.

Acceptance: desktop places Patch beside the decision/overview context; iPad
reflows the cat and response bars around the available chart width; phone starts
with the small edge tab and expands only into individually dismissible controls.
Keyboard focus reaches every control, touch targets are at least 44px, reduced
motion removes travel/glints while preserving state, and speech interruption
stops current and queued audio. Offline, unavailable-model and unauthorized
states retain the page and explain the limitation.

### UI-RESP-01 — Connected route matrix

After the durable SimpleFIN view and receipts are available, connect the status
vocabulary to `/plan`, `/accounts`, `/paycheck-reviews` and the relevant account
context used by Investments. Keep provider freshness and partial coverage beside
the affected records. Do not promote an attempted sync to a complete household
state. Update the existing shared browser harness rather than creating a second
launcher.

Acceptance: synthetic authorized fixtures cover fresh, delayed, partial, failed,
disconnected, retrying, read-only and empty states. Verify light/dark system
changes, 390/507/820/1180/1440 widths, keyboard focus, touch pinning, reduced
motion, route navigation and reload persistence. Record emulated results separately
from actual iPad Safari/PWA results.

## Delivery order and review gate

The order is `UI-FOUNDATION-01`, `UI-INVEST-01`, `UI-CHART-01`, `UI-PATCH-01`,
then `UI-RESP-01`. The first four can use current synthetic snapshots, but the
connected route matrix waits for the durable SimpleFIN receipt/checkpoint contract.
Each packet ships its states and motion with the composition; no final polish wave
is reserved for the end.

The integration owner should review reference/capture pairs at matching viewport,
theme and scroll position, then record intentional differences in
`docs/engineering/TASKS.md`. Passing unit tests or viewport-fit checks is not
visual acceptance. The gate is a connected route capture plus state assertions,
with the exact data table and browser error log clean, followed by real-device
Safari/PWA evidence when that device work is scheduled.

## Integration review corrections

The integration lead directly inspected references 05 and 10, the saved dark
Plan desktop capture, and `investment-1180.png`. The investment capture predates
the current public market panel, so it proves the old decision layout's density,
not the latest whole-page layout. Recapture both routes before implementation.

Specific first-pass changes, in impact order:

1. **Composition:** the investment holding list extends the page far beyond the
   decision content. Give holding selection a bounded, searchable composition;
   put the selected holding and its rule in the primary region. Public BTC data
   must not displace the selected investment's decision or imply it is its quote.
   On Plan, align the hero and subordinate values; eliminate redundant nested
   frames. A current saved snapshot must not be relabeled live safe-to-spend.
2. **Typography:** keep currency identification readable but subordinate to the
   number rather than treating the literal `USD` prefix as part of the giant
   display numeral. Preserve exact decimals. Remove routine subtitles and
   duplicate explanations; keep only consequences and uncertainties.
3. **Density:** starting estimates from the boards are 20–24px panel insets,
   16–20px gaps and a roughly 2:1 decision/secondary-column ratio. Reference 10's
   price/rule region fits together instead of becoming three stacked forms.
   Resolve these with existing spacing tokens and actual container widths.
4. **Controls:** edit actions open focused editors; resting product views show
   decisions and evidence. Optional journaling/history stays subordinate to
   sell/hold/rebalance consequences and goal comparisons.
5. **Craft:** carry the orange leading rule, violet data paths, sparing acid
   selection and subtle rim lighting through shared compositions. Current flat
   panels and dense text blocks are not visual acceptance just because they fit.

Add `UI-PLAN-01` alongside `UI-INVEST-01`: compose `SavedPlanSummary`,
`PlanAllocation`, compact commitment rows and real review entry points through
shared `Surface`/layout primitives. Workshop variants cover narrow card widths,
long exact amounts, empty commitments, read-only and stale snapshots; then the
same composition is accepted on `/plan`. Do not substitute the synthetic Overview
for the authenticated route.

Component/layout work can use existing authorized manual data now. Only new
provider-specific freshness/mapping states depend on the SimpleFIN view. The
user's sequencing preference is to finish durable integration before the larger
visual implementation pass; SimpleFIN itself is not a technical prerequisite for
repairing existing route composition. Reuse the current behavior contracts, with
chart-specific pointer movement allowed to release a pinned crosshair; do not
restore the click freeze fixed in the latest market pass.
