# Yacht Club generalized requirements traceability

This document translates the private planning source into reusable Yacht Club
requirements. It deliberately omits names, employers, institutions, accounts,
household composition, balances, rates, salaries, allocations, tax jurisdictions,
dates, and example values. All such inputs are configuration or authorized data,
never repository defaults. “Current” describes the repository on 2026-09-29;
it is not a production-readiness claim.

## Status vocabulary and wave map

- **Foundation**: synthetic UI or pure contract exists; it has no authorized
  persistence or provider data.
- **Planned**: specified in the execution plan but not implemented.
- **Verified technical proof**: a bounded implementation behavior was checked;
  it does not imply the surrounding financial workflow is complete.

Wave mapping uses [BUILD-WAVES.md](BUILD-WAVES.md): W0 delivery baseline, W1
synthetic accessible Overview, W2 authorized transactional pay-period workflow,
W3 planning/reviews/scenarios, W4 providers and market data, W5 grounded
assistant/API/MCP, and W6 PWA/offline/operations/voice.

## Cross-cutting requirements

1. All money is integer minor units with explicit currency and rounding rules.
   Serializable boundaries use decimal strings; neither browser charts nor model
   output performs authoritative arithmetic.
2. Every configuration, source record, projection, recommendation, rule result,
   and review has provenance, observed/effective time, version, and audit link.
3. Imported and provider data is read-only. Trades, transfers, payments, and
   configuration application require an authorized human confirmation outside
   model-generated content. A proposal is never evidence of execution.
4. A household may have overlapping financial states. Debt, reserve, goal,
   tax-lot, mortgage, market, and review state are independent facts; a single
   “phase” may summarize priorities but cannot erase or block another state.
5. All targets, priorities, assets, thresholds, tax assumptions, notification
   detail, review cadence, and allocation policies are configurable per
   household. The application ships no private-plan defaults.

## Original-plan traceability

