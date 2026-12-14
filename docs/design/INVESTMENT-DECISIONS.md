# Investment decision components

## Selected holding market evidence — October 2, 2026

Boards 10 (holding decision) and 05 (graph-led hierarchy) remain the reference.
The selected holding's existing receipt-backed recorded-price graph follows its
observed price, ladder and rule, before sale comparison and the portfolio mix.
Within that evidence block the graph occupies an existing quiet Surface with
16px insets, before the source-management disclosure. The single source component retains its asset/currency identity,
mapping controls, source/freshness labels and focus handoff. Estimated spacing:
12px between evidence groups; the existing 200px plot remains useful at narrow
widths, with DOM exact values and its line-anchored Koota inspection.

This is collected market evidence for the linked instrument, not a performance
curve or backfilled account history. A singleton remains one point; collection
gaps remain gaps. Missing mappings do not create a substitute chart. Paused
collection retains recorded observations and failed requests retain their
explicit status. Phone preserves this semantic order; no second source fetch,
separate selection owner, credentials or financial mutation is introduced.

Acceptance: the synthetic Robinhood activation/source/history journey checks
source focus, persisted receipt values, chart-before-sale composition, TypeGPU
draws, line inspection and complete CSV at 1180/820/390 in paired themes.
Native iPad and private source coverage remain separate gates.

## Connected holdings graph contract — October 2, 2026

Board [10](10-investment-decisions.png), desktop holding region and phone stream,
remains the reference: selected price/value/basis/gain, then ladder and rule as
peers. The holding mix is a compact supporting graph **after** that decision,
before editable evidence. It does not replace the price ladder or become a
second navigation rail. Estimate: 16px insets, 8px internal gaps, a 48px plot
with a reserved 24px inspection row, wrapping 44px legend targets. Phone uses
the same semantic order; no fixed card height or clipped labels.

Authorized lot summaries -> exact single-currency domain aggregation -> shared
Koota inspection/selection -> custom Slug/TypeGPU geometry. The graph partitions
only currently priced value, not total wealth. Stale/missing prices stay unknown;
other currencies are counted separately with no implicit FX. Exact values and
all holdings remain in the shared sticky-header CSV table. Selecting a segment
opens the existing holding decision; the bounded Other group expands its actual
holdings. No financial operation or new provider read is added.

Acceptance requires actual GPU draws on the connected Investments route,
matching SVG fallback geometry, exact source/table totals, pointer and keyboard
selection, settled/hidden draw suspension, and direct 1180/820/390 captures
compared with board 10 in both themes. Desktop emulation is not native iPad proof.
The historical initial-slice notes below predate connected receipt-backed market
history and current tax/goal integrations; they are not current scope limits.

## Goal-aware sale comparison contract — October 2, 2026

Reference: board [10](10-investment-decisions.png), 1536×1024 composition and
phone stream; board [11](11-saved-investment-decisions.png) contributes only the
compact immutable evidence/history treatment. The later sale-planning decision
makes comparison the primary next block after the selected lot, observed price,
and any rule. Place it before the holding mix, management controls, evidence,
and optional decision journal. It must render for a selected lot without a rule
and for a rule that is not met whenever its quote is fresh.

Keep one compact comparison surface with a blank exact quantity field, planned
date and explicit fees. Whole lot is a separate action. A currently met rule may
fill its quantity through a clearly named preset; its trigger remains a review
condition, never a recommendation. On phone, controls and outcomes form one
linear stream; at narrow container widths, fields stack without clipping. Result
and history are server snapshots. Reader evaluations stay transient; history is
immutable and scoped to the selected lot. Preserve board 10's narrow boundaries,
strong Space Grotesk heading, Inter controls, and restrained Afterhours accents;
omit its unsupported instruction copy and board 11's journal-first hierarchy.

