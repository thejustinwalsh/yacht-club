# Mortgage terms and projection contract

Status: **domain projection/comparison and statement persistence/API and statement editor implemented; payoff UI remains open.** This defines the first persisted mortgage
slice for Yacht Club. It supports a reconciled fixed-rate payoff comparison; it
does not make a payment, change an escrow instruction, request a payoff, or
assert that a projection is a servicer payoff quote.

The contract follows the product requirement to keep principal, interest,
escrow, property tax, insurance, mortgage insurance, and extra principal
separate. A monthly statement normally distinguishes principal, interest, and
escrow, and its displayed balance is not necessarily a payoff amount. See the
CFPB's [periodic-statement rule](https://www.consumerfinance.gov/rules-policy/regulations/1026/41/)
and [payment explanation](https://www.consumerfinance.gov/ask-cfpb/on-a-mortgage-whats-the-difference-between-my-principal-and-interest-payment-and-my-total-monthly-payment-en-1941/).

## Scope and first projection

The first projection supports exactly one fully amortizing, monthly,
fixed-contract-rate mortgage in one currency. It compares:

- **Baseline:** the reconciled contractual schedule with no additional
  principal; and
- **Extra-principal scenario:** the same schedule plus a user-entered proposed
  principal amount on named future payment dates.

The domain engine owns exact arithmetic. It accepts the contractual annual
interest rate as a decimal percentage string, for example `"6.125"`; this is
the **note rate, not disclosed APR**. It derives a monthly rate by dividing by
12 exactly, then rounds each period’s interest to minor units with the named half-up rule. Storage and the API carry that input exactly;
the browser does not calculate it.

A scenario reports scheduled principal, scheduled interest, remaining
principal, and proposed extra principal. It reports total-interest and
time-saved comparisons only when **both** schedules reach zero principal within
the declared projection horizon; otherwise those savings fields are `null`,
not partial savings. It labels every extra amount as **proposed, not sent or
confirmed**. It does not predict property value, refinancing, escrow changes,
taxes, insurance, investment returns, or an exact payoff demand.

## Records, links, and ownership

Every record is household-scoped, versioned, auditable, and references an
immutable source observation or a bounded manual source description. The first
storage packet needs these three records.

```ts
interface MortgageTermsDto {
  id: string;
  householdId: string;
  revision: number;
  loanAccountId: string;
  obligationLink: {
    obligationId: string;
    planSetupRevision: number;
  };
  currency: string;
  originalPrincipal: MoneyDto;
  annualInterestRatePercent: string; // contractual note rate, exact decimal
  originalTermMonths: number;
  firstPaymentOn: CalendarDate;
  source: SourceEvidenceRef;
  effectiveOn: CalendarDate;
}

interface MortgageBalanceObservationDto {
  id: string;
  householdId: string;
  mortgageId: string;
  principal: MoneyDto;
  asOf: string;
  nextPaymentOn: CalendarDate;
  source: SourceEvidenceRef;
}

interface MortgagePaymentObservationDto {
  id: string;
  householdId: string;
  mortgageId: string;
  dueOn: CalendarDate;
  totalDue: ObservedMoneyDto;
  principalAndInterest: ObservedMoneyDto;
  escrowContribution: ObservedMoneyDto;
  mortgageInsurance: ObservedMoneyDto;
  otherRequiredCharges: readonly ObservedChargeDto[];
  source: SourceEvidenceRef;
}

type ObservedMoneyDto =
  | { state: "known"; amount: MoneyDto }
  | { state: "unknown"; reason: "not-provided" | "not-reconciled" };

interface SourceEvidenceRef {
  kind: "manual" | "import" | "statement";
  observationId: string | null;
  observedAt: string;
  note: string | null;
}
```

`loanAccountId` must resolve to a dedicated household mortgage/liability
account. The current ledger account kinds do not contain a mortgage kind, so a
future account migration must add that explicit capability before terms can be
saved. A checking account, payment source account, or a label match cannot be
used as a substitute.

`obligationLink.obligationId` must resolve to one exact `SetupObligationDto` in
the named immutable `HouseholdPlanSnapshot.sourceDraft`. It links the planned
scheduled payment to the mortgage; it does not make the obligation a loan
balance. Updating the completed household plan requires an explicit revised
link, never an implicit match on label or amount.

A `SourceEvidenceRef` never stores a raw statement, account number, provider
credential, document image, or financial payload in an audit event. Imported
observations retain their provider-normalization reference in the protected
source layer; a manual entry holds only a bounded user description and audit
actor. Projection and API DTOs expose source kind, observation reference, and
observed time needed to assess freshness.

## Component semantics and known values

`principalAndInterest` is the contractual repayment component. It is separate
from `escrowContribution`, which is a servicer-held contribution for
property-related bills, and from `mortgageInsurance`, which is an additional
loan cost. Property tax and homeowners insurance can be funded through
escrow, but they do not reduce loan principal. The CFPB describes PITI as
principal, interest, taxes, and insurance, and explains that tax and insurance
funds may be held in escrow. [CFPB PITI](https://www.consumerfinance.gov/ask-cfpb/what-is-piti-en-152/)

A known zero uses `{ state: "known", amount: { minor: "0", currency } }`.
`unknown` is never converted to zero. In particular:

- `escrowContribution: 0` means evidence says no amount is collected into
  escrow for that payment; it does not mean taxes or insurance are zero.
- `mortgageInsurance: 0` means evidence says no charge is due; unknown does
  not mean a policy has ended.
- An absent total due, component, principal balance, or next payment date
  blocks the part of the view that requires it.

The first UI shows a disclosed monthly component table and marks unavailable
components as Unknown. It does not infer tax or insurance from a balance,
interest rate, escrow balance, or past payment. Escrow can change as tax or
insurance costs change, so its observed amount is a dated fact, not a fixed
term. [CFPB escrow guidance](https://www.consumerfinance.gov/ask-cfpb/what-is-an-escrow-or-impound-account-en-140/)

## Validation and reconciliation gates

Saving `MortgageTermsDto` requires:

1. authenticated write membership, household ownership of the mortgage account
   and linked plan, an audit actor, optimistic revision, and request replay
   protection;
2. one currency across original principal, balance, and payment facts;
3. a positive original principal and term, an exact non-negative contractual
   note-rate decimal, a real first payment date, and a source/effective date;
4. an obligation link whose due schedule represents the scheduled payment, not
   an extra-principal proposal; and
5. no duplicate or overlapping active terms for the same loan account without
   an explicit supersession/refinance event.

A balance observation is immutable. The service selects the most recent
eligible observation at the requested as-of instant, never a browser clock or
an unbounded “current balance.” The observation's `asOf` is the statement
cutoff for the model: its principal is the balance after all payments applied
through that cutoff, and `nextPaymentOn` is the first modeled payment. The
first slice uses the explicit monthly payment-boundary convention from the
domain engine; it does not infer daily interest between cutoff and the next
payment. It must be reconciled against the fixed-rate schedule at that boundary
before the baseline/extra comparison is available. A mismatch produces
`reconciliation-required` with the source dates and component differences; it
never silently recasts the loan or changes the stored balance.

A payment observation reconciles its known `totalDue` to the sum of known
principal-and-interest, escrow, mortgage insurance, and other required
charges. If every component needed for that comparison is known and it does
not reconcile exactly, the observation remains stored evidence but blocks a
“reconciled” payment summary. Partial statements can still show their known
components without manufacturing the rest.

The system may compare the linked obligation amount with a reconciled total due
and report a variance. It must not rewrite either one. A changed escrow amount,
servicer charge, rate, principal, due date, or plan link marks the projection
stale until reviewed.

## Safe-to-spend and extra-principal boundary

The completed setup plan already reserves each scheduled obligation once by
its obligation ID through the next pay period. Mortgage terms and payment
observations are **informational for safe-to-spend** in the first slice:

- They must not add a second reservation for principal, interest, escrow,
  tax, insurance, or mortgage insurance.
- A linked obligation continues to be the sole scheduled-payment reservation.
- If the plan link is missing, stale, or the payment breakdown is unknown,
  safe-to-spend remains governed by setup's existing missing-input behavior;
  the mortgage view says coverage is unavailable rather than reserving a
  guessed amount.
- Extra principal is an unfunded scenario input. It cannot reduce
  safe-to-spend, alter a paycheck review, move a ledger balance, or change the
  mortgage account until a separate authorized and reconciled source fact
  confirms it.

This prevents both an optimistic double count of cash and a second deduction of
the same scheduled payment.

## Projection availability and limits

A baseline comparison is available only when terms, a reconciled as-of
principal, next payment date, and every schedule input required by the domain
engine are known. A valid zero extra-principal proposal is allowed; an absent
extra-principal choice is not treated as zero unless the caller explicitly
chooses the baseline.

The first engine deliberately excludes adjustable-rate, interest-only,
balloon, negative-amortization, biweekly, daily-simple-interest, temporary
buydown, deferred-payment, delinquency/forbearance, modification, refinance,
recast, and payoff-quote workflows. It may retain source facts for these loans,
but returns `projection-unavailable` with specific missing or unsupported
reasons. A servicer payoff amount, payoff date, fees, per-diem interest, and
escrow refund are external facts; the projected remaining principal is not a
payoff quote. Property tax and homeowners insurance can continue after payoff,
so neither escrow contribution nor those property costs are reported as savings
from an extra-principal scenario.

## Storage, API, and UI packet

1. **Domain:** expose pure fixed-rate baseline and extra-principal comparison
   DTOs, exact decimal note-rate parsing, monthly-rate and payment rounding,
   schedule boundary validation, and property tests for conservation and
   termination. The domain has no SQLite, current time, or user identity.
2. **Storage:** add versioned terms, immutable observations, actor-bound replay
   receipts, source references, and audit entries. Reads select an as-of
   evidence snapshot; writes reject foreign household/account/plan links and
   stale revisions.
3. **Service/Fate:** authenticate every call, authorize read versus write,
   parse strict public DTOs, inject a trusted clock, and return terms,
   observations, reconciliation state, and nullable projection together. No
   endpoint submits a payment, requests payoff data, or sends a servicer
   message.
4. **UI:** start with an account-linked terms form and statement component
   review, then show baseline and extra-principal comparison only when the
   reconciliation gate passes. Values carry as-of time, source state, rounding,
   and “projection, not payoff quote” language. A proposed extra payment uses
   an explicit scenario action and has no payment control.

## Acceptance evidence

The first persisted slice is ready for wider integration when tests prove:

- household isolation, role denial, optimistic revision conflict, actor-bound
  idempotent replay, restart persistence, and audit records;
- currency mismatch, unknown-versus-zero, malformed rate/date/term, duplicate
  active account link, and source-reference validation failures;
- no safe-to-spend double reservation when a valid obligation link exists;
- a reconciled fixed-rate baseline and extra-principal comparison preserve exact
  money/rounding invariants, model from the statement cutoff to the named first
  payment, and return time/interest savings only when both schedules complete
  inside the horizon; and
- a changed balance, payment component, escrow amount, plan revision, or
  evidence time makes the prior comparison stale rather than rewriting it.

This contract is planning support. It does not determine affordability, tax
eligibility, investment priority, or whether a household should prepay a
mortgage.

## Implemented calculation foundation

`projectFixedRateMortgage` and `compareFixedRateMortgagePlans` are exported from
the domain package. Eight focused tests cover the model and completed-schedule
comparison. They do not persist terms or enter another payment reservation.
The next packet is the household-scoped terms/observation/linkage contract above,
followed by authorized APIs and mockup-backed components with browser acceptance.

## First persisted statement slice

The first storage/API packet records versioned `MortgageStatementDto` snapshots
with account and completed-plan obligation links, dated principal, note rate,
nullable payment components, independently entered total and source. Original
loan terms are not required merely to record a current statement.

A newer statement total can differ from the linked budget amount. Preserve that
evidence and expose `amount-mismatch`; do not overwrite the budget, reject the
fact, or create another reservation. Changing the completed plan makes an old
link `stale-plan` until reviewed. Unknown components stay unknown; a known total
cannot be less than the sum of known nonnegative components.

The first editor reference is `docs/design/13-mortgage-statement.png`. Its
source control is free text and its total is independent entered evidence;
generated control details and chart geometry do not override these contracts.

Migration 10 now persists statement revisions and actor-bound receipts. The
Fate `mortgages` query and `mortgage.saveStatement` mutation are mounted at
`/api/mortgages`. Authorized reads expose `budgetLinks`; statements never
create or alter setup reservations. Household roles, injected authority, stale
revisions, retries and statement/budget mismatch are tested. This does not
complete original terms, statement import, projection UI or external payoff
reconciliation.

The `/mortgages` statement editor now uses real eligible credit/liability accounts
and monthly plan obligations. Browser acceptance verifies saves, revision edits,
unknown versus zero components, persisted budget mismatch and read-only access
at desktop, tablet and phone widths. This does not complete payoff scenarios.

`assessMortgageScenarioReadiness` supplies a pure structural input check. It
requires explicit model confirmation and known payment components, preserves
separate insurance/other charges, and reports `inputs-ready` with reconciliation
not assessed. It does not replace persisted contractual terms or the reconciliation
gates above and is not yet exposed as a production projection API.

## Persisted terms and editor

Migration 11 adds immutable terms revisions and actor-bound idempotency receipts.
`mortgage.saveTerms` accepts strict sourced loan facts, including explicit unknown
and unsupported structures. Each revision pins a household mortgage statement
revision and matching account/currency. A new write against an older statement
is rejected; replay of an already committed request remains valid. No budget,
statement, or payment changes as a consequence of saving terms.

The form follows `docs/design/14-mortgage-terms.png` and its prompt overrides,
using existing select/calendar/money primitives. A later statement displays a
terms-review warning instead of silently rewriting prior evidence. Original
principal, schedule, note rate and payment remain nullable; unknown penalties
remain unknown. This evidence entry is not a completed reconciliation engine.
The next packet must reconcile the statement cutoff balance against supported
contract terms before exposing a payoff comparison.

## Saved-evidence eligibility

`assessMortgageEligibility` now checks the current saved statement and pinned
terms, including missing facts, supported loan structure, exact rate/payment
agreement, penalties and extra-principal application. The authorized service
derives the evaluation date from its trusted clock and saved household time zone;
future evidence cannot qualify. Fate exposes the assessment to owners and readers.
The statement composition discloses specific reasons without inventing a forecast.

`requires-reconciliation` means only that these evidence checks passed. It does
not mean that historical payments, the statement balance or the payoff schedule
have reconciled. The next packet must compare the original contractual schedule
and dated statement boundary, expose exact differences, and account for evidenced
historical principal changes without silently recasting the loan. Scenario controls
remain unavailable until that reconciliation and required cash components pass.

The original-schedule comparison is now connected: `reconcileMortgageBalance`
uses exact scheduled principal at the statement's next-payment boundary and
reports observed-minus-expected principal. Matching and differing balances carry
both evidence revisions and the explicit assumption of no historical extra or
missed payments. Unsupported schedules and invalid date boundaries return
explained unavailable states. This is a comparison, not verified payment history.
The product shows the three exact amounts without rewriting statements or budgets.
Historical principal adjustments and the scenario endpoint remain to be built.

## Read-only payoff scenarios

`mortgagePayoff` now accepts only household/mortgage IDs, exact expected statement
and terms revisions, and proposed extra monthly principal. It authorizes household
read access (including read-only members), derives dates/model/horizon from saved
facts, and rejects stale revisions. Only a matching original schedule and complete
cash components can produce this first conditional comparison. Historical payment
verification and adjustment support remain separate unfinished work.

The scenario returns exact schedules, nullable complete-horizon savings, and
separate insurance/other charges. It cannot mutate statements, budgets, audits or
reservations. Original contractual day is preserved when resuming from a clamped
February payment. The connected UI uses reference 15, scoped Koota selection,
the shared demand-driven Slug/TypeGPU surface, and an accessible payment table.
Future principal paths are dashed; neither path is an actual payoff quote.
