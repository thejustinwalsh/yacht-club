# Yacht Club final visual contract

This contract locks the Current / Afterhours composition for the product bento.
It is an art direction and acceptance reference for implementation, not a
request to copy generated sample values or invented labels.

## References and decision

Primary references are:

- `docs/design/04-current-afterhours-light.png`, 1536 × 1024: light desktop
  overview and compact mobile companion.
- `docs/design/05-current-afterhours-dark.png`, 1536 × 1024: dark desktop
  overview and compact mobile companion.
- `docs/design/07-ipad-light-dark.png`, 1536 × 1024: paired 820 × 1180
  portrait and 1180 × 820 landscape compositions.
- `docs/design/10-investment-decisions.png`, 1536 × 1024: the decision surface
  that gives Portfolio/Decisions its product weight.
- `docs/design/15-mortgage-payoff.png`, 1536 × 1024: mortgage comparison,
  schedule and responsive detail pattern.

The first two images establish the bento grammar: restrained left rail, one
dominant financial statement, a wide explanatory visualization, and two
supporting panels. The other references apply that grammar to decision work;
they do not add navigation or generic dashboard modules. `docs/design/01-current.png`
is historical exploration. Orbit and Terrace are archived alternatives.

## Global composition contract

Every route uses `Page → Section → Group → Item`. A page has one visual lead,
one supporting decision column or row, and a clear action cluster. Surfaces are
quiet chalk/bone or graphite/carbon fields with crisp rules; depth comes from
spacing, typography and a restrained shadow rather than nested cards.

At wide widths (1200px+), content is a two-part frame: a 184–208px rail and a
fluid work area capped near 1180px. The work area uses a 12-column grid with
24px outer gutters, 16–20px gaps, and 1px rules. The lead statement occupies
5–6 columns, the decision/review panel 3–4, and the remaining space belongs to
context or breathing room. The primary chart spans the work area. Supporting
cards share a baseline and have equal visual weight only when their decisions
are equal.

Headings use Space Grotesk with tight tracking. Hero amounts use Anton only for
the one dominant amount and major comparison values. Inter carries controls,
body copy, chart labels and tables; IBM Plex Mono carries dates, source stamps,
freshness and technical annotations. Titles stand alone. Supporting text earns
space by explaining an input, freshness, uncertainty or consequence.

The light theme is bone `#F4F1E9` / chalk `#FFFEF9`; the dark theme is carbon
`#111014` / graphite `#1C1A21`. Orange is the commitment signal, violet is the
asset/scenario series, and acid yellow is the selected action fill. Preserve
those meanings in both themes. Orange is not an error state. Charts always
retain labels, patterns or line styles so color is not the only encoding.

The art direction test is a squint test: the safe-to-spend amount and the
primary outcome chart must remain legible as the first two shapes. The current
workshop instead gives similar visual weight to its notice, selectors, bordered
surfaces and action buttons. Correct that by demoting controls to a compact
period context, removing decorative nesting, and giving the amount/chart pair
the largest contrast and most generous air. Use borders to explain a boundary,
not to manufacture a card around every group. This preserves the selected
Afterhours language while avoiding the generic SaaS-card kit and monotone
spacing called out by the supplementary interface-design review.

## Surface contracts

### Plan / Overview bento

The first viewport answers, in order: current period and freshness; safe to
spend through the next payday; the highest-priority review; goal or mortgage
coverage; then allocation and spending detail. The safe-to-spend amount is the
largest typographic object, aligned with its period context and reserved/saved
figures. A paycheck review is a compact action card beside it, never a second
hero. The mortgage convergence plot is the wide anchor below. Paycheck flow and
spending rhythm form the supporting pair; month-end allocation is a full-width
review action at the bottom.

Use `SavedPlanSummary`, `PaycheckAllocation`, `ChartFrame`, `AllocationFlow`,
`ReviewRow`, `SourceStamp` and `Status` as compositions, not isolated cards.
The current workshop already has the right data and inspection hooks, but its
visual acceptance target is this hierarchy: one dominant statement, fewer
competing bordered surfaces, a real proportional flow, and a chart with direct
labels. Synthetic data must remain visibly synthetic until replaced.

The convergence chart shows observed solid lines, projected dashed lines, an
explicit as-of marker and an inspectable crossover only when the domain model
finds one. The allocation flow conserves the exact review amount. Spending
rhythm follows the actual pay-period length and distinguishes missing from zero.

The memorable element of Plan is the linked statement: the dominant amount,
the proportional paycheck flow and the mortgage outcome should read as one
financial sentence. The memorable element of Decisions is the trigger ladder,
not the surrounding chrome. Every other accent, label and motion cue serves
those two focal relationships.

### Budget / activity

Budget leads with a period selector and a single reconciliation statement,
then an obligation list with due date, reserved amount, paid/remaining state
and source freshness. Category actuals and spending rhythm sit beside or below
that statement. Keep transfers and card repayments visually distinct from
spending. Assignment controls belong in the row or a focused detail surface;
they do not become a second dashboard.

### Goals / mortgage

Goals lead with goal coverage and the next decision. Mortgage uses the payoff
reference pattern: statement header, comparison inputs, generous line chart,
three outcome metrics, a concise assumptions note, and a collapsible schedule.
The chart is the explanatory object; the schedule is evidence. Preserve the
mobile order: principal, comparison controls, chart, outcome rows, note,
schedule. Never use generated “no money moved” badges as a headline.

### Portfolio / investment decisions

