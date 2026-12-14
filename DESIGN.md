# Yacht Club design direction

Product focus: investment understanding and explicit sell/rebalance decision
triggers, tied to mortgage payoff, debt reduction, savings, and household goals.
Budgeting supports these outcomes. Avoid generic dashboard filler. Patch uses
a simple edge pull tab and separate floating chat/response bars, no literal drawer.

Status: Current / Afterhours accepted as the visual direction. Realization requires rich purposeful motion, responsive live data visualization, and the font system below. Generated screenshots remain illustrative, not final component specifications. The app is named **Yacht Club**. Earlier mockups and their exact prompts retain the previous placeholder name as historical explorations; use Yacht Club in all new product UI and artwork. This document contains generic product requirements and invented examples only.

## Complete reference review and final selection

All 19 design boards below were directly inspected on September 30, 2026.
Browser captures in `docs/engineering/previews` are implementation evidence,
not alternative mockups. Patch mesh/rig previews document assets; they do not
supersede the character concept or the accepted original Tripo geometry.

| Board | Keep | Resolve or discard |
| --- | --- | --- |
| [01 Current](docs/design/01-current.png) | Immediate amount hierarchy, asymmetric summary/review, supporting outcome chart | Blue bank palette, slogans, invented donut categories |
| [02 Orbit](docs/design/02-orbit.png) | Readable direct series labels and restrained separation | Archived theme and horizontal navigation; not a second theme family |
| [03 Terrace](docs/design/03-terrace.png) | Open grouped form rhythm and aligned summaries | Archived serif/forest identity, botanical decoration |
| [04 Afterhours light](docs/design/04-current-afterhours-light.png) | Primary light reference: unboxed headline, narrow orange rail, wide goal plot, paired flow/rhythm | Fake coordinates, slogans, arbitrary uncertainty around fixed debt |
| [05 Afterhours dark](docs/design/05-current-afterhours-dark.png) | Primary dark reference: near-black field, bright condensed amount, quiet boundaries, violet/orange marks | Incorrect “mortgage paid” label; use eligible after-tax coverage |
| [06 Patch](docs/design/06-patch-companion.png) | Original cat silhouette, vertical default OLED eyes, emotes, tail linking an explanation to a value | Decorative prose and chat panel framing |
| [07 iPad](docs/design/07-ipad-light-dark.png) | Portrait reading order, landscape chart width, aligned compact supporting pair | Boxed Patch sidebar, inaccurate generated screen-ratio captions |
| [08 Onboarding](docs/design/08-onboarding-paycheck.png) | Step strip, one active editor, adjacent period preview, final amount/flow/rows composition | Oversized slogan, invented dates/totals, assurances unsupported by data |
| [09 Activity](docs/design/09-accounts-activity.png) | Toolbar over account rows and aligned activity table; single-column mobile editor | Repeated subtitles, invented navigation, decorative frame/footer |
| [10 Decisions](docs/design/10-investment-decisions.png) | Holding price + basis/gain, ladder beside rule, then after-tax goal outcome | Advisory disclaimers repeated by Patch; unsupported order instructions |
| [11 Decision history](docs/design/11-saved-investment-decisions.png) | Concise evidence disclosure, stable holding context, local decision choices | Journaling as the main product; routine no-order notices |
| [12 Tax lot](docs/design/12-tax-lot-details.png) | Two-column editor + narrow provenance rail; immutable original vs editable adjusted basis | Cat button substituted for actual Patch; fabricated success estimates |
| [13 Statement](docs/design/13-mortgage-statement.png) | Balance/payment groups, payment decomposition, narrow statement summary | Generated numeric inconsistencies; decorative account defaults |
| [14 Terms](docs/design/14-mortgage-terms.png) | Loan/contract and extra-payment/source groups; one shared action row | Mandatory extra panels for absent evidence |
| [15 Payoff](docs/design/15-mortgage-payoff.png) | Plot dominates, comparison control above, three outcomes below, schedule disclosure | Repeated no-money notice; generated schedule values |
| [24 Agents](docs/design/24-approved-agents.png) | Compact agent/scope/status/action row, inline revoke confirmation, permission groups | Blanket capability disclaimer; authority must come from actual grants |
| [Patch desktop](docs/design/patch-floating/01-desktop-chat.png) | Separate question, answer, citation/action and composer surfaces around the cat | Search bar, lifestyle goals, slogans, inconsistent allocation colors |
| [Patch iPad](docs/design/patch-floating/02-ipad-guidance.png) | Tail ends at the inspected mark; page remains visible between floating elements | Repeated metric cards duplicating the same chart, slogans |
| [Patch phone](docs/design/patch-floating/03-phone-tab.png) | Edge tab → jump → floating conversation; monochrome head-outline tab | Full-page dimming, literal drawer, repeated transfer notice, extra cat button |

**Final choice:** 04 + 05 define the visual system; 07 defines tablet adaptation;
08–15 and 24 define the domain-specific compositions; the three floating Patch
boards override the earlier docked companion. No further direction selection is
required. [Detailed visual contract](docs/design/FINAL-VISUAL-CONTRACT.md).

## User-confirmed visual benchmark

On September 30, 2026, the user explicitly reaffirmed the dark Current /
Afterhours board (05) as the target: “if it looks like this we nailed it.”
Judge connected pages against its composition, not merely palette similarity:

- Compact summary and paycheck action share the first desktop row.
- A dominant mortgage/eligible-assets comparison plot anchors the page.
- Paycheck flow and spending rhythm form a complementary supporting pair.
- A compact month-end allocation row completes the hierarchy.
- Thin boundaries, restrained corner treatment, condensed hero amounts, aligned
  metadata, and orange/violet/acid-yellow accents preserve the board’s density.
- Phone reflows the same hierarchy into compact stacked sections, keeping charts
  visible and useful. Tablet scales the relationships to the available width.

Use Yacht Club naming, the existing canonical routes, exact financial semantics,
and the locked font roles. The generated board’s incidental copy and figures do
not change those decisions. Keep the paired light board equally complete.

## Primitive polish acceptance

- Amount animation keeps a stationary outer box and baseline. Interpolate and
  blur the digits without vertically shifting the entire amount.
- Desktop and iPad selects use accessible anchored popovers. Narrow touch-phone
  selects may use the native picker tray. Chevrons have a consistent visible size
  and inset; selected text reserves room for them.
- Routine statuses use restrained icon + text, not rounded colored pills.
  Currency and other metadata are not statuses. Reserve emphasis for meaningful
  attention, and never rely on color or an icon alone.
- Disclosure actions use the shared button with an explicit expanded state.
- Chart dash and gap lengths are measured along screen-space arc length, not
  horizontal coordinates, normalized curve distance, or per-segment fractions.
- Allocation rows keep a tight marker/label relationship and align amounts;
  space-between distribution must not visually displace the middle label.

## Recursive layout system

The same grammar operates at every scale: **lead → supporting comparison →
evidence → action**. A whole page, a mortgage section, and a single transaction
row can all follow it without using the same size or wrapping each level in a
card. Recursion means repeating alignment and relationship, not nested boxes.

| Scale | Layout rule | Typical spacing / density |
| --- | --- | --- |
| Page | One main heading; dominant decision; related secondary column only when it fits | 20px phone gutter, 24–40px larger windows; 32–64px between major specimen groups |
| Section | Heading/actions share a baseline; plot or editor owns most of the width | 16–24px interior; 16–20px composition gap |
| Group | `Stack` for sequence, `Cluster` for related controls, `Bento` for proportional peers | 12–16px between related fields; 24–32px between concepts |
| Item | Label/value/action; one amount alignment; metadata below its owner | 4–8px within a label/value pair; 12–16px row padding; 44px hit target |

Use a 4px spacing base and existing tokens. Large gaps separate decisions;
small gaps bind evidence to its decision. Avoid identical padding everywhere.
Do not vertically center a short secondary card against a tall plot: align the
headings and let empty space remain purposeful. Align monetary columns by their
values, not currency-label lengths. Dates wrap between words, never mid-year.

`Bento` establishes a named **outer** size container; its **inner** grid queries
that container. A container cannot query itself. The wide grammar has 12 tracks:
8/4 for a dominant statement and secondary decision, 6/6 for true peers, and 12
for an explanatory plot. At narrower widths children reflow; nested examples
must respond to their containing width, not just viewport width. Do not use dense
grid placement to reorder keyboard or reading order. No fixed card heights that
clip errors, long amounts, or larger user text.

Default surface rhythm: canvas → section surface → inset field. Use one visual
boundary per meaningful group; `Surface bordered={false}` is available for a
quiet nested region. Small 8px corners suit controls, 12px section corners and
16px exceptional overlays form a family. Preserve visible focus independently
of decorative rim light. Orange commitments, violet assets/savings, and acid
selected actions retain their meaning everywhere; success/error have their own
semantic tokens. Do not paint every secondary action acid yellow.

Type levels: one Anton hero per decision, Space Grotesk page/section hierarchy,
Inter for ordinary values/controls, sparse Plex Mono for provenance/time. An
amount hero retains cents; chart-axis labels alone may round them. Compact dates
and short labels reduce noise without hiding the exact source in disclosure.

## Component architecture and inventories

[Component coverage](docs/design/COMPONENT-COVERAGE.md) is the maintained plain
component inventory, data-connected inventory, and route/overlay ledger. A
“database component” means a **data-connected composition**, not a React
component reading SQLite. SQLite → authorized service → Fate view → typed props
is the boundary. Only the service owns permissions and exact financial writes.

| Layer | Responsibility | Examples |
| --- | --- | --- |
| Plain layout/text | Semantic structure, responsive arrangement, typography | Stack, Cluster, Bento/BentoItem, Surface, SectionHeading, Text, Amount |
| Plain input/feedback | Accessible interaction, controlled draft, validation rendering | Button, Field, MoneyField, SelectField, CalendarDateField, Status |
| Domain presentation | Typed facts in a reusable arrangement; emits user intent | SavedPlanSummary, ReviewRow, PaymentAssignment, InvestmentDecision, SaleOutcome, mortgage/lot/terms editors |
| Composable behavior | Shared transient identity/selection/highlight; scheduler eligibility | Inspectable, Selectable, HighlightTarget, SelectionProvider/useInspection, Reveal, render coordinator |
| Data-connected composition | Authorized read/mutation, errors, identity lifecycle, draft preservation | HouseholdPlan, AccountsPage, PaycheckReviewsPage, MortgagesPage, InvestmentsPage, SetupRoute |
| Local device/assistant | Permission-dependent device state and bounded guidance | PushDeviceControls, OfflineDeviceControls, passkey sign-in, AssistantPanel/PatchCompanion |

