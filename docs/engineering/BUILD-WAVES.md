# Yacht Club execution waves

Status: **W1 remains an incomplete synthetic foundation; W2 is active but not
complete.** Authenticated setup, immutable plan snapshots, SQLite ledger/import
reconciliation, paycheck review/proposals, and browser journeys are integrated
locally. Container persistence/restore, production Access configuration, device
and accessibility/error matrices, and W1's remaining gates are outstanding.
No wave is complete until the integration lead records its production evidence.

The next centerpiece is investment understanding: holdings and provenance, plus
user-authored sell/rebalance triggers that explain tradeoffs among mortgage,
debt, reserves, savings, and investing. Preparation of its pure contracts and
visual explanation may run alongside W2 closeout. It cannot execute trades,
move money, imply live market data, or bypass W2's persistence/security gates.

## Delivery rules

The integration lead owns the branch, dependency changes, cross-layer contracts,
security review, visual review, and final acceptance. Use at most three Terra
workers at once. Give each worker a bounded task, owned files, explicit API, and
test command; the lead integrates only reviewed results.

Every user-visible control either performs its authorized operation, explains why
it is unavailable, or is absent. A styled non-action is not a product feature.
The assistant may not present scripted replies as grounded advice or imply a
financial action happened. Synthetic data remains visibly identified until the
authorized data path is complete.

Financial calculation stays in `packages/domain` as integer minor-unit `bigint`.
React, Koota, TypeGPU, provider adapters, Fate, and SQLite consume serializable
DTOs; none become an alternate source of financial truth.

## Dependency DAG

```text
W0 delivery baseline
  └─ W1 synthetic, accessible Overview foundation
       └─ W2 authorized transactional pay-period workflow
            ├─ W3 goals, scenarios, investment understanding/triggers, reviews, and actionable UI
            │    └─ W6 PWA, notifications, encrypted offline, operations
            ├─ W4 provider imports, reconciliation, and market data
            │    └─ W5 grounded assistant, scoped API, and MCP
            └─ W5 grounded assistant, scoped API, and MCP
W1 Patch display ──┬─ W5 authorized display guidance
                   └─ W6 default-on local voice with saved mute
```

Pure W3 investment contracts and mockup-backed explanatory UI can prepare while
W2 is active. W3 persistence, authenticated writes, W4 providers, and W5
assistant claims still require the accepted W2 versioned read model and role
boundary. Their backend gates cannot be waived by a convincing UI.

## Waves

| ID | Dependencies | Exact deliverables | Production acceptance |
| --- | --- | --- | --- |
| W0 | None | Container build/run contract, environment-variable inventory without secrets, StyleX/vinext build proof, font and binary asset provenance, CI commands. | A clean container image builds, serves behind the intended reverse-proxy boundary, and does not contain personal data, credentials, or database files. Build and typecheck commands are documented and reproducible. |
| W1 | W0 | Synthetic `packages/domain` period/allocation contracts and fixtures; provider-neutral read-only snapshots; responsive Afterhours Overview; semantic DOM values/table; TypeGPU allocation proof with fallback; Koota selection; demand scheduler; Patch display/drawer state; checked-in visual assets and local-model provenance. | The app clearly labels synthetic provenance. Exact totals agree across hero, chart, and table. Keyboard, touch, light/dark, reduced-motion, narrow phone, Split View, portrait tablet, and landscape tablet paths work. Hidden/off-route surfaces submit no work and settled surfaces schedule no frames. Root records the visual and browser verification before W1 closes. |
| W2 | W1 | Fate server boundary; SQLite schema/migrations; transactions; authenticated Access identity; configurable household/role mapping; revocable scoped grants; audits; authorized setup/plan/account/ledger/paycheck views and mutations; idempotent manual/CSV import/reconciliation; confirmed-paycheck review/proposal workflow; actionable UI. | The local integrated route flow exists. W2 closes only when the authenticated synthetic flow survives a container restart and restore drill, mutation failures roll back with audit evidence, and unauthorized/read-only/expired paths are verified across UI, HTTP, Fate, and agent routes. |
| W3 | W2 | Reserves, goals, month-end surplus proposals, scenarios, holdings/tax-lot provenance, **user-authored sell/rebalance triggers**, review inbox, and TypeGPU/DOM explanations of observed versus projected values. | A user can understand holdings and trigger conditions, inspect exact provenance and proposed tradeoffs, and later reconcile imported confirmation. No trigger executes a trade or transfer. Scenarios cannot alter live plans; goal/allocation/trigger invariants hold under retries, concurrent reviews, and period boundaries. |
| W4 | W2 | Provider-neutral read-only adapters, encrypted credential handling outside the repo, import cursors, transfer detection, reconciliation queue, quote/market adapters with observed-at and delay metadata, manual correction flow. | Repeated provider pulls and network retries are idempotent. Transfers are not counted as income or spending. Stale/failed/delayed market data is visibly distinct from fresh quotes. Each normalized record and quote can be traced to source, time, and reconciliation decision. |
| W5 | W2, W4 for provider facts | Scoped public/API contracts, SSE or equivalent authorized version stream, MCP tools behind grants/audit/revocation, grounded educational assistant, typed bounded display commands, Patch chart highlights, interruption and budget controls. | The assistant cites only records permitted to the caller and says when data is unavailable. Display commands can only target registered semantic IDs. Model text cannot submit writes, click approvals, issue selectors, or bypass roles. Revoking a grant immediately blocks API/MCP/assistant access and records the attempt. |
| W6 | W2, W3; W5 for assistant voice | Installable PWA, encrypted offline snapshots and explicit local unlock/recovery, server-evaluated actionable push, container deployment/Tunnel/Access operations, migrations/backups/restore drills, default-on interruptible local Patch voice with saved mute with a truthful capability fallback. | On real iPad Safari/PWA and a phone, the user can install, use an encrypted offline snapshot with its as-of time, recover access through the documented path, and reauthenticate for fresh data. Push deep links require identity. Backup restore is rehearsed. Speech never sends account content to an unapproved host, stops on interruption, and never blocks primary controls. |

