# Account connections

Research checked September 29, 2026. The user selected **SimpleFIN** as the primary
account-linking provider. No private accounts have been connected. Account ownership and credentials
remain private operator configuration.

Implement SimpleFIN first for bank/card balance and transaction coverage. Direct
read-only APIs are optional for demonstrated gaps; Plaid/Teller are alternatives,
not additional dependencies. Keep one normalized import/reconciliation boundary with
provider IDs, source timestamps, pending/posted changes, cursor commits, retries,
removals/corrections, and idempotency. Market observations are separate from
account balances and holdings; neither implies execution or confirmed transfers.

## Evaluated options (SimpleFIN selected)

- Mercury documents read-only tokens for account data. Confirm the operator's
  account type supports the documented API before configuring an adapter.
  https://docs.mercury.com/docs/getting-started
- Plaid Link is an alternative, superseded as the initial aggregator choice. Current US/Canada Trial
  plans for new teams support ten total Production Items and include Transactions,
  Liabilities, and Investments. Deleted Items do not replenish the allowance.
  Institution/product access must be tested, not inferred from a bank name.
  https://plaid.com/docs/account/billing/
- Transactions provides spending/income records. Liabilities is separately needed
  for available APR/due-date/minimum-payment fields, and coverage varies. Unknown
  fields stay unknown; a linked card alone is not evidence of liability coverage.
  https://plaid.com/docs/api/products/liabilities/
- SimpleFIN provides a low-cost daily balance/transaction path ($15/year plus tax
  at research time). Its developer guide expects no more than 24 requests/day.
  This does not establish tax-lot or liability-detail coverage.
  https://beta-bridge.simplefin.org/info/developers
- Teller offers 100 free real-data development enrollments. Production is a
  separate paid environment; validate institution and product coverage.
  https://teller.io/docs/guides/environments
- SnapTrade lists Robinhood brokerage access as read-only. Brokerage connectivity
  does not establish support for the provider's separate credit-card product.
  https://docs.snaptrade.com/docs/broker-access-guide

## Container and Access contract

Provider linking is user initiated. Browser Link tokens are short-lived;
long-lived access tokens are exchanged and encrypted only on the server. Keep
an encryption key outside SQLite/backups/build context and out of the repository.
No provider tokens or banking payloads go to logs, analytics, or model prompts.
Connect/disconnect permissions and revocation require household ownership checks.

Use provider-hosted authorization/MFA where supported. Reauthorization returns
through a configured HTTPS callback to the user's authenticated app session.
Background imports must not depend on an open tab or a browser Access cookie.

For initial integration, scheduled outbound sync avoids an inbound webhook
exception. If webhooks are enabled, expose only a bounded verification ingress,
not the application or internal sync API. Verify signatures, timestamps and raw
body hashes, deduplicate events, then enqueue an authorized internal sync. Plaid
requests cannot interactively complete Cloudflare Access login.
https://plaid.com/docs/api/webhooks/webhook-verification/

No aggregator credentials have been requested or private accounts linked by this
research. Build and test adapters with synthetic provider fixtures first; confirm
real institution/product coverage during operator-controlled linking. Keep CSV
and local-agent imports available for gaps and tax-lot provenance.

## Next working slice: SimpleFIN connection and reconciliation

1. Owner starts Connect account and completes SimpleFIN's hosted institution/MFA
   flow. The app receives only the setup token; no bank password fields.
2. An authenticated, same-origin, owner-only server handler validates the decoded
   claim URL against the supported HTTPS provider origins. Claim once, store the
   access credential encrypted server-side, and handle uncertain claim outcomes
   without blind retries. Never log token-bearing URLs or response payloads.
3. Save provider account IDs and staged source records in SQLite; offer explicit
   matching to existing household accounts to prevent duplicate balances/imports.
   Validate currencies, exact amounts and supported account semantics. Commit
   reconciliation and sync progress together, preserving correction provenance.
