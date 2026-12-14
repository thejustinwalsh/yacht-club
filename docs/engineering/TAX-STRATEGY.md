# Tax strategy work plan

Status: **partial W3 foundations implemented; product tax workflow remains open.** This is a generic design plan, not tax
advice, a filing calculation, or evidence that Yacht Club can estimate tax
today. It intentionally contains no household, employer, account, position,
rate, balance, transaction, or jurisdiction values. A household supplies those
facts through authorized records and configuration.

The current manual investment slice keeps an immutable acquisition lot, observed
quote, and an advisory sell rule. A migration-9 overlay now links a lot to a persisted household account and
stores adjusted basis, source and declared holding-period evidence through an
authorized Fate API with immutable revisions. It does **not** yet preserve vest
metadata, choose tax lots, determine
holding-period treatment, apply an assumption set, estimate net proceeds,
evaluate harvesting, or calculate mortgage coverage. The existing sale proposal
therefore remains gross-only and must not be presented as tax-aware.

## Outcome and boundaries

Tax strategy makes an authorized household's possible sale understandable. It
shows the facts, source coverage, assumptions, uncertainty, and a versioned
comparison. It can create a reviewable proposal and decision record. It cannot
file a return, decide a legal classification without a configured policy,
execute a trade, move money, or make waiting an automatic recommendation.

The design applies to independent, account-linked lots. A position summary may
aggregate quantities for presentation, but it cannot merge the source facts,
basis, holding-period result, or sale selection of its lots. A later imported
sale confirmation is a separate reconciled event; it never retroactively turns
a proposal into an executed sale.

## Records and provenance

Each record has a household scope, immutable identifier, source reference,
observed/effective time, actor or importer, version, and audit link. Manual
facts require a user-entered source description; imports retain provider record
identifiers and raw-normalization provenance. Missing evidence is a result,
never a zero-value substitute.

| Record | Required facts | Meaningful unknown or exclusion |
| --- | --- | --- |
| `InvestmentAccount` | account identity, tax/account classification, currency, source/import coverage | Account type or coverage is unknown; no tax conclusion. |
| `TaxLotMetadata` overlay | existing investment lot ID, account ID, asset-tax-profile ID, source, acquired date, optional vest date, adjusted total basis, holding-period policy/result, eligibility date, source references | Unknown acquisition, basis, account, or asset profile blocks an estimate. |
| `EquityVestMetadata` overlay | vest or grant reference, vest date, delivered/withheld quantity facts when supplied, fair-value/basis evidence, linked lots | A vest is not inferred from a quote or a generic acquisition. |
| `TaxAssumptionSet` | version, jurisdiction layer, effective range, filing/context inputs when voluntarily supplied, rates/thresholds/rules, citations, retrieval date, owner approval | A missing, expired, or unapproved component makes affected output unavailable. |
| `TaxRuleEvidence` | assumption-set version, rule key, authority/source URL, publication or rule version, effective range, retrieved time, interpretation notes | No source or an expired source prevents a confirmed estimate. |
| `SaleScenarioSnapshot` | as-of time, selected lots/quantities, quote evidence, assumption-set version, rule evidence, rounding, calculation results, unknowns | A stale quote, unknown basis, or incomplete tax coverage is visible in the comparison. |
| `HarvestingAssessment` | tax year, selected evidence set, realized/unrealized gains and losses, account coverage, replacement/wash-sale checks, carryforward inputs, exclusions | It is not a filing result and cannot claim household-wide coverage from a partial import. |

An overlay is deliberate: the current `InvestmentLotDto` remains an immutable
investment fact. Tax data arrives as linked, versioned metadata rather than
silently changing that lot's basis or acquisition record.

## Proposed first contracts

These are the bounded W3 domain contracts to review before implementation. All
money remains currency plus decimal minor-unit strings; quantities use the
existing fixed-point atoms and scale. Calendar fields are date-only household
dates unless an event truly needs an RFC 3339 instant.

```ts
interface TaxAssumptionSetDto {
  id: string;
  revision: number;
  householdId: string;
  effectiveFrom: string;              // YYYY-MM-DD
  effectiveThrough: string | null;
  status: "draft" | "approved" | "superseded" | "expired";
  jurisdictions: readonly TaxJurisdictionAssumptionDto[];
  rules: readonly TaxRuleAssumptionDto[];
  sourceEvidence: readonly TaxRuleEvidenceDto[];
}

interface TaxLotMetadataDto {
  id: string;
  lotId: string;                      // existing immutable InvestmentLotDto
  accountId: string;
  assetTaxProfileId: string;
  source: TaxLotSourceDto;
  acquiredOn: string;
  vestedOn: string | null;
  adjustedCostBasis: MoneyDto;
  holdingPeriod: "short" | "long" | "unknown";
  eligibleLongTermOn: string | null;
  sourceEvidenceIds: readonly string[];
  effectiveFrom: string;
}
```

