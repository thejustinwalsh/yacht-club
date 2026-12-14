# Saved plan composition

Reference: `05-current-afterhours-dark.png`, with the pay-period hero and compact
supporting panels interpreted for the connected `/plan` route. Board 05 is the
approved dark benchmark; its values and labels remain illustrative, not product
data.

The `/plan` route composes the saved household strategy with confirmed paycheck
activity, mortgage payoff, selected after-tax investment coverage and month-end
review. Each region uses its authorized records; missing or stale evidence stays
explicit. It is not yet complete visual parity with the board. In particular,
the board's illustrative asset-growth/crossover curve is not a prediction supplied
by the current records and must not be fabricated.

## Visual contract

October 3 density correction: keep the desktop hero near 160px, mortgage
composition near 300px, and supporting chart row near 240px when the saved
records permit. These are content budgets, not clipped fixed heights. Move the
mortgage outcome rail to the left of its plot, as in board 05; reduce repeated
totals and overview explanations. Use short action labels to reach detail pages.
Keep exact amounts, uncertainty and interaction labels. Phones retain a readable
linear stream; narrower cards reflow rather than shrinking or hiding values. Scheduled payoff details remain on Mortgage; Plan emphasizes the planned payoff and savings. Desktop hero measured 130px, mortgage 338px and paired charts 269px on the synthetic fixture. Both primary TypeGPU and separate fallback checks passed; native iPad remains unverified.

- The primary mortgage region follows board 05's narrow metric rail and dominant
  orange/violet plot: about 12rem for current amounts and payoff outcomes, the remaining width for
  the chart, with 16px between them. Below 42rem of available width, current
  amounts sit above the plot. The plot keeps a useful 240px height on phones.
  Current eligible mortgage funds form a clearly labeled constant benchmark
  against the saved repayment schedule. This is not future asset growth: no
  return path or uncertainty bands exist without explicit saved assumptions.
  Only current, matching strategy/statement evidence may supply the benchmark;
  otherwise retain the payoff plot and actionable coverage state. One shared
  Koota inspection surface projects onto the lines, with a bounded anchored
  popover and exact DOM data table. Actual TypeGPU draws on connected `/plan`
  must be verified separately from the SVG fallback.

- Preserve the hero amount as the primary reading target, an orange leading
  rule, restrained source/status metadata and subordinate reserved/payday values.
- Use Anton for the primary amount, Space Grotesk for supporting values/headings,
  Inter for explanations and controls, IBM Plex Mono for metadata. Keep explicit
  currency identification and exact saved amounts; missing values stay unknown.
- The source board suggests roughly 24px card insets and 16–24px panel gaps.
  These are estimates reconciled with existing tokens, not exact raster measurements.
- Compose `HouseholdShell` → period/freshness strip → `SavedPlanSummary` and the
  paycheck-review prompt → mortgage freedom with eligible coverage → paired
  allocation/spending rhythm (or allocation/budget when spending is unavailable) →
  ranked investment signals → month-end review and reserve summary. Provider health
  stays subordinate to this sequence. Editors and detailed breakdowns belong on
  `/budget`, `/mortgages`, `/investments`, `/accounts` and the review routes.
  Phone follows the same semantic stream, without desktop packing.
- Paired charts align their outer edges at wide widths. The review callout keeps
  its natural height; never stretch an empty status to fill the hero row. Compact signal copy
  retains stale/missing evidence, exact accessible timestamps and the existing
  holding/rule deep link; warnings and refresh failures remain actionable.
- Supporting charts use the shared compact ChartFrame density: 16px insets and
  8px related gaps. Plan has no data accordions or payment editor. Exact tables
  remain on the detail routes, with sticky-header CSV controls.
- Keep the saved-snapshot and expected-pay limitations next to the summary.
  Exact chart inspection remains pointer/keyboard accessible. Concise state labels
  replace repeated explanations; a detail link leads to configuration and tables.
- Reuse the demand-rendered TypeGPU allocation and scoped Koota selection. No
  values, financial meaning, data freshness or chart activity are invented.

The allocation source and destination caps meet the exact projected ribbon
boundaries in both TypeGPU/Slug and the separate SVG fallback. The DOM source
amount is labeled Allocated: it is the sum of the represented assignments, not
an inferred gross paycheck. Parent bands remain visible when a category expands.
Endpoint labels use quiet, touch-sized inspection controls rather than a bright
button stack. Coverage configuration shares the mortgage tools row; expanding
it gives the editor full width without clipping its inputs. Its closed state
retains a concise estimate, stale or unavailable status.