4. Schedule daily outbound synchronization independent of the browser session.
   Overlap transaction windows as recommended by SimpleFIN and deduplicate by
   provider/account/transaction IDs. Expose stale data, partial failures and
   reauthorization; disconnect revokes access and stops future jobs.
5. Use the current Connections/Setup component grammar and Patch guidance. Show
   synced balances/transactions in the real product, with review and persisted
   reload evidence. No placeholder Connect button before the workflow exists.

Acceptance: synthetic SimpleFIN transport fixtures, URL/secret boundary checks,
idempotent overlap and correction tests, owner/read-only permissions, encrypted
credential handling, visible connection failure/revoke states, browser linking
and persistence. Real linking remains operator-controlled and requires a token;
no private account probing is authorized by this design decision alone.

## Durable sync cadence

The operator confirmed daily account synchronization, with 24 requests/day as
an upper bound rather than an hourly schedule. Use one all-accounts pull per
connection per day at a stable jittered minute. Manual refreshes, failed attempts,
retries and any bounded backfill share a durable request budget; reserve an
attempt before outbound I/O and do not refund uncertain outcomes. Conservatively
cap attempts in a rolling 24-hour window. Replenishing provider quotas do not
justify running at the limit. Public market refreshes are independent.

Persist the next due time and run identity. Coalesce missed daily runs after
server downtime rather than replaying every missed day. Fetch with an overlapping
five-day window, bounded to 90 days per request, stage immutable observations,
then commit reconciliation and progress transactionally. Back off transient
failures; authentication failures require user action. Never put the one-time
setup-token claim into an automatically retried workflow step.

OpenWorkflow is the operator-preferred candidate for durable orchestration; its
upstream repository documents a SQLite backend. Validate its current scheduling,
lease and retry semantics against these contracts before adding it. Workflow
inputs/results must contain opaque run and connection IDs, not credentials or
raw financial responses. The ledger stays authoritative; workflow replay does
not replace financial idempotency or the persisted provider request budget.

Sources: https://beta-bridge.simplefin.org/info/developers and
https://github.com/openworkflowdev/openworkflow .

## Implemented ingestion boundary

OpenWorkflow 0.10.1 is installed with its SQLite backend targeting the existing
application file. Migration 14 adds durable attempt/window records, completeness
progress, and immutable provider observations. Source identity includes both the
local Bridge connection and SimpleFIN's institution `conn_id`, then account and
transaction IDs. Reordered responses compare canonically; revisions preserve
corrections and pending transitions. Missing records never delete prior facts.

The server executor decrypts credentials privately, reserves before GET, retains
an immutable retry window, and commits observations, receipt, checkpoint,
schedule and audit atomically behind the current connection/lease fence. Partial
responses retain usable observations and structured errors without advancing
completeness. Workflow output is only a run ID and complete/partial state. A
permanent application receipt prevents another fetch after engine re-dispatch.
Synthetic real-worker/SQLite integration verifies this boundary.

Migration 15 adds a durable dispatch outbox. Daily occurrences coalesce missed
days, keep permanent business IDs across engine generations, and retry at bounded
one-, six-, and twelve-hour intervals. Lost enqueue acknowledgements replay the
same engine key; the permanent receipt remains authoritative after that key expires.
The production entrypoint starts one shared worker before serving HTTP and drains
it on shutdown. It does not rely on page requests or request-lazy instrumentation.
Encrypted restores place outbound workflows on a persisted 24-hour hold, also
enforced by the provider reservation and completion boundary.

This is staging, not automatic ledger import. Owner-only connection and staged
account-mapping routes are integrated. Mapping revisions commit with audit events;
exact retries recover the original receipt even after another sync or disconnect.
New mappings check current connection state and snapshot freshness inside the write
transaction. The Accounts picker is connected; browser acceptance verifies real
API save/reload, SQLite mapping/audit persistence, unchanged ledger accounts, and
missing-session/read-only denial with synthetic source fixtures. Responsive/theme
acceptance remains open. Reviewed classification/reconciliation remains to be built.
Synthetic SQLite/worker tests cover dispatch recovery and the restore
hold; host production startup and SIGTERM were verified. Clean Linux image
verification is in progress. No operator setup token has been claimed. Real
linking is not yet an accepted workflow.

