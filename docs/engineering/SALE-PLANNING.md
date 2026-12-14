# Goal-aware sale planning

The primary investment workflow is an explained opportunity, a broker-ready
sale plan, external execution, and reconciliation. A manual keep/revisit journal
is optional supporting history, never a prerequisite for seeing or using a plan.
Automatically retain the evidence behind a generated plan; do not require users
to log every decision. Current threshold checks and saved decisions are foundations,
not a completed strategy engine.

## Plan contract

- Objective: configured goal, amount needed, deadline, protected reserve and
  competing debt/mortgage uses. Compare selling, holding, and staged selling.
- Position: account, independently selected tax lots, available quantity, basis,
  concentration and any restricted/committed quantity.
- Evidence: timestamped price and, when required, bid/ask, spread, liquidity,
  volatility, session, corporate actions and provider provenance. Delayed quotes
  support planning, not a claim of an immediately executable price.
- Outcome: gross proceeds, fees, estimated tax, after-tax amount, remaining
  exposure and quantified goal progress. Missing inputs remain unknown.
- Order worksheet: supported order type, quantity, limit/stop/trailing parameters,
  time in force, session, expiry, lot-selection instructions and rationale.
  Validate broker/asset-specific tick sizes, quantity precision, fractional-order
  support, trigger rules and expiration. Never infer universal broker support.
- Alternatives: execution-price risk, non-fill/partial-fill risk, gap scenarios,
  tax-date alternatives and opportunity cost. Show why the selected structure
  fits the objective, not just that a price threshold fired.
- Lifecycle: proposed, superseded/expired, externally reported, reconciled.
  A copied worksheet is not a placed order. Imported fills, fees and lot disposal
  establish execution; partial fills and cancellations must reconcile separately.

Separate the plan's review deadline from broker order expiry. Invalidate or flag
plans after relevant price, holdings, tax-assumption or goal changes. Account for
existing open orders before proposing overlapping quantities. Do not suggest
independent protective and profit-taking sell orders for the same shares unless
the broker's supported linked-order semantics prevent an unintended double sale.

## Mathematical and research requirements

Use exact quantity/money arithmetic and explicit rounding. Compute goal coverage
from after-tax proceeds and configured liabilities. Solve target amounts and
required quantities from those constraints; do not invent a universal stop
percentage, expected return or optimum selling time.

Keep accounting identities distinct from uncertain market models. Any predictive
or volatility-based strategy needs a named hypothesis, data requirements,
versioned method and reproducible evidence. Validate out of sample with fees,
spread, slippage, gaps, partial fills, survivorship and look-ahead bias addressed.
Compare with simple hold and goal-based liquidation baselines; report sensitivity,
drawdown and goal shortfall alongside returns. Backtests do not prove future gains.
Insufficient data means an unavailable recommendation, not fabricated precision.

Tax calculations and date-sensitive comparisons follow [TAX-STRATEGY.md](TAX-STRATEGY.md).
The assistant explains deterministic results and their assumptions; it does not
invent order prices or certify a strategy from narrative reasoning.

Detailed worksheet schemas and lifecycle gates are in
[ORDER-PLAN-CONTRACT.md](ORDER-PLAN-CONTRACT.md).

## Delivery sequence

1. Model goal-linked liquidation comparisons and tax inputs, with exact tests.
2. Create mockups and reusable opportunity/alternative/order worksheet components.
3. Add sourced broker capability profiles and validated order planning.
4. Connect sufficient market observations, freshness, plan invalidation and alerts.
5. Reconcile external orders/fills and compare intended versus realized outcomes.

Each slice requires actual authorized product and browser evidence before closure.
No trade execution capability or trading credentials are introduced.

## Order mechanics sources

- [SEC investor bulletin: stop, stop-limit and trailing stop orders](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-15): a stop's trigger is not a guaranteed execution price; a stop-limit can remain unfilled.
- [FINRA: order types](https://www.finra.org/investors/investing/investment-products/stocks/order-types): order mechanics and execution tradeoffs.
- [FINRA: time parameters and qualifiers](https://www.finra.org/investors/insights/time-parameters-qualifiers-stock-orders): time in force, partial execution and firm-specific handling.

Reviewed September 29, 2026. Broker-specific official documentation is required
before enabling an executable worksheet for that broker and asset type.

## Implemented foundations

The live rule scenario now computes exact gross proceeds and proportional
allocated/remaining declared adjusted basis through `lot-sale-economics.ts`.
Missing metadata stays unknown. The service retains the source/revision; the
UI distinguishes original recorded cost from declared adjusted basis. Fees,
tax and net remain unknown, and this is not yet a broker-ready order plan or
a net goal-coverage recommendation. Existing historical decision snapshots
remain their captured gross-only evidence; current metadata is never joined
onto those historical records.
