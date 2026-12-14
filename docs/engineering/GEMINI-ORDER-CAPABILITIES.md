# Gemini spot order capabilities

Research date: 2026-09-30. Sources below are Gemini's official developer documentation. This note records evidence for an advisory worksheet only; Yacht Club does not place, cancel, or authenticate Gemini orders from this work. No authenticated Gemini endpoint or sandbox was called.

## Public instrument constraints

Gemini exposes `GET https://api.gemini.com/v1/symbols` and `GET https://api.gemini.com/v1/symbols/details/{symbol}` in its [market-data reference](https://docs.gemini.com/rest-api/?source=post_page---------------------------). Symbol details include `tick_size`, `quote_increment`, `min_order_size`, `status`, `product_type`, and `contract_type`. For a spot worksheet, the response must be captured as dated market evidence and checked again before review; the values are not safe application defaults. The documentation describes `status` values including `open`, `closed`, `cancel_only`, `post_only`, and `limit_only`.

The symbol details response is sufficient to discover minimum quantity and price increments for a selected symbol. It does not document tax-lot selection, household availability, or an account's spendable balance. Those remain separate inputs and evidence gates.

## Order creation and supported evidence

The [Create New Order](https://developer.gemini.com/trading/rest-api/orders/create-new-order) endpoint is `POST /v1/order/new`. It requires an API key with the `Trader` role and OAuth `orders:create` scope. Its request includes quoted-decimal `amount`, quoted-decimal `price`, `side` (`buy` or `sell`), `symbol`, and `type`; `client_order_id` is recommended. These are authenticated trading operations, so they are outside the current read-only connector and must never be inferred from a market-data credential.

The documented order types are:

- `exchange limit`: supported by the endpoint. An empty `options` array leaves the remainder posted to the book after immediately executable quantity is filled.
- `exchange stop limit`: supported with `stop_price` and `price`. Gemini documents that a sell stop trigger must be greater than the limit `price`; no `options` can be applied to stop-limit orders.
- `exchange market`: listed in the schema, but the same official page explicitly says Gemini does not directly support market orders and recommends an aggressive limit plus `immediate-or-cancel` instead. Treat market as **unverified/unsupported** for an advisory profile until Gemini confirms the selected account/product behavior; never silently translate it into an aggressive limit.

For limit orders, the documented execution options are `maker-or-cancel` (post-only behavior), `immediate-or-cancel` (fill available liquidity and cancel the remainder), and `fill-or-kill` (fill the entire amount immediately or cancel). Only one option may be supplied, and unsupported combinations are rejected. These options should map to explicit worksheet evidence rather than a generic time-in-force field.

Gemini does not document `day`, `gtc`, `opg`, or `cls` time-in-force fields on the spot REST order request. A normal limit remainder can remain on the book, while IOC/FOK/MOC-like behavior is expressed through the options above. Therefore the worksheet must represent time-in-force as **unknown/provider-specific** unless a capability profile records the exact Gemini option. No official source reviewed here documents trailing stops, OCO/bracket orders, or a standalone stop-market order for this REST surface.

## Trigger, fills, cancellation, and status

The stop-limit trigger is a price condition that submits a limit order to the live book; it is not an execution guarantee. The create-order documentation gives the direction rule for sell stops but does not promise execution at or beyond the trigger.

Gemini's [Get Order Status](https://developer.gemini.com/trading/rest-api/orders/get-order-status) response includes `is_live`, `is_cancelled`, `executed_amount`, `remaining_amount`, `original_amount`, `avg_execution_price`, and individual `trades` when `include_trades` is true. This is direct evidence for partial fills and for reconciling executed versus remaining quantity. The same page says REST status polling may be rate-limited and recommends the authenticated WebSocket order stream for changes.

[Cancel Order](https://developer.gemini.com/rest/orders) is `POST /v1/order/cancel`; an already-canceled order succeeds without effect and returns canceled status. Gemini also documents cancel-all and cancel-session endpoints. Canceling does not erase fills: the worksheet must retain executed trades and release only the unfilled remainder after a verified cancellation response.

The current [WebSocket stream reference](https://developer.gemini.com/websocket/streams) documents authenticated `orders@account` and `orders@session` streams with order updates such as `NEW`, `OPEN`, `FILLED`, `PARTIALLY_FILLED`, `CANCELED`, `REJECTED`, and `MODIFIED`. This is useful future evidence for external lifecycle reconciliation, but it requires authenticated trading access and is not implemented here. Public market-data streams do not prove account order state.

## Tax lots and advisory limits

The official create-order and order-status schemas expose order quantity, price, fills, fees, order IDs, and symbol. They do not expose a tax-lot selection instruction, acquisition lots, adjusted basis, holding period, wash-sale state, or a lot-allocation guarantee. Gemini therefore provides **no verified tax-lot capability** for the worksheet based on these sources. Yacht Club must keep selected lots and tax calculations internal, label broker lot handling as unknown, and avoid claiming that a Gemini order will use a specific lot.

The `account` request field is for Master API subaccounts; it is not a tax-lot selector. Margin orders are separately documented and are outside the spot advisory profile. Do not include `margin_order` in a household spot worksheet.

## Profile consequences for `ORDER-PLAN-CONTRACT.md`

A future Gemini spot capability profile may mark `limit`, `stop-limit`, maker-or-cancel, immediate-or-cancel, and fill-or-kill as documented candidates, subject to current symbol details and account/product status. It must keep market, day/GTC-style duration, trailing stop, OCO/bracket, stop-market, fractional support beyond the returned increments, and tax-lot selection unverified unless separately sourced and captured.

A plan may show an advisory instruction only after recording symbol-details evidence (`tick_size`, `quote_increment`, `min_order_size`, and `status`), exact quantity/price validation, a fresh quote, tax-lot provenance from Yacht Club, and the selected order option. A plan must never submit an order, sign a Gemini request, or imply that an external order was accepted. Partial fills, cancellation, rejection, and non-fill remain separate imported lifecycle states.