## Acceptance and limitations

The `/budget` detail route begins with a 240px custom segmented ring and a quiet category
key, before editable policy rows. At wide widths the ring has a 15rem column;
below 30rem the composition stacks. The ring answers where this paycheck
window's planned cash allocations go, rather than illustrating actual spending.
Known obligation reservations and matching budget rules merge through the
existing domain preview so the same bill is counted once. Fixed rules resolve
per scheduled occurrence; percentages require their confirmed income basis.
For overlapping reviewed paychecks, the explicit window and confirmed pay bases
match the household aggregate shown above. Only effective reviews in that window
supply bases; missing gross pay remains unknown. Otherwise the selected paycheck
or setup preview supplies the window. Payroll withholding stays outside the cash ring.
Incomplete totals are labeled known amounts, never zero-filled. Before the first
saved allocation policy, show known in-period commitments and retain the Add an
allocation action. With no known commitments, show a neutral empty ring and an
unknown amount, without inventing a saved revision or default allocation. This ring is a
new user-requested encoding using board 05's palette/type hierarchy, not a copy
of its illustrative accounting. Scoped Koota inspection links the ring and key;
the shared demand TypeGPU/Slug renderer draws arcs, DOM retains exact amounts,
and the same projected paths provide a separately verified SVG fallback.
Period data uses the standard sticky-header table with CSV copy/export icons.
Pinning a ring segment or category key reveals its saved allocation rows under
the graph, using the same Koota scope. Hover and keyboard inspection never
rearrange editable rows. All allocations or Escape clears the pinned choice.
Known bill commitments without a duplicate strategy rule lead to their saved
setup source. The full policy table remains available regardless of selection.

Plan uses a compact 160px version of the same budget projection and selection
behavior. Category selections do not mount policy editors on Plan. `/budget`
contains allocation editing, commitments, reserves and credit-card payoff.
`/mortgages` owns comparisons, coverage configuration and payment schedules.
The setup-preview allocation flow separates bill reservations, saved budget
targets and remaining cash using the existing exact domain projection.

Credit-card payoff is a supporting composition on `/budget`. Borrow
board 05's compact chart density and board 15's legible balance line, without
duplicating the dominant mortgage panel. Account and statement action precede an
Anton balance, quiet APR/minimum/due terms, a 180px orange balance plot, then the
saved budget's payment/interest/outcome. Narrow cards keep two-column metrics and
the same reading order. Only the authorized server schedule supplies points;
finite payment schedules stop above zero when a balance remains. Unknown dates,
stale strategy evidence and missing statements produce actionable states, never
a fabricated curve. Shared Koota inspection projects onto this geometry, and
TypeGPU/Slug draws one continuous stroke with finite lighting; SVG is a distinct
fallback. Exact schedule data uses the shared sticky header and CSV icons.

Compare `/plan` captures at 390 phone, 820 portrait iPad, 1180 landscape iPad,
and 1440 desktop in both system themes. Verify summary values against the
authorized saved record, period/freshness labels, review state, chart selection/
data access, source labels, container reflow and reduced motion. The shared
responsive harness checks geometry; inspect images separately.

Intentional differences: actual configured commitments and available activity,
explicit ISO currency, current released routes, floating Patch instead of the
historical mockup's enclosed panel, and no fabricated asset growth or crossover.
Native iPad Safari/PWA/keyboard verification and full reference parity remain
outstanding.

## Paycheck review companion surface

`/paycheck-reviews` uses the review half of board08 for amount hierarchy and the
existing allocation visualization. Outstanding deposits/reviews precede completed
history. History stays separately identifiable; a completed-only inbox does not
claim that those paychecks still need review. The selected review starts with a
full-width summary, then compact allocation and completed-period activity as
aligned peers at wide widths. An unapplied budget revision follows as a distinct
decision; it does not overwrite the recorded review preview. Phone preserves this
order as a linear stream. The summary layout responds to its container;
viewport-fit alone does not establish that amounts and labels do not overlap.
Normal selection focuses the active review; returning to the inbox must focus the
newly mounted originating control, not a detached element reference. Preserve push
deep-link behavior, authorization, immutable review data, and exact amounts.
