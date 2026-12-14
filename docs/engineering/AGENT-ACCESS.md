# Scoped agent access

Agents inherit a verified principal's household membership. A persisted grant
narrows that membership to `read`, `import:write`, `budget:write`, or
`projection:write`; it cannot elevate a read-only principal. Grant identifiers
are references, not credentials. No capability permits trading or transfers.

## Implemented read boundary

`POST /api/agent/plan` accepts JSON with exactly `agentId`, `grantId`, and
`intent` (`summary`, `commitments`, or `payday`). The runtime supplies the
household; callers cannot choose it. Requests require `Authorization: Bearer`
with a Yacht Club grant-bound credential. Household Access assertions and cookies
are not accepted as agent credentials. The outer Cloudflare Access gate remains
an independent deployment boundary; its service credentials do not authorize
application data. Never give an agent a human's full household session token.

The service resolves the credential's fixed identity and grant, and reads current membership/grant before fetching
the plan, then verifies again before returning deterministic plan facts. It
returns provenance and snapshot limitations, never the raw setup draft. Request
size and fields are bounded, errors are sanitized, and responses are no-store.
This route does not contact an inference provider.

Migration 23 stores grants in the existing SQLite file. Create/revoke and their
audit entries commit atomically. Same-payload active creation replays without a
second audit; changed payloads conflict. Recreating a revoked grant conflicts;
revocation is immutable. Grant storage itself is not an authorization boundary.

Migration 24 stores SHA-256 credential digests, never raw secrets. Each secret
contains 256 random bits and is bound to exactly one grant. A valid credential
cannot select another grant even if both grants belong to the same principal.
Credential revocation is checked again after data access. Grant revocation,
expiry, and role changes also deny access through the existing policy.

## MCP read transport

`/api/mcp` uses the official MCP server SDK and stateless Streamable HTTP.
Configure a client that supports custom bearer authentication with the site's
absolute `/api/mcp` URL and `Authorization: Bearer <grant-bound token>`.
Keep this secret in the client's private credential store. A human's Access
session is not an agent credential. Cloudflare Access must independently allow
that client through the deployment perimeter; this application token does not
bypass Access.

The saved-plan tool is `read_saved_plan`, with exactly one argument, `intent`:
`summary`, `commitments`, or `payday`. Household, principal and grant are derived
from the token, never tool arguments. The tool returns bounded deterministic
facts and snapshot provenance. Each request checks current membership and grant;
data calls recheck authorization at their service boundary.

Requests validate host and any supplied Origin, limit JSON bodies to 64 KiB,
and return no-store responses. The SDK handles protocol negotiation and tool
schema validation; no separate MCP listener or mutable session registry is used.

This is the opaque-token client path. ChatGPT's OAuth connection flow, discovery,
consent, and authorization-code/PKCE lifecycle are still outstanding. This
endpoint alone does not prove a working ChatGPT connection.

## Owner management boundary

`POST /api/agent/grants` is the same-origin settings endpoint. Its JSON `action`
is `list`, `create`, or `revoke`. Creation supplies an immutable request `id`,
`agentId`, the target `principal` (issuer/subject), `capabilities`, and
`expiresAt`. Revocation supplies only `id`. The server supplies household, actor,
and audit timestamps. Creation must not grant more than the target's current
household role permits. Management is owner-only; ordinary agent read grants
do not grant administration privileges.

An unchanged creation replay returns the existing grant, including its revoked
state. It cannot reactivate access. Repeated revocation preserves the original
revocation timestamp and audit. The composed settings UI is connected under
`/setup`; its signed-in persistence journey remains pending.

`POST /api/agent/credentials` accepts exactly `{ "grantId": "..." }` through
the same-origin owner boundary. It generates and returns a secret once, while
committing only its digest and audit inside the owner-authorized transaction.
The response is no-store. Do not automatically retry issuance or save the secret
in browser storage/logs. If delivery is lost, revoking the grant disables any
issued credentials. Settings now offers a masked one-time handoff with explicit
copy, dismissal, and individual revocation. The displayed secret clears on
pagehide/hidden visibility, dismissal, or two minutes; this does not revoke the
token itself. Neither the token nor grant responses are saved in browser storage.
Revocation uses `{ "action": "revoke", "credentialId": "..." }` at the same
endpoint and returns only the credential ID and revocation timestamp.

Owner settings also offers **Manage tokens** per grant. It lists only identifiers
and creation/revocation timestamps, with individual revocation after the initial
handoff is gone. `POST /api/agent/credentials` accepts
`{ "action": "list", "grantId": "...", "cursor": "..." }` (cursor optional)
and returns `{ credentials, nextCursor }`. Pages contain at most 100 metadata
records; both grant and cursor resolve inside the configured household. No raw
secret or digest is selected for inventory. Revoked grants remain inspectable.

## Scoped goal-policy writes

`POST /api/agent/goal-policy` accepts a grant-bound bearer token and exactly one
of `{ "action": "get" }` or `{ "action": "save", "input": { ... } }`.
The server supplies household and actor. Reads require `read`; saves require
`budget:write` plus the grant principal's current owner membership, preserving
the household goal-policy ownership rule. It cannot move money or record trades.

Save input uses the existing goal-policy contract: `asOfOn`, `goals`, `reserves`,
`coverageInputs`, `expectedRevision`, and `requestId`. Read the latest snapshot
before editing and preserve the same request ID for retrying an unchanged save.
Changed payloads under the same ID and stale revisions return conflict responses.
Do not retry conflicts with a new ID automatically; read and reconcile first.