Connected evidence: `explicit-sale-holding-{390,820,1180}.png` and
`explicit-sale-comparison-{390,820,1180}.png` in engineering previews. Root inspected
desktop/phone dark and tablet light against board 10. Exact fractional comparison
works without a rule; the holding ladder actually submits TypeGPU draws at each
width. Inputs and consequences reflow by Surface width, immutable history remains
secondary, and result cards have a consistent gap. This verifies the connected
slice; it does not establish whole-page reference parity or native iPad behavior.

Yacht Club helps a household inspect an observed holding, compare it with a
declared policy, and open a review. It does not trade, move money, tell someone
what to sell, or represent a proposal as an execution. This follows the
product's mortgage freedom, debt reduction, reserve, and goal-driven investing
focus in [DECISIONS.md](../engineering/DECISIONS.md), and the sell-ladder,
tax-lot, concentration, reserve, debt, and mortgage requirements in
[REQUIREMENTS.md](../engineering/REQUIREMENTS.md).

## Truth labels

Every decision surface separates these three kinds of information visibly and
in its DTO boundary.

| Kind     | Meaning                                                              | Examples                                                         | Presentation                                                           |
| -------- | -------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Observed | An immutable manual or imported record, with source and time.        | Asset identity, lot basis, units, received quote.                | Source stamp, timestamp, and freshness state.                          |
| Policy   | A household's saved, versioned rule or priority.                     | A review threshold; a reserve target; a debt or mortgage policy. | “Your policy” label and effective/version metadata.                    |
| Proposed | A review-only comparison derived from observed records and policies. | “Review this lot”; a possible destination comparison.            | “Proposed — no transaction” status; it never changes observed records. |

Absence is also data. A missing quote yields no price, basis multiple, trigger
result, market value, gain, tax, or net-proceeds substitute. A missing tax
assumption yields no tax estimate. A stale quote retains its last observed
amount and timestamp, but must not present a current trigger as satisfied.

## First implementation boundary

The first useful slice is deliberately manual and narrow:

1. An authorized household records an asset identity and immutable lots with
   units, acquisition date, per-unit basis, currency, and provenance.
2. An authorized household records a manual quote with a source label and an
   observed-at instant.
3. The application compares the observed price with a lot's basis and can
   evaluate one configured **price** or **basis-multiple** condition.
4. A satisfied fresh condition opens a review item. The item can explain the
   evidence and compare policy destinations; it cannot create a sell order,
   reserve cash, alter a debt, pay a mortgage, or update an investment account.

There is no price-history chart in this slice. One quote is an observation, not
a trend. A sparkline, return curve, drawdown, volatility score, or performance
claim requires a future history contract with ordered, source-attributed
observations.

The trigger is a review signal, never a command. A user can dismiss or revisit
it, and a later quote produces a new evaluated evidence record rather than
rewriting the former result.

## Proposed data boundary

The following shapes are proposed contract sketches, not current exports. Exact
money, decimal, time, household scope, version, and audit validation belong in
the domain/storage layers before a UI uses them.

```ts
// PROPOSED: serializable, household-scoped DTOs.
type ObservationStamp = Readonly<{
  source: string; // “manual”, never an implied market-data provider
  observedAt: string; // ISO-8601 instant
  recordedAt: string; // ISO-8601 instant
}>;

type ManualLot = Readonly<{
  id: string;
  assetId: string;
  acquiredOn: string; // calendar date
  units: string; // exact positive decimal, never a JS number
  unitBasis: MoneyDto;
  observation: ObservationStamp;
}>;

type ManualQuote = Readonly<{
  assetId: string;
  unitPrice: MoneyDto;
  observation: ObservationStamp;
}>;

type TriggerCondition =
  | Readonly<{ kind: "price-at-or-above"; price: MoneyDto }>
  | Readonly<{ kind: "basis-multiple-at-or-above"; multiple: string }>;

type TriggerEvidence = Readonly<{
  evaluatedAt: string;
  quote: ManualQuote | null;
  lotId: string;
  condition: TriggerCondition;
  result: "met" | "not-met" | "needs-fresh-quote" | "unavailable";
  basisMultiple: string | null;
  reason: string;
}>;
```