`TaxJurisdictionAssumptionDto` carries a jurisdiction identifier, effective
range, filing/context applicability state, and only the rate or threshold facts
that its cited rule supports. `TaxRuleAssumptionDto` names a calculation rule
such as federal capital-gain treatment, a state treatment, NIIT applicability,
or a harvesting constraint and includes a `sourceEvidenceId`. Each rule must
declare `supported`, `unknown`, or `not-applicable`; there is no default rate.
`TaxRuleEvidenceDto` stores the primary authority URL, source title/version,
effective range, retrieved time, and bounded human interpretation note.

The first implementation must validate exact keys and serializable values,
effective-date non-overlap according to a defined policy, assumption revision
selection at a scenario's as-of date, account/lot household ownership, currency
consistency, and immutable source evidence references. It must not infer a tax
profile from an asset symbol or apply an account classification across accounts.

## Holding periods and equity compensation

Holding-period output is explicit metadata plus a policy result, never a
date-only guess. The interface shows `currently short-term`, `currently
long-term`, `long-term in 30 days`, and `long-term in 7 days` when an approved
policy supplies a valid eligibility date. The 30- and 7-day cues are display
windows, configurable by household policy and locale; they do not override
effective-date rules or make a sale recommendation.

Equity-compensation facts are modeled independently from ordinary acquisitions:
grant and vest evidence, vest date, delivered and withheld quantities when
known, fair-value/basis evidence, and one or more resulting lots. The system
does not assume that the vest date, withholding, basis adjustment, or holding
period for one compensation arrangement applies to another. Missing grant,
vest, delivery, or basis evidence blocks any claim of a confirmed tax estimate.

## Versioned estimates and scenarios

A sale scenario snapshots its facts before arithmetic: selected lot quantities,
quote ID and observed time, quote freshness, account/tax profile, metadata
version, assumption-set revision, tax-rule evidence IDs, household date, and
calculation rounding. It outputs gross proceeds, basis, realized gain/loss,
each supported tax component, estimated net proceeds, and a structured list of
unknown or excluded components. It is an estimate only while every required
component is covered by the selected effective assumption set.

The first comparison is **sell today versus wait**. “Sell today” uses the
evidenced quote and assumptions at its as-of instant. “Wait” may model the
eligibility-date change under the same explicitly labelled price assumption, or
show price as unknown; it cannot forecast a price. When a household configures
a mortgage or another coverage target, the comparison can show estimated
after-tax coverage before and after each scenario, with the target balance,
quote freshness, debt data date, and excluded taxes visible. It also lists
risks: price movement, policy/rate change, stale evidence, concentration,
liquidity, and incomplete import coverage. It never concludes that waiting is
better solely because a holding-period cue is near.

Scenarios are isolated and effective-dated. Updating a rule or assumption creates
a new version for future scenarios; it does not rewrite an older evidence
snapshot or a recorded decision. A user may record `keep`, `revisit`, or
`consider-sale`; none is an order, approval, transfer, or holding decrement.

## Tax components and asset treatment

Federal, state/local where configured, and NIIT-like components are separate
versioned rules. Their applicability, rates, thresholds, interaction order, and
effective dates are supplied by an approved assumption set with a source field
per rule. The product does not ship current rates, annual thresholds, or a
default jurisdiction.

Asset tax treatment is profile-specific. The first profile set distinguishes
ordinary taxable securities, digital assets, direct precious metals, and
fund/product structures that may have different treatment. A symbol, marketing
label, or broad category does not establish tax treatment. An unsupported or
ambiguous profile produces an unavailable component and routes the scenario to
review; it never applies ordinary-security treatment to a digital asset or a
commodity/fund structure by default.

Loss and gain harvesting are separate advisory assessments. They must show
selected lots, realized versus unrealized facts, tax-year boundary and source
coverage, supported netting/carryforward assumptions, and every exclusion. A
household-wide harvest result is unavailable unless coverage includes every
configured taxable account and relevant manual/import records. Wash-sale or
replacement screening must include configured household accounts, spouse or
related-party coverage where the household has supplied it, retirement accounts,
DRIP/reinvestment events, and imports. Any unknown account, relationship,
reinvestment, asset-equivalence, or import window means the assessment is
incomplete; it cannot state that a wash-sale constraint is clear.

## Delivery plan and acceptance evidence

| Wave | Deliverable | Acceptance evidence |
| --- | --- | --- |
| W3-A | Versioned `TaxAssumptionSet` and `TaxLotMetadata` overlays; equity-vest metadata; account linkage and source evidence. | Exact DTO/parser tests reject cross-household links, missing basis, unsourced rules, malformed dates, conflicting effective ranges, and account/profile mismatches. |
| W3-B | Pure holding-period and scenario evaluator with explicit rounding and unknown states. | Same lot under different approved revisions produces distinct reproducible snapshots; 30/7-day cues, short/long/unknown, stale quote, and date boundaries are tested without `Date.now()`. |
| W3-C | Gross, basis, gain/loss, supported federal/state/NIIT components, and sell-now/wait/coverage comparison. | Conservation and component breakdown tests demonstrate no double counting; unavailable components suppress a confirmed net estimate; no path emits a trade or transfer. |
| W3-D | Loss/gain harvesting assessment and review decision record. | Partial-account, DRIP, retirement, spouse/related-party, and missing-import coverage produce an explicit incomplete result; recorded evidence remains immutable across rule changes. |
| W4 | Read-only broker, compensation, and market adapters with cursors and reconciliation. | Repeated import is idempotent; source records link to lots/vests; delayed/failed data stays distinct; provider scopes cannot trade or withdraw. |
| W5–W6 | Grounded, permission-scoped explanation and optional notifications/PWA presentation. | Assistant and notification output cite authorized snapshot evidence, respect role/grant revocation, and cannot approve or execute an external action. |