### Next bounded W3 implementation packets

These packets are ordered by dependency and do not close W3 by themselves. W3-TAX-01
extends the existing tax-assumption and sale-estimate evidence boundary. W3-GOAL-01
adds goal/reserve policy and comparison inputs without changing live plans. W3-SALE-01
composes those reviewed inputs into a saved advisory decision with immutable
provenance. Each packet must preserve exact arithmetic, household authorization,
read-only behavior, proposed-versus-confirmed labels, and no trade or transfer
execution.

| Packet | Owned boundary | First acceptance gate |
| --- | --- | --- |
| W3-TAX-01 | Holding-period evidence editor plus version-pinned sale-tax evaluation in `packages/domain`, `packages/server/sale-estimate-context.ts`, and the existing tax/sale panels. | Boundary, stale-revision, exact-rounding, and blocked-state tests; owner/read-only browser save/reload evidence for evidence-backed hypothetical estimates. |
| W3-GOAL-01 | Versioned household goal/reserve targets and read-only coverage comparison using `packages/domain/src/sale-goal-coverage.ts` and the authorized Fate/storage boundary. | Currency/period/conservation invariants, missing/stale goal states, household scope, and explicit proposed labels in persistence/service tests. |
| W3-SALE-01 | Saved user-authored sale consideration joining lot, quote, rule, tax, and goal provenance through the investment decision service/UI. | Owner save/review/reload plus read-only inspection; stale/missing evidence blocks and no order, holding, or transfer mutation is observable. |

### W3-SALE-01 integration contract

Generating a sale comparison must retain its evidence automatically for an
authorized writer. A manual keep/revisit/consider-sale note remains optional;
it must not gate viewing or using a comparison. Read-only members can calculate
and inspect authorized comparisons without creating financial records. This
implements SALE-PLANNING.md, rather than turning the product into a decision journal.

- Extend the existing investment service/storage boundary with an immutable
  generated-comparison record. Do not overload an optional user decision with a
  fabricated choice or note. Optional decisions may reference the comparison ID.
- Retain the exact lot, rule revision, observed quote, fees, planned sale date,
  tax metadata and assumption revisions/contents, and goal-policy snapshot used
  by the server. Include the calculation version and trusted recording time.
  A revision number alone is insufficient where its underlying row is mutable.
- The browser sends user inputs and expected evidence references, never computed
  proceeds, tax, goal allocation, household role, or recording actor. Recompute
  through the existing exact domain functions. Validate expected references and
  append the comparison, permanent request receipt, and audit in one transaction.
  Return 409 when source evidence changed before persistence; offer recalculation.
- Retries with the same actor, request ID, and canonical input return the original
  comparison. Reusing a receipt for different input or actor conflicts. An audit
  failure rolls back the entire write. Comparison generation never updates lots,
  ledger balances, goal allocations, transfers, or orders.
- Historical comparisons remain unchanged after source edits. Mark their current
  eligibility separately from their recorded result. Missing/stale quote, replaced
  rule, changed holdings, tax assumptions, or goal policy prevents presenting an
  old comparison as current guidance. An unconfigured tax/goal input stays unknown.
- Reuse SaleOutcome and SaleGoalComparison for current and retained results.
  Show their as-of context and a recalculation action. Do not add a mandatory
  journal form or claim this slice provides broker-specific order instructions.

Acceptance: actual SQLite replay, conflict and audit-rollback tests; authenticated
owner generate/reload and reader inspect/calculate journeys; source edit invalidates
current eligibility while preserving original evidence; confirm no holdings or
ledger mutation. Inspect the composed result at phone, iPad and desktop widths.

## Independent gates within each wave

Each wave has four parallel tracks. The lead closes a wave only after all four
are accepted.

| Track | Gate |
| --- | --- |
| Domain and data | Exact arithmetic, schema/DTO validation, provenance, idempotency, ordering, reconciliation, and migration tests relevant to the wave. |
| Security and operations | Identity/role/grant denial paths, secret handling, audit behavior, container persistence, backup/restore, and incident-safe logs. |
| UI and accessibility | Real loading, empty, partial, stale, failure, read-only, and success states; keyboard/touch/screen-reader paths; responsive and reduced-motion review. |
| Integration and performance | Authorized route-to-data behavior, version-consistent chart/table output, no hidden rendering, network failure/retry behavior, and measured device checks where required. |

## Required production state matrix

The following states are deliverables, not polish deferred to W6: first-run
setup, no data, importing, duplicate import, failed import, reconciliation
needed, stale market data, review ready, review blocked, read-only, expired
session, offline locked, offline unlocked, notification denied, and no action
needed. Each state has a clear next step and must not fabricate records or
executable actions.

For W3, add investment-empty, no-cost-basis/provenance, stale/missing quote,
trigger-ready, trigger-blocked, and proposed-versus-confirmed states. A trigger
is user-authored policy and explanatory guidance until a separately imported
record confirms activity.

## Wave closure evidence

For each wave, record the task IDs, migration/API versions where applicable,
tests run, devices/browsers exercised, accessibility findings, performance
measurements, data provenance used, remaining limits, and rollback/restore
procedure. Do not claim production readiness from screenshots, a mocked success
toast, a local-only happy path, or a scripted assistant transcript.