| Source section | Generalized requirement and domain entities | Wave | Current status | Acceptance evidence |
| --- | --- | --- | --- | --- |
| 1. Household financial plan | Model a configurable household objective set, income assumptions, dependents/benefit context where voluntarily supplied, and competing priorities. Entities: `Household`, `HouseholdSettings`, `Goal`, `IncomeSource`, `PriorityPolicy`. | W2–W3 | Planned; W1 fixtures are synthetic only. | An authorized household can change assumptions and see a versioned plan without changing historic facts. |
| 2. Baseline monthly allocations | Support percentage and fixed-amount allocation policies that recompute from effective income, with explicit rounding and editable destinations. Entities: `AllocationPolicy`, `AllocationTarget`, `PayPeriod`. | W2–W3 | Foundation only: exact synthetic allocations. | A changed income or policy produces a conserved proposed allocation with a visible effective date. |
| 3. Household budget | Track category targets, actuals, flexible versus fixed obligations, variance, and safe-to-spend without treating every overage as failure. Entities: `BudgetCategory`, `BudgetPeriod`, `Obligation`, `SpendingAggregate`. | W2–W3 | Foundation: synthetic pay-period view. | A review explains variance and only proposes flexible compensation when required. |
| 4. Healthcare assumption | Model benefits elections, employer contribution, payroll deduction frequency, and HSA/FSA-like accounts as configurable deductions. Entities: `BenefitPlan`, `BenefitElection`, `PayrollDeduction`. | W2–W3 | Planned gap. | Replacing an estimate with an authorized election updates future periods only and preserves prior review provenance. |
| 5. Credit-card debt | Represent liabilities, individual card terms, minimums, due/statement dates, promotional terms, payment history, payoff strategy, interest, and bonus allocation proposals. Entities: `Liability`, `RevolvingAccount`, `DebtPaymentPlan`, `DebtProjection`. | W2–W3 | Planned gap. | Avalanche, snowball, and custom orders calculate deterministically; no payment is sent by the product. |
| 6. Mortgage | Keep principal, interest, escrow, tax, insurance, PMI-like charges, and extra principal separate. Model amortization and payoff coverage. Entities: `Mortgage`, `MortgageSchedule`, `EscrowComponent`, `MortgageProjection`. | W2–W3 | Fixed-rate projection/comparison plus versioned statement API tested; mismatch read model present; editor, imports and reconciliation workflow open. | A statement import/review reconciles components; extra-principal scenarios show schedule and avoided interest without asserting a payoff. |
| 7. Retirement | Track employee contribution, employer match, account balances, contribution limits, and policy changes independently. Entities: `RetirementAccount`, `ContributionElection`, `EmployerMatchPolicy`. | W3–W4 | Planned gap. | The UI separates employee, employer, and total contributions and flags unverified assumptions. |
| 8. Volatile digital-asset strategy | Support configurable high-volatility asset contribution stages, concentration limits, and debt/reserve-dependent proposals. Entities: `AssetPolicy`, `Position`, `ContributionStage`, `ConcentrationPolicy`. | W3–W4 | Planned gap. | A stage transition is a proposal with assumptions and does not buy, sell, or move assets. |
| 9. Commodity/diversifier strategy | Support optional diversified asset categories and policy targets without prescribing an asset or fund. Entities: `AssetClass`, `AllocationTarget`, `InvestmentPolicy`. | W3–W4 | Planned gap. | Portfolio views show configured exposure and unknown values separately. |
| 10. Cash/emergency reserve | Calculate configurable essential-expense reserve targets and surface redistribution proposals after a target is met. Entities: `ReserveGoal`, `EssentialExpensePolicy`, `RedistributionProposal`. | W3 | Planned gap. | A reserve target uses declared essential categories and never silently reallocates cash. |
| 11. Employer equity strategy | Represent grants, vests, basis, withholding, holding period, concentration, and diversification proposals without assuming an employer. Entities: `EquityGrant`, `EquityVest`, `TaxLot`, `ConcentrationMetric`. | W3–W4 | Planned gap. | Each vest stays independently traceable and can be compared against a configurable concentration policy. |
| 12. Sell ladders | Create reusable threshold rules over basis multiples, price, dates, and allocation with partial-sale proposals. Entities: `SellRule`, `RuleEvaluation`, `TradeProposal`, `Threshold`. | W4–W5 | Planned gap. | A trigger reports inputs, gross/tax/net estimates, and alternatives; it cannot trade. |
| 13. Tax-aware selling | Maintain immutable lot identity and configurable tax assumptions; distinguish short/long holding status and show tradeoffs, not directives. Entities: `TaxLot`, `TaxAssumptionSet`, `SaleEstimate`, `HoldingPeriod`. | W3–W4 | Planned gap. | Lot-level estimates identify assumptions and uncertainty; changing tax assumptions versions future estimates. |
| 14. Portfolio concentration | Calculate configurable asset, issuer, sector, currency, and correlated-exposure measures. Entities: `Position`, `ExposureGroup`, `ConcentrationMetric`, `Threshold`. | W3–W4 | Planned gap. | Exposure totals reconcile to included positions and disclose exclusions or stale quotes. |
| 15. International diversification | Support policy-level regional and asset-class diversification destinations without requiring a specific product or jurisdiction. Entities: `AssetClass`, `RegionExposure`, `InvestmentPolicy`. | W3–W4 | Planned gap. | A proposal identifies its diversification rationale and remains editable/unenacted. |
| 16. Financial state machine | Derive priority signals from independent predicates: debt, reserve, coverage, contribution, and review states. Entities: `PriorityState`, `StatePredicate`, `PolicyRecommendation`. | W3 | Planned gap. | Simultaneous predicates produce an ordered explanation; they do not hide liabilities, reserves, or scenarios. |
| 17. Dashboard home screen | Present pay-period safe-to-spend, review state, debt/goal/coverage summaries, holdings freshness, and only material opportunities. Entities: `OverviewSnapshot`, `ReviewStatus`, `Opportunity`. | W1–W3 | Foundation: synthetic Overview and exact period fixture. | Authenticated home agrees with the current snapshot and explains each amount; no-data and stale states are truthful. |
| 18. Notifications | Generate selective, configurable event notifications for material thresholds, reviews, vest/holding events, concentration, and drawdowns. Entities: `FinancialEvent`, `NotificationRule`, `NotificationDelivery`. | W5–W6 | Planned gap. | Rule evaluation is server-side, deduplicated, rate-limited, explainable, and never gives an imperative trade command. |
| 19. PWA requirements | Provide installability, responsive device support, secure session behavior, encrypted last-known snapshots, and push for supported platforms. Entities: `OfflineSnapshot`, `Device`, `PushSubscription`. | W6 | Planned gap. | Real phone, tablet, and desktop checks cover install, locked/offline, expiration, reauthentication, and notification permission denial. |
| 20. Notification architecture | Separate source polling, normalized events, rule evaluation, delivery, retries, and device state. Entities: `IngestionRun`, `FinancialEvent`, `RuleEvaluation`, `NotificationAttempt`. | W4–W6 | Planned gap. | One source event produces idempotent evaluations and at-most-once user-visible delivery per rule window. |
| 21. Recommended architecture | Use React/vinext, StyleX, exact domain isolation, Fate, local SQLite, container deployment, and demand-driven TypeGPU/Koota presentation. Background work is bounded, observable, and authorized. | W0–W6 | W1 foundation; Fate/SQLite/jobs planned. | Container, migrations, API boundaries, worker lifecycle, resource sleep, and fallback behavior are demonstrated in their owning waves. |
| 22. Data integrations | Provide provider-neutral read-only adapters for cash, liabilities, mortgage, investments, digital assets, manual/CSV entry, and market data. Entities: `ProviderConnection`, `ImportCursor`, `ImportedRecord`, `Quote`, `Candle`. | W4 | Planned gap. | Unsupported source falls back to manual/CSV import; adapters never request trade, withdrawal, or transfer scope. |
| 23. Core data model | Maintain normalized household, identity, account, obligation, income, budget, import, asset, lot, grant/vest, quote, goal, scenario, review, event, push, and audit entities. | W2–W6 | Foundation only: domain period/allocation types. | Schema migrations enforce identity, currency, provenance, idempotency, and referential rules; restore validates them. |
| 24. Rules engine | Use declarative, versioned, testable conditions and notification/proposal actions, with simulation before activation. Entities: `RuleDefinition`, `RuleVersion`, `RuleEvaluation`, `Proposal`. | W3–W5 | Planned gap. | A rule records its evaluated inputs/result and cannot invoke arbitrary code, money movement, or a model-generated selector. |
| 25. Scenario lab | Let users vary authorized assumptions in an isolated workspace and compare outcome ranges. Entities: `Scenario`, `ScenarioInput`, `ScenarioRun`, `ProjectionResult`. | W3 | Planned gap. | A scenario cannot mutate live settings without explicit confirmation; cancellation and stale-result handling are tested. |
| 26. Projection modes | Distinguish deterministic schedules from market-dependent assumptions and offer named configurable ranges rather than forecasts. Entities: `ProjectionAssumptionSet`, `ProjectionMode`, `ProjectionResult`. | W3 | Planned gap. | Output labels source/assumption version, never present a scenario as a prediction, and retain exact deterministic components. |
| 27. Monthly review | Produce a concise material-change review covering income, allocations, debt/goal progress, known uncertainty, and next action. Entities: `MonthlyReview`, `ReviewItem`, `ReviewDecision`. | W2–W3 | Planned gap; W2 starts paycheck review. | A review uses reconciled data, separates proposed from confirmed values, and has a calm no-action-needed state. |
| 28. Annual review | Schedule and complete a configurable annual assumptions review for income, benefits, tax, debt, reserve, policy, concentration, and goals. Entities: `AnnualReview`, `AssumptionChange`, `ReviewChecklist`. | W3–W6 | Planned gap. | Changes are effective-dated, audited, and do not rewrite historical reports or tax estimates. |
| 29. Security | Enforce read-only credentials, Access identity validation, household roles, scoped grants, encrypted secrets/backups, session expiry, CSP/CSRF protections, secure push storage, and audit. Entities: `Identity`, `HouseholdRole`, `ScopedGrant`, `SecretReference`, `AuditEvent`. | W2, W5–W6 | Planned gap; only synthetic local data exists. | Cross-household, expired, read-only, revoked-agent, and CSRF/CSP tests deny access; restore and secret handling are reviewed. |
| 30. Human-in-the-loop trading | Allow monitoring, tax/impact estimates, alerts, and external-action proposals only. Entities: `TradeProposal`, `ApprovalRecord`, `ExternalConfirmation`. | W3–W5 | Planned gap. | No API, UI, agent, or provider scope can submit a trade, transfer, withdrawal, payment, or liquidation. |
| 31. MVP milestones | Deliver in dependency order: manual/authorized core, PWA, market data, read-only connections, lots/vests, priorities, scenarios, and operational polish. | W1–W6 | W1 active, later planned. | Each milestone maps to its wave gate; prior synthetic demos cannot satisfy production milestones. |
| 32. Product design principles | Calm, objective-linked, selective, explainable, conservative, no false precision, editable, human-approved design. Entities: `Explanation`, `Provenance`, `AssumptionSet`, `Proposal`. | W1–W6 | W1 direction documented; application-wide enforcement planned. | UX review shows a reason and source for each material recommendation, with uncertainty and no-action states. |
| 33. Definition of success | Home answers safe spending, debt/goal timing, mortgage/coverage projections, material threshold proximity, freshness, and the next justified action. | W3–W5 | Not achieved; W1 answers a synthetic subset only. | An authorized user can verify each displayed answer from reconciled records, assumptions, and timestamps without hidden calculation. |