`MoneyDto` currencies must match before comparing price and basis. Conversion,
split adjustments, vest withholding, lot disposal history, and partial-sale
quantity are outside this first contract. A `multiple` must be exact decimal
input with a domain-defined scale and comparison rule; browser floating point is
not acceptable.

## Composable UI contracts

These are proposed React contracts. They use the existing primitives rather
than introducing bespoke card, amount, or form systems:
[`ReviewCard`](../../packages/ui/financial.tsx),
[`KeyValue`](../../packages/ui/financial.tsx),
[`FieldGroup`](../../packages/ui/setup.tsx),
[`Field`](../../packages/ui/field.tsx),
[`MoneyField`](../../packages/ui/money-field.tsx),
[`Amount`](../../packages/ui/amount.tsx),
[`Timestamp`](../../packages/ui/timestamp.tsx), and
[`Status`](../../packages/ui/status.tsx).

```tsx
// PROPOSED: present observed data only; no graph or implied performance result.
type HoldingSummaryProps = {
  asset: { id: string; label: string; symbol?: string };
  quote: ManualQuote | null;
  quoteState: "fresh" | "stale" | "unavailable";
  lots: readonly ManualLot[];
  evidence: readonly TriggerEvidence[];
  onInspectLot?(lotId: string): void;
};

// PROPOSED: semantic <details> or a labelled section containing a <dl>.
type LotDisclosureProps = {
  lots: readonly ManualLot[];
  quote: ManualQuote | null;
  evidenceByLotId: ReadonlyMap<string, TriggerEvidence>;
  quoteState: "fresh" | "stale" | "unavailable";
};

// PROPOSED: controlled policy editor. It persists through an authorized caller.
type TriggerConditionEditorProps = {
  value: TriggerCondition | null;
  currency: string;
  policyVersion: number | null;
  readOnly?: boolean;
  pending?: boolean;
  onChange(value: TriggerCondition | null): void;
  onSubmit(value: TriggerCondition): Promise<void>;
};

// PROPOSED: read-only proof for one evaluation, never an approval control.
type TriggerEvidenceProps = { evidence: TriggerEvidence };

// PROPOSED: compares declared priorities without asserting an outcome.
type ProposalComparisonProps = {
  source: TriggerEvidence;
  options: readonly ProposalDestination[];
  selectedId: string | null;
  onSelect?(id: string): void;
};
```

### `HoldingSummary`

Use one `ReviewCard` with the asset label, quote freshness status, lot count,
and the current review state. When fresh, show the exact quote and its observed
time using `Amount` and `Timestamp`. When stale, retain the same exact quote
with a warning status and the observed time; use copy such as “Last observed,
not used for a new trigger review.” When unavailable, show “Quote unavailable”
and omit the amount and trigger outcome.

The component may show a fresh basis multiple only next to the specific lot
whose fresh quote and same-currency basis produced it. It must not label that
multiple as return, gain, or sale proceeds.

### `LotDisclosure`

Use a native `<details>` disclosure, or a heading plus a labelled `<dl>`, for
each immutable lot. Each lot exposes:

- acquisition date and provenance;
- exact units and per-unit basis;
- the quote used, its observation time, and freshness;
- the configured condition and its resulting evidence state.

The surface must say “Tax estimate unavailable” unless a future named tax
assumption and lot-specific tax model both exist. It does not infer short- or
long-term treatment from a browser date calculation, apply a tax rate, or show
net proceeds.

### `TriggerConditionEditor`

Compose a `FieldGroup`, a native radio group for the two condition kinds,
`MoneyField` for price, an exact-decimal field for multiple, and
`DecisionActions` with a submit `Button`. Start blank; never choose a threshold
or prefill a multiplier. `readOnly` and `pending` disable writes while keeping
the saved policy visible. Errors come from the authorized domain validation and
remain next to the relevant field and at the form decision area.

The initial editor allows one active condition per policy. A future sell ladder
can reuse the condition editor for ordered rungs, but rungs, sale percentages,
and date/allocation conditions are not silently implied by this UI.

