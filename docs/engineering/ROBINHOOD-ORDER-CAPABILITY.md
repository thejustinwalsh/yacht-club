# Robinhood order capability evidence

Reviewed 2026-10-05 for a narrow candidate workflow: manually selected US
individual taxable cash account, US-listed equity, whole-share limit sell,
regular session, day duration. This is public-source research only; no
household account mapping, broker session, read-only order import, or sandbox
contract test was available. The profile therefore remains unverified and
cannot produce a ready-for-review order.

| Field                                     | Evidence and conclusion                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Limit order                               | Robinhood's [Order types](https://robinhood.com/us/en/support/articles/360001213963/) lists limit orders for equities. Supported only as a documented order type, not as an application integration.                                                                                                                                          |
| Regular session                           | [Limit order](https://robinhood.com/us/en/support/articles/limit-order/) describes market hours as 9:30 a.m.–4:00 p.m. ET. It does not establish a particular date's close or early-close schedule.                                                                                                                                           |
| Day expiry                                | Robinhood's [Extended Hours Trading Disclosure](https://cdn.robinhood.com/assets/robinhood/legal/ExtendedHoursTradingDisclosure.pdf) (document version `20260904-5901327-188169283`, page 2, “Limit Orders”) says a regular-hours-only GFD limit order expires at the next regular-session close. The exact expiry timestamp remains unknown. |
| Whole-share increment                     | The [24 Hour Market](https://robinhood.com/us/en/support/articles/24hour-market/) page describes whole-share limit orders in its 24-hour-market scope. That does not establish a general increment for this regular-session candidate, so the profile leaves the increment unknown.                                                           |
| Price tick                                | Unknown. The [limit-order](https://robinhood.com/us/en/support/articles/limit-order/) page describes rounding for preset prices at different price levels, not a general accepted tick-size rule. No tick is inferred.                                                                                                                        |
| Specific tax lots                         | [Tax lots](https://robinhood.com/us/en/support/articles/tax-lots/) describes specific-lot selection for eligible taxable accounts and lists circumstances where it may be unavailable. Since this capability is conditional and the account is not linked, the profile leaves it unknown.                                                     |
| Broker-default lot method                 | Unknown per account. Robinhood describes configurable disposal methods and FIFO as the initial default, but that does not establish the current account setting.                                                                                                                                                                              |
| Extended session, open orders, submission | Unknown/unavailable in Yacht Club. Public help pages do not provide a trusted account link or imported open-order coverage, and Yacht Club has no broker order-placement adapter.                                                                                                                                                             |

The domain profile records each capability source URL, title, retrieval time,
version where available, and section reference. `scopeState` stays `unknown`,
`priceTick` stays `unknown`, `canSubmitOrders` stays `unsupported`, and quote
receipt/open-order coverage must come from trusted server-side stores. Any
missing tax, goal, reserve, exact quantity, freshness, or lot-allocation
evidence keeps the saved plan a draft. `brokerExpiry` remains null; the
documented next-session-close rule is not an exact expiry timestamp.
