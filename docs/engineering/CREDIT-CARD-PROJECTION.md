# Credit-card payoff projection contract

`projectCreditCardPayoff` in `packages/domain/src/credit-card-projection.ts` is a pure forecast for one authorized card. It accepts the current `balance`, an `asOfOn` calendar date, a canonical decimal `annualAprPercent`, and a fixed positive `scheduledMonthlyPayment`, all with exact minor-unit money. The forecast assumes no new charges, divides APR by twelve, rounds monthly interest half-up to the currency minor unit, and caps the final payment.

The first modeled payment is the next monthly occurrence after `asOfOn`. Existing calendar scheduling helpers supply the dated occurrences: days 1 through 28 preserve the day, and days 29 through 31 use the month-end policy. A forecast reports `paid-off`, `non-amortizing`, or `horizon-exceeded`, with dated rows and exact totals. Non-amortizing terms do not fabricate rows or a payoff date.

This helper does not resolve account IDs, read private card terms, infer issuer minimums or fees, or write records. A strategy layer may load authorized terms by a debt `accountId`, pass them into this helper, and associate the returned projection and any freed-payment destination with that account. Account ownership, terms provenance, repayment priorities, and persistence remain outside this calculation contract.