## Classification evaluation requested

The canonical ledger now supports explicit positive `refund` entries. Posted
refunds reduce spending (including negative net spending in a refund-only period),
never income or paycheck totals; pending refunds remain excluded. Migration17
preserves existing ledger references and validates foreign keys before committing.
This adds accounting semantics, not automatic classification or receipt matching.

Evaluate household-confirmed rules, matching prior corrections, optional local
embedding retrieval, and typed Jev-compatible classification suggestions. Separate
ledger movement kind from budget purpose and split purchases. Start in suggestion
mode and measure correctness on held-out examples, review burden, repeated
corrections, and transfer/card-payment errors. Model probabilities alone do not
establish calibrated accuracy. Preserve unknowns, source revisions, and correction
scope. This is an evaluation direction, not an implemented automatic classifier.
The operator AI endpoint remains on its explicit testing hold; no calls are
authorized yet. Any later background inference must share its single-session
queue with interactive Patch requests.

## Reviewed provider import and correction status

The owner-reviewed SimpleFIN import endpoint and the scoped agent tool derive
amounts, dates, currency, account IDs, and posting state from stored observations;
the general manual-import endpoint does not establish provider provenance. Each
commit stores an actor-bound request receipt, source-to-observation provenance,
canonical ledger records, paycheck inbox entries, and audit in one SQLite
transaction. Exact retries replay before connection, snapshot, mapping, and
observation-revision fences. Provider imports currently pass no pair decisions;
transfer and card-repayment legs remain unresolved until they are reconciled
through the ledger pairing workflow.

Posted corrections are supported as immutable ledger successors. A later revision
of the same provider transaction requires an explicit active `replacesSourceId`;
a changed provider ID can also replace an active imported source when the owner
explicitly selects it. The replacement must belong to the same mapped ledger
account and currency, keep its classification and signed direction, and not
already be paired. The ledger rejects forks and cycles, stores the supersession
link, and counts only the effective posted version in supported totals and
paycheck/activity consumers. Classification changes and corrections to a paired
source are not supported by this replacement path.

Changed-ID review uses an explicit separate-entry or replacement decision. A new
posted transaction requires that choice when another active, unpaired provider
import exists in its current mapped account and currency. No match is inferred
from an amount, date or description. The owner can search imported entries and
choose a replacement, or confirm **Separate transaction**. Prior mapping
revisions do not hide eligible imports that still belong to the current account.
Same-ID revisions continue to require the active prior source; a separate-entry
confirmation cannot bypass that requirement.

The storage transaction checks candidate eligibility again before committing.
HTTP, browser and scoped MCP imports share this boundary. Exact historical
receipt replay occurs before this new check; adding an optional confirmation field
does not rewrite existing receipts. This prevents silently treating a possible
changed-ID correction as new. It cannot establish that two distinct transactions
are the same; the household's explicit review remains necessary.

Synthetic coverage includes `posted correction chains require the active explicit
replacement and preserve the receipt`, `one import cannot fork an active provider
source into two replacements`, `a failed posted correction rolls back ledger,
provenance, and its receipt`, and `rejects a correction when mapping now points to
a different ledger account` in
[`packages/storage/provider-ledger-import.test.ts`](../../packages/storage/provider-ledger-import.test.ts).
Domain coverage includes correction chains/effective totals, invalid forks and
scope changes, unresolved movements, and rejection of already-paired sources in
[`packages/domain/test/ledger-reconciliation.test.ts`](../../packages/domain/test/ledger-reconciliation.test.ts).
The authenticated MCP acceptance in
[`scripts/testing/verify-mcp-app.ts`](../../scripts/testing/verify-mcp-app.ts)
covers ordinary import, replay, and permission denial, but not a browser correction
journey. These are synthetic tests only: no operator token has been claimed, no
private account has been linked, and there is no real SimpleFIN acceptance yet.