### `TriggerEvidence`

This is a read-only `ReviewCard` or `KeyValue` list that answers four questions:
which lot, which policy version, which quote/basis inputs, and what happened.
It renders these states without reinterpretation:

| Result              | Visible meaning                                            |
| ------------------- | ---------------------------------------------------------- |
| `met`               | “Review condition met from this fresh observed quote.”     |
| `not-met`           | “Review condition not met from this fresh observed quote.” |
| `needs-fresh-quote` | “Last quote is stale; no new trigger result.”              |
| `unavailable`       | “A quote or comparable basis is unavailable.”              |

“Met” opens a review discussion. It never uses imperative trade copy, an
approval affordance, or an execution status.

### `ProposalComparison`

This read-only comparison keeps competing household priorities visible rather
than presenting an investment decision in isolation. Each option is a
`ProposalDestination` with a kind of `mortgage`, `debt`, `reserve`, or
`investing`, a policy label/version, and a state of `supported`, `missing`, or
`out-of-scope`.

```ts
// PROPOSED: a comparison option is policy evidence, not a payment or trade.
type ProposalDestination = Readonly<{
  id: string;
  kind: "mortgage" | "debt" | "reserve" | "investing";
  label: string;
  policyVersion: number | null;
  state: "supported" | "missing" | "out-of-scope";
  rationale: string;
  amount: MoneyDto | null;
  asOf: string | null;
}>;
```

Use `ReviewRow` or `KeyValue` for each option. An amount is shown only when its
underlying policy calculation exists, uses the same currency, and carries an
as-of time. A missing mortgage schedule, debt payoff calculation, reserve
target, or investment policy renders a neutral “Needs policy data” state. This
comparison does not rank options, forecast avoided interest, calculate a debt
payoff, reserve cash, or direct a sale. Selection can support inspection only;
it must not turn a selected option into an applied action.

## Interaction and accessibility

- The summary is a labelled article; disclosures use native `<details>` or
  headings and semantic lists/descriptions.
- Policy editing has native labels, focus-visible controls, 44px targets, and
  `aria-busy`/`aria-readonly` states through the existing form primitives.
- A quote status is text plus `Status` color, never color alone. Observation
  source and timestamp remain in the DOM.
- Keyboard, touch, and screen-reader inspection have the same evidence. If the
  existing scoped selection behavior is used, stable lot IDs bind the summary,
  disclosure, and evidence without changing any financial state.
- Any motion is limited to a finite inspected-state emphasis. Quote arrival or
  trigger evaluation does not animate a price history or imply market movement.

## Explicit later work

The following are requirements, not part of the initial manual review slice:

| Gap                 | Needed before it can appear as a decision value                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sell ladders        | Ordered, versioned rungs; dates, allocations, partial quantities; idempotent evaluation and review lifecycle.                                       |
| Tax estimates       | Immutable disposal/lot identity, corporate actions, jurisdictional assumption sets, holding-period logic, rates, and versioned estimate provenance. |
| Concentration       | Position/exposure groups, issuer/sector/currency/correlation policy, complete portfolio inclusion rules, and fresh/reconciled valuation.            |
| Mortgage comparison | Reconciled balance and component schedule, extra-principal scenario, interest/term calculation, as-of date, and policy version.                     |
| Debt comparison     | Liability terms, balance/minimum/due data, payoff strategy, accrued-interest model, and scenario assumptions.                                       |
| Reserve comparison  | Declared essential-expense policy, reserve target, reconciled eligible cash, and effective-date history.                                            |
| Investment goals    | Household target policy, contribution constraints, account eligibility, and an explicit scenario/proposal boundary.                                 |
| Quotes and history  | Read-only provider adapter, source/delay/freshness metadata, retries, idempotent observations, and a history contract before charts.                |

All of these retain the same rule: observations are read-only, policies are
versioned, and any recommendation remains a reviewable proposal until a human
records an external outcome.