Credential, grant, expiry, capability, and membership checks run synchronously
inside the same SQLite transaction as the permanent request receipt, policy
revision, and audit. Migration 25 records the human principal plus agent, grant,
and credential IDs in the audit. Agent identity/grant also participate in the
receipt hash; rotating a token for the same grant can replay the same request.
Revoking the credential or grant denies even an otherwise valid retry.

MCP also exposes `read_goal_policy` with no arguments. For a current owner-backed
grant with both `read` and `budget:write`, discovery additionally exposes
`save_goal_policy`. Its arguments are the save input fields directly (not nested
under `input`); its structured result contains `snapshot` and `replayed`.
Read-only clients cannot invoke the save tool even by guessing its name. Tool
annotations describe mutation/idempotency, while the service enforces authority.
A rejected or revoked write cannot create a revision. After an uncertain response,
retry only the identical input with the same request ID; after a conflict, read
the current policy and reconcile before submitting a new decision.

## Remaining production work

- Deployed identity-provider acceptance; connected `/setup` persistence is verified
  against a fresh synthetic Access issuer (see TASKS.md).
- ChatGPT OAuth connection flow and deployed MCP client acceptance.
- Raw provider observation adapters and scoped projection writes.
  The staged-provider HTTP import adapter below is implemented and verified.
- Deployed Access and revocation journeys through the running product.

The initial read API and repository tests do not close the full W5 milestone.

## Scoped staged-provider imports

`POST /api/agent/provider-transactions` accepts a grant-bound bearer token and
exactly `{ "action": "list" | "commit", "input": { ... } }`. The configured
household and authenticated actor are never accepted as input fields.

Listing uses `localConnectionId`, `providerConnectionId`, `providerAccountId`,
plus optional `snapshotId`, `cursor`, and `pageSize` (1–100). It requires the
principal's current owner membership and `read`, matching the existing staged
provider review boundary. Provider IDs remain bounded opaque strings.

Committing requires current owner membership and `import:write`. Supply the same
three connection/account identifiers, `snapshotId`, `mappingRevision`, a stable
`requestId`, and 1–100 `approvals`. Each approval identifies the provider
transaction and observation `revision`, an explicit classification, and optional
`replacesSourceId` for the existing pending-replacement rules. The server derives
amounts/currency from immutable staged observations, not agent-supplied amounts.
No provider credentials are exposed or accepted by this route.

Authorization and import share one SQLite transaction. Existing source mappings,
revision fences, canonical reconciliation, provenance and permanent receipts
remain authoritative. Same-grant token rotation preserves unchanged retries;
a different grant cannot reuse the same receipt identity. Audit includes the
principal, agent, grant and credential. Changed evidence or retry payload returns
409; read current staging and reconcile before creating another request.

This imports already-staged records. It does not grant arbitrary scraping,
provider credential management, account mapping changes, money movement, or
trade execution. New normalized external records use the ledger endpoint below;
raw provider observation adapters remain separate work.


### MCP staged import tools

The same service backs `list_staged_transactions` and `import_staged_transactions`
on `/api/mcp`. Tool arguments are the corresponding HTTP `input` object directly,
without an `action` wrapper. Both schemas reject unknown fields. Listing is
registered only for a current owner-backed read grant; importing additionally
requires `import:write`. Tool discovery is convenience, not authorization:
every call rechecks the credential, grant and household membership at the service
transaction boundary.

Read staging first, preserve the returned snapshot/mapping/observation revisions,
and choose classifications explicitly. Reuse one request ID with identical input
after a lost response. If evidence changed, read again and reconcile before
submitting a new decision. Import receipts are shared across HTTP and MCP, so
switching transports does not create another financial entry. Cancellation before
a call prevents dispatch; cancellation after a commit does not undo it.

## Normalized external ledger imports

`POST /api/agent/ledger-import` lets an approved local importer submit new
normalized source observations through the existing ledger reconciler. The
request uses a grant-bound bearer token with `import:write`, backed by current
owner/editor household membership. It accepts exactly `requestId`, `transactions`
and `pairs`; the configured household and audited actor come from authentication.
This endpoint does not scrape accounts, fetch arbitrary URLs, receive provider
credentials or create accounts. Map exports to existing household accounts first.

A synthetic input looks like:

```json
{
  "requestId": "export-batch-2026-09-30-1",
  "transactions": [{
    "sourceId": "export/provider-connection/account/transaction-42",
    "accountId": "checking-synthetic",
    "postedAt": "2026-09-30T12:00:00.000Z",
    "amount": { "currency": "USD", "minor": "150000" },
    "status": "posted",
    "classification": "paycheck"
  }],
  "pairs": []
}
```

Use stable source IDs including connection/account identity. Never generate new
IDs for unchanged records or guess income from a positive amount. Classifications
are explicit; transfers/card repayments require matching debit/credit pair
records. A posted replacement can name `supersedesSourceId` for an earlier pending
source. Changed posted facts conflict; this is not a general correction API.
Amounts are signed exact minor-unit strings, timestamps retain source meaning,
and currencies must match the mapped account. Limits are 64 KiB per HTTP request,
1,000 transactions, 500 pairs, and 80 characters per minor-unit string. Send
smaller stable batches when needed; an empty batch is rejected.

The transaction rechecks authorization, reconciles immutable facts, creates any
paycheck review, and saves receipts/audit atomically. Receipt identity binds the
principal, agent and grant while allowing credential rotation. Reusing an ID
with changed input or a different grant conflicts. After an uncertain response,
retry identical input and the same request ID. Revocation prevents even a replay
from being read through this write endpoint. The response is the bounded import
result, not a dump of household history.