The browser experience accompanies each slice: empty and missing-evidence
states, stale-data state, assumption-expired state, partial-import warning,
read-only view, keyboard/touch comparison controls, screen-reader summary of
assumptions and unknowns, and reduced-motion responsive layouts. It must say
“estimate” and name its as-of date and assumption revision; no fake success or
scripted recommendation satisfies the acceptance criteria.

## Authority and review practice

For United States-oriented configurations, the source registry starts with the
IRS’s [Publication 550](https://www.irs.gov/publications/p550) for investment
income, expenses, basis, sales, and wash-sale research, and the IRS’s [Net
Investment Income Tax guidance](https://www.irs.gov/individuals/net-investment-income-tax)
for NIIT applicability research. They are source inputs to a versioned rule,
not embedded calculations or a promise that every household is subject to the
same treatment. State and other jurisdiction sources must be primary authority
links selected by the household's configured jurisdiction and retained with
their effective range.

Before any assumption set becomes approved, an authorized human reviews its
source evidence and effective range. Unsupported asset structures, incomplete wash-sale coverage, complex equity
compensation, and cross-jurisdiction gaps remain explicit unavailable results.
The product does not represent these estimates as filing calculations.

## Remaining requirements outside this bounded slice

This plan does not fulfill the broader original requirements for reconciled
mortgage modeling, mortgage escrow, debt payoff projections, reserve/goals,
benefits, retirement contribution limits, bonus allocation, concentration,
provider integrations, annual review, scenarios beyond sale comparison,
notifications, PWA/offline security, or scoped assistant/MCP access. Those
remain separately gated in [BUILD-WAVES.md](BUILD-WAVES.md) and
[REQUIREMENTS.md](REQUIREMENTS.md). Tax strategy also remains incomplete until
the W2 authorization, durable-storage, import-coverage, and production
integration gates are accepted.

## Current implementation evidence

`tax-lot-metadata.ts` supplies the strict write DTO; SQLite migration 9 persists
revisioned evidence and actor-bound request receipts. `investment.saveTaxLotMetadata`
returns current overlays in `book.taxLotMetadata`. References to tax policy and
source IDs are declared metadata, not verified assumption sets. The tax editor
reference is `docs/design/12-tax-lot-details.png`; The account/basis/source/profile editor is now connected to this API, with
read-only imported eligibility evidence. The assumption registry now has a
bounded persisted API foundation, described below. Its editor, policy selection,
vesting, tax estimates and sell-now/wait comparisons remain unfinished.

### Assumption registry foundation

`tax-assumptions.ts` defines the implemented request contract. It stores a named
draft or approved assumption set, inclusive effective dates, an explicit asset
profile, household investment-account links, immutable source evidence and named
jurisdiction components. Components distinguish supported user-declared short/
long rate assumptions (integer basis points), sourced non-applicability and
explicit unknowns. This is an input model, not a bracket calculator, complete
tax policy, verified holding-period rule or current-rate registry. No default
rates or jurisdictions ship. An approved record with unknown components remains
incomplete for estimation; approval is not proof that all relevant taxes are
included or that a cited authority supports the supplied rates.

SQLite migration 12 preserves each revision, account links, actor-bound retry
receipts and audit evidence in one transaction. Current approved sets cannot
overlap for the same account/profile; both date endpoints count. Current revisions
supersede prior revisions for lookup, while historical facts remain accessible.
An approved set cannot silently become a draft. Source coverage for an open-ended
approved interval requires open-ended evidence; future estimate evaluation must
still validate applicability and freshness at the scenario date.

The service permits household members to read, editors/owners to save drafts,
and owners to approve. `/api/tax-assumptions` uses the existing Access, same-origin,
bounded-body and no-store boundaries. Fate transport and the typed client are
connected; they do not expose SQL or execute any external financial action.
Public source URLs are stored as evidence and are never fetched by this endpoint.

Acceptance so far: domain/storage/service/Fate tests, a populated schema-11 to
schema-12 upgrade preserving all existing application tables, and a running-app
HTTP check for persisted draft/approval, reader denial/read, idempotent replay,
stale revision rejection and origin rejection. No tax editor or after-tax result
is marked browser-complete. Next: mockup-backed source/assumption review UI,
approved-policy selection with explicit coverage requirements, reproducible
scenario snapshots, then exact net-proceeds/goal comparisons.