A composition cannot be accepted solely because it imports primitives. The
workshop must show the same composition at narrow and wide widths, with at
least a meaningful interaction and its consequence. Local synthetic examples
must actually update their visible state; no no-op callbacks, pretend network
latency, static buttons claiming saves, or made-up tax results. Production pages
reuse those components with real authorized records. UI contracts use exact
formatted amounts, not float-derived accounting.

## Page and surface layout passes

| Surface | Lead / support / evidence / action |
| --- | --- |
| Plan | Available amount with period/freshness; protected commitments and allocation flow; payment evidence; focused review action |
| Investments | Holding and observed price; ladder/rule plus goal outcome; lots, tax assumptions and quote provenance; compare/edit relevant rule |
| Mortgage | Principal and statement date; dominant payoff comparison; outcome metrics then schedule/terms; scenario or statement edit |
| Accounts & activity | Account context and import/add toolbar; aligned source rows; pending/matching detail; local row action |
| Paycheck reviews | Next review and confirmed deposit; allocation editor; source/commitment/activity details; Save plan |
| Setup | Step/progress and one active form; period/summary preview; optional settings in distinct groups; one Continue/Save action |
| Sign-in | One accessible identity action; brief session error if needed; no financial preview or product navigation |
| Provider connection/mapping | Provider and freshness; one mapping choice per source account; import issues scoped to affected row; connect/retry/review |
| Tax/lot/loan editors | Entity context; logically grouped fields; provenance and missing assumptions beside affected values; one action row |
| Agent access | Agent, scopes and status; inline revoke/create state; credential detail only on explicit request; bounded approval/revocation |
| Push/PWA/offline | Device state first; actionable preference/unlock/update control; concise recovery/error detail; no dashboard-sized notice |
| Patch | Cat, separate response bars and composer; semantic highlight/tail target; reference disclosure only if useful; click cat/tab, no extra summon button |
| Workshop | Complete synthetic compositions first, then primitives/states/API; no production navigation, real neural voice only after interaction |
| Design preview | Historical synthetic view, clearly separate from household routes; never an alternative production home |

Not every planned chart is implemented. The convergence, spending-rhythm and
exposure families remain required where the underlying domain data supports
them. An unavailable chart is a tracked component gap, not permission to draw
random curves or remove its production requirement. Existing payoff, price
ladder, allocation and market series prove reusable rendering patterns; do not
label them equivalent to the entire reference's chart coverage.

## Visual acceptance and review discipline

Compare the matching mockup region and actual screenshot, first at full-page
scale, then at component scale. Evaluate **hierarchy, proportions, information
density, alignment, chart variety, type, color, and motion** separately. A green
typecheck or no-overflow result proves none of those alone. An art-direction
review may reject a functionally correct composition.

Required comparison widths: 390 phone, 820 portrait iPad, 1180 landscape iPad,
1440 desktop; add 507 Split View and long-value/narrow-card cases. Both system
themes, keyboard, touch pinning and reduced motion are required. Existing shared
browser harness captures the actual application after fonts/reveals settle;
no second screenshot app or independent CSS recreation counts as acceptance.
Native iPad/PWA verification remains distinct from desktop emulation.

Motion: inspect an actual interaction and interrupted/reversed state, not just
a settled screenshot. Keep CSS transforms/opacity for DOM and the shared
Koota/TypeGPU scheduler for vector work. External advice on avoiding all chart
motion or keyboard animation does not override the user's explicit linked-motion
contract; adapt it to preserve responsiveness and immediate selection feedback.