## Required domain boundaries

| Boundary | Required rule |
| --- | --- |
| Authoritative records | Provider/manual imports normalize to immutable source records and reconciled ledger facts; projections and UI snapshots cannot rewrite them. |
| Policies and configuration | Effective-dated, household-scoped, validated, auditable configuration controls targets, thresholds, priorities, tax assumptions, and review cadence. |
| Planning | Proposals, rules, and scenarios reference input versions and produce suggestions only. Applying a change is a separate authorized mutation. |
| Market and tax | Quotes carry observed-at/provider/delay metadata. Tax is an estimate under a named assumption set, never tax advice or a filing result. |
| Presentation | Overview, charts, Patch, and the assistant consume authorized snapshots. They do not read provider credentials, execute actions, or become sources of truth. |
| Agents and MCP | Typed tools are grant-scoped, bounded, audited, revocable, and unable to execute model text or arbitrary selectors. |

## Explicit gaps and sequencing

The following requirements are absent from the current W1 foundation and must
not be implied by its synthetic UI.

| Gap | Required work | Earliest wave |
| --- | --- | --- |
| Benefits and payroll deductions | Elections, contribution accounts, deduction schedules, effective dates, and review UI. | W2–W3 |
| Retirement and employer match | Limits, employee/employer separation, match policy, and retirement account imports. | W3–W4 |
| Bonus/irregular income | Income-event classification, withholding/tax estimate, configurable allocation proposal, and confirmation. | W2–W3 |
| Debt models | Card/liability terms, accrued interest, payoff strategies, promotional periods, and payment-plan scenarios. | W2–W3 |
| Mortgage escrow | Separate escrow, property tax, insurance, PMI-like charges, statement reconciliation, and amortization. | W2–W3 |
| Independent overlapping states | Predicate-based priority model that permits debt, reserve, tax, market, and review states to coexist. | W3 |
| Tax lots and tax assumptions | Lot identity, vests, holding periods, basis, configurable jurisdiction/assumptions, and after-tax estimates. | W3–W4 |
| Scenarios and projections | Isolated assumption versions, deterministic versus market-dependent outputs, cancellation, and explicit apply. | W3 |
| Monthly and annual review | Reconciled review workflows, no-action state, effective-dated annual assumptions, and audit. | W2–W3 |
| Market data and rules | Provider adapters, freshness/delay, idempotent event/rule evaluation, selective alerts. | W4–W6 |
| Scoped agents/MCP | Authorization, bounded tools, revocation, audit, and grounded authorized context. | W5 |
| Local voice | Opt-in local synthesis, capability/failure state, interruption, and no unauthorized content disclosure. | W6 |

## Current implementation boundary

The existing exact pay-period fixture, synthetic repository, versioned read
snapshot contract, UI, chart, scheduler, Patch state machine, local model assets,
and bounded WebGPU audio proof are **W1 technical foundations**. They do not
provide SQLite persistence, Fate services, authenticated Access identities,
imports, reconciliation, debt/mortgage/benefit/retirement models, market data,
tax estimates, scenarios, notifications, PWA encryption, production MCP, or a
grounded financial assistant. Those omissions remain explicit product gaps until
the corresponding wave acceptance evidence is recorded.