Investment decisions are the visual centerpiece. Lead with the holding and
current value, then the price ladder or trigger visualization, rule status,
estimated outcome, and goal comparison. The decision state must be obvious in
one scan: met, not met or unknown. Missing tax assumptions sit beside the
affected estimate, not hidden in settings. Goal comparison uses a compact
segmented action group for Mortgage, Debt, Reserves and Reinvest. Preserve
lot-level evidence and freshness in a secondary detail surface.

### Scenarios

Scenarios use the same convergence/chart frame as Overview but promote
assumptions and comparison rows. Keep the isolated-plan boundary visible in
the page structure and action language. Observed values are solid; projections
are dashed; scenario ranges are labeled assumptions, never probabilities.

### Reviews / inbox

Reviews are an action queue with one prominent next review, source and amount
rows, and a clear recorded status. Paycheck and month-end reviews use the same
ReviewRow and DecisionActions primitives. Empty state says what is known and
when the next review can occur; it does not fill space with motivational copy.

### Settings / setup / connections / agents

Settings is a calm form surface: grouped fields, permission summaries,
connection freshness, audit history and device controls. Setup is a guided
sequence of the same groups, with a visible progress context and one primary
action. Provider and agent pages show authorization scope and status before
secondary detail. Do not reuse the overview bento as a generic settings grid.

### Patch

Patch remains an individual floating companion. On desktop it occupies the
edge or lower corner with page content visible between the question, response
bar and composer. On iPad it reflows around the available chart space. On
phone it is an edge tab that summons the cat and floating controls. No giant
chat panel, drawer, tray or persistent assistant card.

## Financial board inspection record

The connected-route pass inspected boards 10–15 directly. Board 10 makes the
holding, price ladder, rule evidence and goal comparison one decision surface;
the trigger ladder is the focal chart and the rule state sits beside it. Board
11 gives the saved decision its own action and history bands; history is an
evidence row, not another equal dashboard tile. Board 12 treats tax-lot details
as a focused form with a lot summary rail, locked original basis, editable
adjusted basis and an explicit unavailable-tax state. Board 13 uses the
mortgage statement as the lead amount, with account/payment selectors, a
two-part balance/payment form and a compact overview rail. Board 14 separates
loan structure, contract, extra payments and source into two aligned form
columns with one bottom action cluster. Board 15 gives payoff comparison a
generous plot, three outcome metrics and a schedule disclosure; the plot must
remain the dominant explanatory object on narrow screens.

The implementation consequence is asymmetric emphasis: holdings and mortgage
statement pages use a quiet evidence rail beside one dominant decision/form
area; tax details and loan terms use grouped fields rather than repeated cards;
payoff and price-ladder plots keep their readable minimum width and move below
the lead amount only when the container requires it. The canonical route set
and navigation remain unchanged. No board justifies hiding a required chart or
adding a mobile navigation variant.

## Responsive contract

- **Compact, below 640px:** one column; period context and safe-to-spend first;
  chart becomes an expandable focused view; supporting panels stack in decision
  order while the existing canonical mobile route set remains intact.
- **Medium, 640–899px:** one primary visualization plus a two-column summary
  where each card retains readable minimum width. Do not force three bento
  columns.
- **Tablet, 900–1199px:** touch rail and generous lead chart; secondary
  content may sit beside it only when labels remain legible. Target 820 × 1180
  portrait and 1180 × 820 landscape as paired light/dark checks.
- **Wide, 1200px+:** full rail and contextual panels; preserve a minimum chart
  width rather than shrinking labels. Large tablet windows at 1024 × 1366 and
  1366 × 1024 use this rule when their available width qualifies.

All primary controls are at least 44px. Keyboard focus, touch selection and
chart tap-to-pin have equivalent visual states. No hover-only action. Safe-area
insets and the on-screen keyboard must not cover a focused field or primary
action. Reduced motion replaces travel with a brief border/contrast cue.

## Motion and material contract

Motion confirms a real data or interaction event. A changed source gets a
localized 120–180ms rim; linked chart geometry receives a 250–450ms glint; the
settled value gets one 180–280ms sheen. Coalesce updates and stop when settled.
Never animate idle decoration, imply market activity or change a chart’s
quantitative geometry through lighting. Use the shared render coordinator and
Koota presentation state; React remains event-bound and all values stay in the
DOM with an accessible data view.

## Acceptance matrix

| Surface | References | Required states | Acceptance evidence |
| --- | --- | --- | --- |
| Plan / Overview | 04, 05, 07 | loading, synthetic, live activity, no review, stale, read-only | 1440 desktop, 820 portrait, 1180 landscape, 390 phone; light/dark; chart and allocation values agree |
| Budget / Reviews | 04, 08, 09 | pending, posted, duplicate, empty, denied mutation | period reflow, keyboard row actions, exact source/freshness labels |
| Goals / Mortgage | 15, 13, 14 | baseline, comparison, zero payoff, missing assumption, long schedule | chart/table agreement; mobile order; no horizontal overflow |
| Portfolio / Decisions | 10, 11, 12 | trigger unmet/met/unknown, missing tax inputs, lot detail, stale quote | decision path from holding to goal comparison; direct labels and accessible table |
| Scenarios | 04, 15 | saved, edited, applied review, invalid assumption | observed/projected distinction and isolated-plan action state |
| Settings / Setup | 08, 24 | first use, partial, read-only, revoked grant, connection error | grouped form rhythm, permission clarity, no dashboard filler |
| Patch | 06 and `patch-floating/*` | hidden, summoned, speaking, muted, reduced motion, narrow keyboard viewport | page remains usable; floating controls never cover focused content |

Visual review is done against the actual connected route at matching viewport
and theme after fonts and charts settle. Compare composition and density before
surface polish. Record intentional deviations where generated artwork conflicts
with exact domain semantics, authorization, real data freshness or the locked
Current / Afterhours decisions.