Supplementary craft references reviewed for this pass: [Interface Design](https://github.com/Dammyjay93/interface-design),
[Emil Kowalski design engineering](https://github.com/emilkowalski/skills), and
[Anthropic frontend design](https://github.com/anthropics/skills/tree/main/skills/frontend-design).
These help critique execution; they do not choose a new palette, introduce
Figma, replace StyleX, or reopen settled product decisions.

## Product intent

Titles generally stand alone. Do not add explanatory subtitles or quips that
repeat the title. Reserve supporting copy for actionable input guidance,
financial uncertainty, data freshness, and consequences of an action. Generated
mockup slogans are not product copy.

A modern household financial workspace that makes the next useful decision clear. Lead with spendable money for the current pay period, obligations already reserved, progress toward goals, and actions needing review. Expressive visuals should explain the finances rather than compete with them.

The application is configurable for independent self-hosters. No institution, employer, salary, household identity, allocation percentage, or historical balance is a product default derived from a private plan.

## Initial exploration

Each board explores the same fictional desktop dashboard and mobile adaptation. Generated text, numerical totals, curve positions, dates, and chart semantics are illustrative, not implementation specifications. Use the requirements below over conflicting image details. Full generation prompts are in [docs/design/prompts.md](docs/design/prompts.md).

| Direction | Character | Palette | Typography and layout |
| --- | --- | --- | --- |
| [01 Current](docs/design/01-current.png) | Bright, energetic, editorial | Ivory #F7F8FA, ink #111827, cobalt #335CFF, citrus #D9F36A | Bold sans numerals, left navigation, asymmetric grid, strong primary panel |
| [02 Orbit](docs/design/02-orbit.png) | Calm, precise, immersive | Midnight #10151D, graphite #19212D, pearl #F2F5F8, mint #8CE8C3, iris #A99CFF | Tabular sans numerals, horizontal navigation, panoramic charts |
| [03 Terrace](docs/design/03-terrace.png) | Warm, spacious, personal | Paper #F7F3EA, forest #173E35, coral #D65A3A, ochre #C5A14E | Editorial serif headings, sans UI/numerals, fine rules, open sections |

The user selected Current's hierarchy as the closest starting point, but rejected its corporate banking palette and requested stronger typography, more modern data visualization, bolder colors, and a subtle cyberpunk influence. Orbit and Terrace remain archived alternatives. Remove generated motivational filler and unnecessary card nesting in implementation.

## Current / Afterhours refinement

Preserve Current's immediate spending hierarchy and responsive composition. Shift the visual identity toward an independent editorial data studio with a slight near-future edge: personal agency in a difficult world. The mood is confident and liberating; avoid doom, guilt, gamified financial pressure, and conventional bank branding.

- [Light desktop and mobile](docs/design/04-current-afterhours-light.png)
- [Dark desktop and mobile](docs/design/05-current-afterhours-dark.png)
- [Exact refinement prompts](docs/design/afterhours-prompts.md)

Afterhours is a direction label, not a product rename. The screenshots are generated mood studies. Discard invented coordinates, dates, version labels, slogans, totals, and misleading chart shapes. Financial values and chart geometry must be driven by the tested domain model. In particular, 42% means mortgage coverage by eligible after-tax assets, not "mortgage paid" as incorrectly labeled in the dark mockup. A crossover marker must sit at the actual scenario intersection; the generated placement is not authoritative.

### Paired themes

| Token role | Light | Dark |
| --- | --- | --- |
| Canvas | Bone #F4F1E9 | Carbon #111014 |
| Surface | Chalk #FFFEF9 | Graphite #1C1A21 |
| Primary text | Ink #17151B | Bone #F4F1E9 |
| Signal / commitment series | Orange #ED4B18 | Hot orange #FF784F |
| Asset / scenario series | Violet #6435D7 | Light violet #B49AFF |
| Selection / action fill | Acid yellow #E5EA36 | Acid yellow #E5EA36 |

These are the selected semantic colors, implemented in `packages/ui/tokens.stylex.ts`; verify contrast at each actual text size. Acid yellow takes dark text; small orange labels may need darker light-mode variants. Errors use a distinct danger token and explicit language/iconography; orange does not imply danger. Keep chart-series meaning identical across themes. Follow system color-scheme settings, including live changes. No in-app theme toggle or persisted override. Theme charts, tooltips, empty states, forms, and focus indicators together rather than inverting only the page background.

Use subtle grid registration marks, tiny technical labels, crisp rules, and occasional clipped corners as accents. Keep the majority of the screen calm and readable. No scanlines over content, glitch typography, fake terminal output, blur-heavy neon, arbitrary coordinates, or full-screen perpetual animation. Avoid giant colored metric cards; let type and visualization create emphasis.

### Typography

The font families and roles are locked for the first implementation:

| Role | Family | Weight/use |
| --- | --- | --- |
| Hero amounts | Anton | Regular 400; large amounts and a few major metrics only; no synthetic bold |
| Headings | Space Grotesk | 500–700; page titles, section headings, prominent action labels |
| UI and chart labels | Inter | 400–600; body, forms, navigation, axes, tooltips, tables; tabular numbers for financial columns |
| Technical metadata | IBM Plex Mono | 400–500; timestamps, source labels, sparse annotations |

Use exact pinned, self-hosted font assets with upstream licenses retained. Do not make runtime requests to third-party font CDNs. Pin file hashes and source revisions in the asset manifest when vendoring fonts; font binaries are now vendored under public/fonts with hashes and licenses. Load only used weights/subsets, preload the critical UI and hero faces, and defer secondary metadata fonts when appropriate. Do not falsely claim the raster mockups use these exact font files.

Use fixed digit cells for Anton number reels rather than assuming OpenType tabular support. Keep signs, separators, and currency symbols stable; handle changing digit counts and negative values. Condensed display type must not spread to body text or dense chart labels. Reserve dimensions and measure final loaded fonts to prevent shifting charts. All text is DOM-rendered, including axes, legends, annotations, and tooltips. No GPU text, font atlases, or glyph font baking. Include needed currency symbols, minus signs, punctuation, and locale characters in self-hosted font subsets. No synthetic stretching to imitate the mockups.

Font sources: [Anton](https://fonts.google.com/specimen/Anton), [Space Grotesk](https://github.com/floriankarsten/space-grotesk), [Inter](https://rsms.me/inter/), [IBM Plex](https://github.com/IBM/plex).

### Signature visualizations

1. **Mortgage convergence:** a generous plot with direct line labels, explicit present marker, dashed future paths, labeled scenario range, and inspectable crossover points. At the present marker, asset and mortgage values equal the summary metrics. Different scenarios may never cross. A range of assumptions is not a confidence interval. For a fixed mortgage schedule, do not draw an arbitrary uncertainty ribbon around its balance.
2. **Paycheck flow:** a proportional three-way alluvial diagram explaining reserved obligations, savings, and spendable funds. Preserve conservation of money and provide an equivalent labeled stacked bar on constrained screens or in reduced-detail mode. Future additional categories must partition, not duplicate, the available amount.
3. **Spending rhythm:** a daily heatmap and optional bar series aligned to the actual pay-period length, which may vary. Distinguish missing data from zero spending and planned dates from observed dates. Avoid calendar graphics that accidentally imply every period is two weeks.

Make chart inspection feel excellent: linked hover/focus, touch tap-to-pin, period selection, scenario comparison, and concise exact-value tooltips. Tooltips stay within the viewport and can be dismissed without hover. Offer a chart-focused expansion on mobile rather than squeezing multiple dense charts into the first screen. Labels and an accessible data view remain available with GPU rendering disabled. Rich motion should explain user-driven changes and settle quickly.

## Information architecture

- Overview: current pay period, safe-to-spend, next review, goal progress, data freshness.
- Budget: pay-period allocations, upcoming obligations, category actuals, proposed target adjustments.
- Goals: debt, reserves, mortgage coverage, configurable investment targets.
- Portfolio: positions, independent tax lots, concentration, quotes, opportunity watchlist.
- Scenarios: isolated assumptions, comparisons, saved plans, explicit application to live settings.
- Reviews: paycheck reconciliation and month-end savings allocation; reachable from relevant actions and navigation.
- Settings: household roles, provider connections, approved agents, notification detail, devices, backups.

Desktop navigation follows Current’s restrained left rail. The implemented canonical routes are Plan, Investments, Mortgage, Paycheck reviews, Accounts & activity, and Setup. Historical mockup navigation is not a mandate to add routes. Keep short mobile labels and no left-edge colored active border on bottom navigation. Do not shrink navigation or charts until labels become illegible.

## Overview hierarchy

1. Pay-period dates, next expected payday, last successful sync, and freshness state.
2. Safe-to-spend through the next payday, with a visible explanation of deductions and reservations.
3. Highest-priority review or material alert. Show a calm empty state when none exists.
4. Goal coverage and debt progress, with access to calculation details.
5. Allocation and portfolio detail. Month-end allocation appears as a distinct review when due.

Mobile preserves this order in one column. Prioritize a useful first screen instead of fitting every desktop module above the fold. Unknown or incomplete inputs show an explanation, never a fabricated zero or reassuring status.

## Two review cycles

### Paycheck review

A confirmed paycheck deposit triggers an idempotent review. Reconcile expected and actual income, handle split/early/late deposits, fund obligations through the next payday, and expose flexible spending and available savings. Pay frequency is configurable by income source. Bonuses and transfers must not silently become ordinary paycheck events.

Monthly and annual obligations retain their true due dates and are funded across pay periods. Account for pending card obligations without counting both a purchase and its payment as spending. Historical underspending informs proposed budget tuning; accepting new targets is separate from reconciliation.

### Month-end allocation

Review excess savings after protecting reserves, earmarked goals, and unpaid obligations. Propose allocations toward configured debt, mortgage, retirement, and investment goals. Show rationale, before/after goal progress, and the unallocated remainder. Track proposed, approved, and confirmed allocations separately; an approved plan is not an executed transfer or purchase. Prevent the same cash from funding multiple opportunities.

## Visualization rules

- Mortgage coverage uses eligible after-tax liquid assets divided by mortgage payoff balance. Show exclusions and assumptions. A zero payoff balance is a completed goal, not a divide-by-zero percentage.
- Plot observed values with solid lines and future scenarios with dashed lines from a clearly marked as-of date. Future mortgage values are projections too. Label currency, units, time range, and data source.
- Scenario bands must identify their methodology. Bear/base/strong paths are assumptions, not probabilities or promises.
- Charts and summary values must agree at the same timestamp. Do not reuse generated board totals or curve shapes as test expectations.
- Prefer labeled bars for allocation comparison. Use rings only for a meaningful part-to-whole relationship; do not invent a remainder to fill the graphic.
- Distinguish actual balance, reserved cash, planned investment, and confirmed investment visually and semantically.
- Never rely only on color. Supply patterns/labels, keyboard inspection, summaries, and accessible data tables.
- Show stale prices and suppress price-sensitive actionable alerts when inputs are too old or incomplete. Support slower free feeds explicitly.

## Interaction and visual foundations

Use semantic surfaces, text, border, accent, success, warning, danger, and chart tokens. The candidate hex values are exploratory; verify contrast before use. Use an approximately 4px spacing scale, tabular financial numerals, legible labels, and at least 44px primary touch targets. Support 320px mobile through wide desktop layouts, 200% zoom, large text, safe areas, and keyboard focus without page-level horizontal overflow.

### iPad and adaptive layouts

iPad is a first-class design and verification target. Size layouts by available CSS width, not device detection: compact below 640px; medium 640–899px; tablet 900–1199px; wide 1200px and above. Use component/container constraints within these ranges rather than assuming every panel gets the full viewport. iPad portrait, landscape, Split View, and resizable windows can cross several ranges.

- Compact: one content column, concise navigation, chart expansion, and individually floating, dismissible Patch controls. Preserve native page scrolling.
- Medium: compact navigation rail only when space permits; stacked primary visualization with a two-column summary grid. Patch controls reflow around available space without enclosing chat in a giant panel.
- Tablet: touch-friendly navigation rail, a generous primary chart, and a secondary column where content fits. Patch and floating controls use available space; do not squeeze three columns into tablet width.
- Wide: full navigation and contextual panels, subject to minimum readable chart widths. A wide iPad still receives touch-sized controls and no hover-only actions.

The [iPad exploration board](docs/design/07-ipad-light-dark.png) establishes light portrait and dark landscape layouts with a contextual assistant. Its generated aspect-ratio captions and exact chart labels are not specifications. Realize paired light/dark iPad compositions at 820×1180 portrait and 1180×820 landscape, plus large-tablet 1024×1366 and 1366×1024. Verify narrow tablet windows at 375px, 507px, and 639px as well as breakpoint boundaries; these are CSS viewport fixtures, not claims about every device's physical resolution. Dedicated responsive implementation and verification remain required.

Use at least 44px touch targets, tap-to-pin chart inspection, explicit dismiss actions, and keyboard/trackpad focus parity. Nothing requires hover. Account for safe-area insets, browser chrome, orientation changes, and the visual viewport when the on-screen keyboard opens. Reflow the assistant, Patch, tooltips, and anchored highlights without hiding the focused field or primary action; reset stale target geometry after resize. Do not require landscape orientation.

Verify Safari and installed PWA behavior on an actual iPad: portrait/landscape, multitasking resize, touch scrolling with linked charts, keyboard appearance, reduced motion, both themes, and pet plus speech contention. Feature-detect GPU capabilities and exercise the useful fallback. Document measured performance and any untested device behavior; desktop emulation alone does not establish iPad readiness.

Motion is a first-class product feature: rich, connected, and responsive to actual data and user intent. Follow the motion contract below. TypeGPU enhancements must have useful DOM/SVG/Canvas fallbacks. Avoid fabricated market activity, fake precision, trading-terminal density, excessive glass effects, and ornamental 3D money.

Fate handles server-backed views and mutations. Koota handles temporary interaction and visualization state. Shared exact-arithmetic domain functions remain authoritative; GPU output is never the financial ledger. Scope client caches to identity and clear them when accounts change.

## Component and rendering architecture

Choose StyleX for the DOM component system: compiled CSS, typed semantic tokens, light/dark themes, responsive rules, and CSS keyframes. Build custom financial components over accessible headless primitives for dialogs, menus, tabs, and other complex controls. Shadcn is a useful open-source component reference, not the default dashboard styling or chart layer; adapting selected source is optional, and there is no need to add a second styling system just to use its visual defaults. Verify the StyleX compiler with vinext's client/server build before expanding the component set.

No direct D3 use. Build explicit tested scales, ticks, curve/flow layouts, and picking logic, keeping the math independent of the renderer. GPU computation is for geometry, interpolation, rendering, and exploratory workloads; authoritative financial arithmetic stays exact and reproducible.

Data path: authorized server event -> validated/reconciled Fate record -> versioned visualization snapshot -> Koota entities and systems -> TypeGPU buffers and rendering. Koota owns current/target geometry, transition phase, selection, visibility, and dirty flags. Avoid duplicating mutable financial truth in ECS. React renders semantic UI at data/event boundaries; it does not rerender on every animation frame. Use a shared visual scheduler with explicit teardown and resource ownership.

Use WebGPU canvas for curves, ribbons, marks, vector fills/strokes, and their reactive lighting. Keep all text, controls, forms, amounts, axes, legends, annotations, and tooltips in the DOM. Coordinate DOM label placement with chart scales and viewport geometry; do not update every label each animation frame. Synchronize CSS and GPU tokens through a single typed token source and explicit color-space conversion. Multiple canvases must share scheduling and, where supported, one GPU device and reusable resources; each canvas retains its own presentation context. Benchmark this against a single canvas with scissored chart regions before choosing the default, keeping mobile scroll/compositing alignment correct. Rendering should invalidate on input or data changes and sleep once visible transitions settle.

### Demand rendering across surfaces

Use one application-owned render coordinator rather than a permanent loop per canvas. Each chart registers a surface entity in Koota. Candidate traits: surface handle, route activity, viewport visibility, dimensions/DPR, resource readiness, current/target data version, dirty-reason mask, active interaction, transition deadline, priority, and quality tier. These are design concepts, not assumed built-in Koota APIs.

The coordinator accepts explicit invalidation reasons: data, pointer/keyboard input, resize, theme, DOM-label layout, visibility, device restoration, and effect start/end. Coalesce invalidations into at most one outstanding requestAnimationFrame callback. On a frame, consume a snapshot of work so events arriving during rendering cannot be lost; update only relevant ECS systems, upload changed geometry, and draw eligible surfaces. Request another frame only while eligible surfaces still have active interaction, unfinished motion, or newly dirty content. Timers and server events wake the coordinator without an idle polling loop.

Separate data ingestion from presentation eligibility. Hidden/off-route surfaces retain the latest authorized state and data version but perform no GPU uploads or draws. On re-entry, prepare current geometry and draw once, or use a short entrance transition; never replay all missed events. Visibility uses route state, document visibility, viewport intersection, zero-size detection, and explicit blocking overlays where known. Intersection alone does not prove an element is visually unobscured.

Prioritize the actively manipulated chart, then visible linked outcomes, then other visible updates. Defer background preparation and lower nonessential effect density when budget is tight. Preserve coherent timestamps across linked values, labels, and plots; quality degradation must not make a stale panel appear current. Never prevent native mobile scrolling in order to sustain chart frame rate. Use deliberate touch gestures and keep scroll handling passive where possible.

Keep pipeline caches and reusable buffers at renderer scope, per-surface targets at surface scope, and cleanup explicit. Unmounted surfaces unregister, cancel pending work, and release private references. Bound the resources retained for suspended views. Acquire presentation textures only for canvases actually drawn that frame. If sharing one canvas, account for clearing/repainting unchanged regions when the presentation surface is redrawn; do not assume the swapchain preserves those pixels. Use retained offscreen targets only when their memory cost is justified.

### Explicit state transitions

Use small typed transition functions driven by events, with Koota storing presentation state and running the resulting systems. Model lifecycle (unmounted, preparing, ready, suspended, recovering, disposed) separately from activity flags (dirty, interacting, animating); an active drag and data transition can overlap. Document entry/exit work and cancellation. Transition tests cover hide during drag, navigation during animation, late async preparation, device loss, logout, and restoration. Scene state machines do not own financial rules or authorization.

Koota is an ECS/state toolkit, not a built-in hierarchical statechart interpreter. Do not recreate a general XState-like runtime inside it. Start with explicit small machines. Consider a dedicated statechart library only if nested workflow semantics, cancellation, or tooling measurably improve a specific workflow; this is an optional design choice, not an added dependency.

### Navigation and local view state

Vinext remains the owner of canonical URLs, browser back/forward, refresh restoration, and notification deep links. Route changes feed surface eligibility into the coordinator. In-memory navigation can help an isolated chart explorer, modal drill-down, or scenario workspace retain local transitions. Wouter provides a memory-location facility, but it is optional and does not schedule frames or cull canvases. Prefer a simple Koota selection/view trait when that is enough. Avoid two routers owning the same URL, and keep meaningful shareable state in the canonical route rather than only in memory. In-memory hidden panels must still obey suspension and resource budgets.

References: [Koota](https://github.com/pmndrs/koota), [Wouter memory location](https://github.com/molefrog/wouter#the-list-of-methods-available).

### Glyph / Slug vector rendering

The selected direction is a generalized multicolor SVG/vector layer built on
pmndrs/glyph's existing Slug and TypeGPU infrastructure, animated from Koota
presentation data. The user authored Glyph and confirmed icon rendering already
exists and the SVG capability can be completed. Inspect the current source and
Slughorn's vector/composite implementation to identify the remaining work rather
than treating the whole direction as an unproven selection question.

Implement ordered colored paths, transforms, fills, gradients, stroke geometry,
clipping and chart picking in explicit increments. Reuse normalized curve data
and coverage shaders; separate geometry changes from paint/transform animation.
Measure quality, antialiasing, upload costs, frame budgets and mobile contention.
Pin tested code and licenses. Unsupported SVG features need explicit handling;
this is an implementation scope contract, not a reason to abandon the renderer.
Keep all text in DOM and retain accessible data/fallback rendering.

### Reactive material and light

Use subtle sheen, rim highlights, and traveling glints to connect the event choreography across DOM and GPU surfaces. This is a required part of Current / Afterhours, missing from the static concept boards. Effects communicate an update, a selected relationship, or an interaction; they do not imply extra market events or confirmed transfers.

- **Arrival:** a soft, localized rim highlight marks the affected source panel when confirmed data arrives. Keep the rest of the dashboard still.
- **Propagation:** a narrow glint follows the changed chart path or allocation ribbon toward its related outcome. Limit to affected geometry; keep quantitative line width and curve shape unchanged.
- **Settlement:** a restrained sheen crosses the outcome surface once as its displayed value settles, then fades. Preserve text contrast and chart readability throughout.
- **Interaction:** hover/focus may reveal a static edge highlight; dragging can give the selected curve a localized light response. Keyboard and touch receive equivalent focus/selection cues. Continuous pointer-follow lighting is optional only after profiling and must not trigger React renders.

Initial timing targets: rim arrival 120–180ms, propagation 250–450ms, settlement 180–280ms, fitting within the parent event's total choreography rather than adding another long sequence. New updates retarget/coalesce the existing sequence instead of stacking flashes. Use one shared event timestamp and phase model across CSS and shader effects.

For CSS, use clipped, pointer-events-none pseudo-elements with fixed gradient artwork, animating transform and opacity. Construct border highlights without continuously animating shadows, blur radii, gradient stops, or mask geometry. Limit promoted layers and remove temporary will-change hints after settling; verify actual compositing rather than assuming it.

For TypeGPU, shade a low-intensity highlight using path position/tangent, edge distance or coverage, and event phase. Prefer the existing vector pass; do not introduce full-screen bloom/postprocessing for these accents. Glints are an overlay of lighting, never a substitute for data marks or an encoded measure. Avoid screen-wide light sweeps.

Light mode uses a subtle warm/neutral specular streak plus a slightly darker edge for visible relief on chalk surfaces. Dark mode uses a narrow brighter edge and restrained violet/orange spill. Both modes should read as one material system; never wash out text, alter error semantics, or rely on light alone to indicate an update.

Reduced motion replaces moving glints and sheens with a brief static border/contrast cue. Off mode has static state changes only. No idle shimmering, repetitive flashing, hidden-tab lighting, or unbounded particle trails. Profile overlap with chart interpolation, digit reels, and mobile scrolling under bursty data.

### Measured budgets

These are engineering targets to measure, not current benchmark claims:

- Aim for stable 60fps on representative mobile hardware during interaction (16.7ms frame budget); support 120Hz when headroom exists. Tune CPU and GPU budgets from traces, keeping main-thread animation work near or below 4ms/frame under the target fixture.
- No React commits per animation frame, no per-frame font shaping, no unbounded buffer allocations, and no GPU readback in the ordinary interaction loop. Batch geometry updates and buffer uploads, reuse allocations, and decimate long histories without losing meaningful extrema.
- Start with an adaptive canvas device-pixel-ratio cap of 2, adjustable from measurements. Reduce sample density and effect detail before sacrificing labels or input responsiveness. Bound visible charts, memory, and event queues.
- Pause hidden/offscreen animation and suspend work on background tabs. Resume from the latest state rather than replaying elapsed time. Dispose resources on navigation/logout; handle GPU device loss and unsupported WebGPU with a useful fallback.
- Respect prefers-reduced-motion and offer Full / Reduced / Off. Reduced uses short fades or direct updates, eliminates traveling tracers and rolling digits, and preserves causal highlighting. Off has no continuous rendering between data/input changes. Do not rely on unsupported battery APIs for adaptation.
- Record frame pacing, long tasks, interaction latency, draw/upload counts, and memory over a sustained session with live-like synthetic events. Exercise bursts, delayed/out-of-order events, reconnect, resizing, both themes, long amounts, and mobile scrolling. Profile CSS compositor behavior and font-load layout shift separately.
- First motion prototype must show the same fixture across DOM amounts, GPU charts, and the accessible table. Demonstrate paycheck choreography, scenario manipulation, a real-shaped quote event, reduced motion, and the WebGPU fallback before adding more effects.
- Include at least three independently invalidated chart surfaces in scheduler verification. Assert zero app-scheduled animation frames and GPU submissions after settling, no offscreen draws/uploads on data arrival, one coalesced wake-up for a synchronous burst, no duplicate loops across mount/unmount, and correct newest-version rendering after re-entry. Compare shared-device multiple canvases against one scissored canvas on real mobile hardware; record memory, scrolling, label alignment, and frame pacing before choosing.

Animation implementation reference: [High-performance CSS animation](https://web.dev/articles/animations-guide).

## Access, offline, and notifications

Cloudflare Access gates online entry with configurable identity providers; application authorization maps verified identities to roles. Read-only users may inspect and explore temporary scenarios. Mutation controls reflect permissions, and the server enforces those permissions independently. Agents receive individually approved read/import/projection/planning scopes with audit history.

Offline snapshots are encrypted by default and show an as-of timestamp. Passkey-backed key unlock is preferred where supported, with an explicit recovery/fallback design to be tested on real devices. Do not store an automatically usable plaintext decryption secret alongside the snapshot. New server data requires a valid authenticated session. Offline revocation cannot erase already downloaded data immediately.

Push is evaluated server-side and links to the relevant authenticated review. Allow actionable amounts and financial context at the user's chosen detail level, with per-device preferences. Explain that OS notification previews are outside snapshot encryption. Notifications propose reviews or external actions; they never execute trades. Delivery is best-effort and the in-app review inbox remains authoritative.

Required states: loading, empty setup, partial data, stale market data, offline locked/unlocked, expired online session, read-only access, failed import, duplicate import, review pending, approved allocation awaiting confirmation, notification permission denied, and no action needed.

## Built-in educational assistant

Include a household-role-aware assistant that explains facts, teaches financial concepts, and guides the local display through typed semantic actions. It may highlight records, inspect charts, and trigger the approved motion/light vocabulary without gaining record-write permissions. Operator-hosted agent execution and optional on-device speech are the intended direction. All text stays in the DOM.

See [the assistant and companion design](docs/design/assistant.md) for permissions, display-control protocol, interruption behavior, privacy, voice evaluation, and Patch's 3D asset requirements. [Patch concept board](docs/design/06-patch-companion.png). Patch is accepted and must become a fully rigged/skinned 3D character; the rigged asset is integrated; browser neural speech is under verification.

## First implementation and validation

Build the flow paycheck deposit -> reconciliation -> pay-period budget -> savings allocation -> review notification, then the distinct month-end goal allocation flow. Include a read-only household role and scoped agent behavior from the start without embedding personal identities.

Use a fictional fixture where available funds of $3,580 are allocated to $1,940 of reserved obligations, $360 of savings, and $1,280 of remaining variable spending. The mortgage example uses $84,000 eligible after-tax assets and a $200,000 balance, yielding 42% coverage. The separate $720 month-end surplus is an independent scenario, not an amount to add to the pay-period fixture.

Before declaring the UI ready, verify arithmetic and period boundaries, pending/posted transitions, duplicate reviews, authorization, import rollback/reconciliation, chart-summary agreement, reduced motion, keyboard and screen-reader access, both themes, mobile touch behavior, encrypted offline unlock, session expiry, notification deep links, and backup restoration. Use real-device PWA/push tests; generated mockups do not demonstrate browser compatibility.

## Remaining verification

Current / Afterhours and the four font roles are settled. Font assets and licenses are vendored; verify rendering and layout stability, not font selection. Native-device passkey recovery, push, GPU/voice contention, and encrypted offline behavior require device evidence. These are implementation gates, not reasons to reopen the visual direction.

## Settled product composition

Yacht Club is a playful name for taking control of ordinary household finances, not a nautical brand. No anchor or yacht motifs. Follow image mockups with reusable primitive/component work before composing pages. Repeat the Page / Section / Group / Item layout grammar at each scale; avoid bespoke text piles. Engineering findings, milestones and component demos belong in development tooling, not the household product. See docs/engineering/DECISIONS.md and docs/design/ONBOARDING.md.
