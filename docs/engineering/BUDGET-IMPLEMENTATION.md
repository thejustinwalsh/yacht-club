# Budget implementation contract

This document defines the next budget slice for Yacht Club. It turns the
configured pay-frequency plan and confirmed activity into reviewable targets,
actuals, variance, and approved proposals. It does not introduce a generic
spending dashboard or move money.

## Product contract

A household budget has one active plan revision and a set of dated target
rules. A target is either:

- a fixed money amount in the plan currency; or
- a percentage of the confirmed pay-period income, with an explicit rounding
  policy and destination.

Every target has an effective start date and optional end date. Targets are
scoped to a configured destination: an obligation, spending category,
debt or mortgage principal, reserve/savings goal, investment contribution, or
flexible remainder. A target change creates a new plan revision; it does not
rewrite prior periods.

For each pay period, Yacht Club records the period boundaries, the confirmed
income sources, the target snapshot selected by effective date, and the
resulting proposed allocation. It then derives actual posted activity from
canonical ledger sources. Pending entries, transfers, card repayments, and
unmatched movements retain their existing reconciliation semantics and do not
silently become spending.

The period record exposes, per destination:

1. target amount and target rule provenance;
2. proposed amount from the paycheck review;
3. actual posted amount, when the period has enough source coverage;
4. signed variance (`actual - target`) and a reason when it is unavailable;
5. surplus or shortfall available for an explicit review decision.

An approved allocation is a recorded household decision. It is separate from
the later actual ledger result: approval does not imply that a transfer,
payment, or trade happened. A subsequent import can reconcile actual activity
to the approved proposal and preserve both values, timestamps, source IDs, and
actor provenance.

## Lifecycle

1. Setup establishes the base currency, household timezone, income sources,
   pay schedules, obligations, and initial available-funds assumptions.
2. A posted paycheck creates one pending review inbox item through the existing
   ledger import path. The review captures the source deposit and the setup
   revision used for its period.
3. The review resolves dated targets into protected obligations, savings/reserve
   allocations, and flexible remainder. The user can adjust the proposal,
   subject to exact money and currency validation.
4. Completion persists the review and proposal with an idempotency key. The
   proposal is visible as approved planning evidence with its actor and
   revision; it is not persisted as a ledger movement.
5. Period activity is recomputed from canonical posted sources when new data
   arrives. The view keeps target, proposal, and actual separate and exposes
   source coverage and freshness.
6. At month end, a review may propose tuning targets and allocating a verified
   surplus toward configured goals. Tuning starts a new effective-dated rule
   revision; it does not mutate historical target snapshots.

## Tuning and destinations

Target tuning must explain the evidence used: selected periods, posted source
coverage, excluded pending or reconciled movements, and the observed variance.
It may suggest a fixed amount or percentage, but the user chooses and saves
the new effective date. Suggestions cannot silently alter the active plan.

Destinations are typed references, not labels copied from descriptions. The
first increment can reuse configured obligations, reserve/savings goals,
and flexible remainder, but that increment does not complete the budget feature.
Completion also requires category targets versus actuals, debt and extra mortgage
principal targets, and investment contributions tied to configured goals.
Mortgage payoff and investment goals consume the same typed goal references.
A destination that is
missing, stale, or in a different currency is unavailable with an actionable
reason rather than being treated as zero.

## Data and authorization boundaries

- Setup and its immutable revision remain the source of household configuration.
- Paycheck review owns confirmed deposit identity, period allocation, proposal,
  approval actor, and review revisions.
- Ledger storage owns immutable source observations, canonical posted activity,
  pairing, import receipts, and audit events.
- Goal policy storage owns destination priority and reserve-floor policy.
- Budget projections join these records by household, setup revision, period,
  and typed destination IDs. They must never infer household or actor identity
  from client fields.
- Fate reads return versioned, household-authorized snapshots. Writes use
  expected revisions and idempotency keys, with audit records in the same
  SQLite transaction as the mutation.
- New data requires authentication and membership recheck. Read-only users can
  inspect targets, proposals, and actuals but cannot tune, approve, or rewrite
  them.

The domain layer owns target resolution, percentage rounding, variance signs,
surplus eligibility, period boundaries, and currency checks. Storage owns
durable revisions, receipts, source provenance, and rollback. UI and Patch
consume typed facts; neither calculates a different budget.

## Delivery milestones

1. **Domain contract:** add target rules, effective-date selection, period
   projection, exact rounding, variance, and surplus invariants with fixed and
   percentage cases, stale rules, missing destinations, and mixed currencies.
2. **Storage and Fate:** persist plan revisions, period snapshots, proposal
   provenance, actual-source coverage, and tuning receipts. Add authorized
   reads/writes, replay, conflict, revocation, restart persistence, and audit
   tests against SQLite.
3. **Composable product UI:** compose target rows, proposal review, actual
   variance, source coverage, and month-end tuning from shared fields, review
   rows, amounts, status notices, and action clusters. Preserve keyboard,
   touch, loading, empty, partial, error, and read-only states.
4. **Native acceptance:** verify fresh setup through a paycheck review and a
   later imported actual on phone and iPad Safari, both system themes, keyboard
   and touch, reduced motion, offline/auth expiry, and persistence after reload.
   Compare the connected route to the approved visual references.

The contract is pending implementation while the current visual acceptance
priority is completed. This is sequencing work, not a change to the settled
budget direction.
