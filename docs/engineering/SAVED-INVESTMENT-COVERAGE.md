# Saved investment coverage for Plan

Status: **implemented connected slice; full product acceptance remains open.**

The saved `HouseholdStrategy.investmentCoverage` now holds explicit mortgage and
goal IDs plus one selection per lot. Each selection uses either the entire lot
or one named sell rule's current met fraction, a named tax assumption set, and
an exact fee amount or `null` for unknown. Omission preserves the policy during
budget edits; explicit null clears it. Saves use the same strategy revision,
owner authorization, transaction, idempotency receipt and audit boundary.

Plan loads this policy automatically without an investment scenario. It uses
current statement principal, current approved/applicable tax assumptions and
UTC evaluation date, protecting the configured reserve before the mortgage
allocation. It never changes the actual payoff schedule. Duplicate lots,
stale/missing evidence, unknown fees and invalid tax context withhold coverage.
Source records are rechecked in one SQLite transaction after asynchronous
service reads; changed evidence requires refresh rather than mixing revisions.

`verify-saved-investment-coverage.mjs` exercised real synthetic UI saves,
unknown-versus-zero fees, unchanged budget allocations, reload persistence,
exact allocation conservation, and read-only visibility. Phone/tablet-width/
desktop captures were inspected. These do not establish real-device acceptance
or real household/provider connection. Computed coverage now has a shared bounded `investment-coverage` fact consumed by
Patch and the existing MCP `read_saved_plan` tool. The trusted in-process reader
reuses Plan’s evaluator after caller authorization; there is no external
strategy-write tool.
The original design considerations below remain a reference, not a claim that
all proposed fields or broader investment planning capabilities are implemented.

## Settled behavior

- Plan loads the saved household mortgage and its scheduled payoff automatically.
  Investment coverage must compose into that surface without a saved scenario,
  scenario chooser, or save-before-view step.
- Coverage must come from explicit household assumptions. Do not choose an
  arbitrary saved investment experiment or silently select lots, fees, tax rates,
  or asset treatment.
- A sell trigger prompts review. It is not an order, trade, approval, or transfer.
- Missing or incomplete basis, quote, tax, fee, account, or goal evidence remains
  unknown/unavailable. Never coerce unknown to zero.
- Report estimates with their as-of date and evidence revisions. Stale evidence
  cannot support current coverage.

These requirements are recorded in [DECISIONS.md](DECISIONS.md),
[PRODUCTION-PLAN.md](PRODUCTION-PLAN.md), [SALE-PLANNING.md](SALE-PLANNING.md),
and [TAX-STRATEGY.md](TAX-STRATEGY.md).

## Existing contracts to compose

- `createMortgageService().getBook()` and `comparePayoff()` in
  `packages/server/mortgage-service.ts` expose authorized, revisioned mortgage
  facts and the saved-strategy payoff schedule. Use its configured extra
  principal and scheduled payoff; do not introduce a second mortgage input.
- `createInvestmentService().getBook()` in
  `packages/server/investment-service.ts` returns household-scoped immutable
  lots, observations, saved sell rules, tax metadata, and quote evaluation time.
- `evaluateSellRule()` in `packages/domain/src/investment-rules.ts` evaluates
  each user-authored rule against its lot and quote. Its proposal quantity is
  gross-only; `taxEstimate` and `netProceeds` intentionally remain null.
- `prepareMortgageAssetCoverage()` in
  `packages/server/mortgage-asset-coverage-context.ts` validates selected lot,
  metadata and assumption pins, holding evidence, quote currency, and date. Its
  current input is a saved scenario and is not the Plan policy contract.
- `calculatePortfolioSaleCoverage()` in
  `packages/domain/src/portfolio-sale-coverage.ts` performs exact lot-level
  proceeds and tax aggregation with explicit unknown states.
- `calculateGoalCoverage()` in `packages/domain/src/goal-policy.ts` and
  `prepareSaleGoalComparison()` in `packages/server/sale-goal-context.ts` apply
  proceeds to versioned goal and reserve facts. Existing goal coverage treats
  each goal as an alternative use of the same proceeds.
- `TaxAssumptionsService.getBook()` and persisted `TaxLotMetadata` provide
  revisioned inputs. Metadata policy/source IDs are declarations; they do not
  establish that an assumption set was selected, approved, applicable, or
  complete for a sale date.

## Proposed persisted policy shape

Persist one versioned, household-scoped **investment coverage policy** as part
of the shared saved strategy (or an explicitly linked revision). Exact DTO and
storage location require implementation review. At minimum, the record must
state:

- the mortgage goal/reference to which coverage applies;
- whether sale eligibility comes from named sell-rule IDs, named lots, or both;
- eligible household accounts and asset tax profiles, with explicit exclusions;
- how quantity is derived: a rule's saved sell fraction, a specific quantity, or
  another user-authored bounded method;
- an explicit lot-selection policy where a position has multiple tax lots;
- selected tax assumption set ID/revision, or a date-effective account/profile
  mapping to approved sets;
- fee policy: sourced per-order/per-lot fee evidence, or `unknown`;
- a priority/order for coverage destinations, including protected reserve
  treatment and the mortgage target basis;
- the policy revision, actor, effective date, and source/evidence references.

No defaults are implied by omission. Unconfigured accounts, rules, tax sets,
lot-selection policies, fee inputs, and goal allocations stay ineligible or
unknown and must be explained in the result. Do not infer eligibility merely
because a lot or tax-assumption record exists.

The fields above are a proposed minimum, not a settled DTO. In particular, the
household must explicitly choose whether coverage sells only quantities from
currently met triggers or also allows a separately configured coverage sale
plan independent of triggers. Until that policy is represented, do not infer a
sale quantity from total holdings.

## Quantity, fee, and goal semantics

Evaluate saved sell rules independently for status and provenance. If multiple
rules for one lot are met, **do not sum their quantities**: that would count the
same shares more than once. The proposed default handling is to mark that lot's
coverage quantity ambiguous and exclude it until the policy explicitly defines
rule precedence or an aggregation rule. Any chosen rule must cap total selected
quantity at the available lot quantity and preserve exact fixed-point arithmetic.

Fees are not zero unless supported by explicit evidence. The existing mortgage
scenario parser requires a fee amount, but that experiment-only field must not
be copied as a household default. The Plan policy should support unknown fees;
where fees are unknown and could change net proceeds, report gross coverage
separately and leave after-tax/net coverage unavailable. Do not present gross
proceeds as eligible after-tax mortgage coverage.

Use the current mortgage principal from the same authorized statement revision
used for the payoff projection as the mortgage balance target. Do not use
original loan amount, scheduled payments, escrow, insurance, or projected
interest savings as the coverage target. Preserve the payoff schedule and extra
principal result as a separate projection; hypothetical sale proceeds do not
change that schedule or the saved strategy.

Apply configured reserve protection before applying remaining net proceeds to
the mortgage goal, following `calculateSaleGoalCoverage()` semantics. Existing
goal allocations reduce the remaining mortgage goal shortfall only; they are
not reallocated or counted again. If reserve shortfall, existing goal
allocation, target currency, or target balance is missing, show the corresponding
coverage component as unknown. Do not combine mortgage, reserve, and other goals
into an invented allocation; configured priorities determine the proposal.

## Provenance and stale behavior

The read-only Plan result should include the household strategy and coverage
policy revisions; mortgage statement and terms revisions; mortgage payoff
evaluation date; investment book evaluation time; each eligible rule and lot;
quote observation IDs/times/sources; tax metadata revisions; selected assumption
set IDs/revisions; goal-policy revision; and fee source or explicit unknown.
Retain a structured unavailable reason for every omitted or blocked candidate.

If any required revision is superseded, a quote exceeds the configured
freshness bound, the mortgage statement/terms change, or a referenced lot,
metadata, assumption, or goal record is missing, do not silently refresh a
pinned historical selection. Re-evaluate current saved policy against current
authorized records and label the current result with its new evidence. A
historical result remains tied to its captured evidence. Policy edits or stale
evidence invalidate the current evaluation; they do not mutate a prior result
or the user's mortgage/investment plan.

## Smallest connected implementation

Add the versioned explicit policy and authorized read to the shared strategy.
Add a read-only application service that composes the saved mortgage payoff,
investment book, selected rule/lot quantities, tax metadata and selected
assumption coverage, fee state, and goal/reserve snapshot. Reuse the exact
domain evaluators above. Mount its result in Plan beside the automatic mortgage
payoff view. The service must not load or require
`MortgageAssetScenarioApplication`, a saved comparison, or scenario ID/revision.

Keep this work separate from the existing experiment editor and preserve its
historical behavior. Until tax/fee/goal evidence supports a net estimate, Plan
may show eligibility and unknown reasons, but must withhold an after-tax
coverage amount. This contract does not close W3 or any browser/persistence
acceptance gate.
