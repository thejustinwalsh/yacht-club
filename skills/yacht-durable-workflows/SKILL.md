---
name: yacht-durable-workflows
description: Build or review Yacht Club durable jobs, SimpleFIN synchronization, and replay-safe financial imports using OpenWorkflow and the existing SQLite database. Use for scheduling, retries, idempotency, crash recovery, or workflow credential boundaries.
---

# Durable workflows in Yacht Club

Use OpenWorkflow as shared infrastructure inside the container, against the
existing persistent SQLite database. Read `docs/engineering/DECISIONS.md` and
`docs/engineering/ACCOUNT-CONNECTIONS.md` for settled scope. A library's retry or
resume guarantee is not a financial exactly-once guarantee.

## Inspect before implementing

Read the installed `openworkflow` package types and implementation plus its
pinned version in package.json/lockfile. Verify schedule, retry, lease, result
persistence and dedup semantics rather than copying an API from memory.
At 0.10.1, `runWorkflow(..., { availableAt, idempotencyKey })` schedules one run;
the engine's run-key deduplication window is **24 hours**, based on creation time.
It is not a permanent ledger duplicate guard. `maximumAttempts: 0` means
unlimited retries; do not use it to disable retries.

App migrations use `schema_migrations`; OpenWorkflow uses
`openworkflow_migrations` and tables including `workflow_runs`/`step_attempts`.
Verify names on upgrades. Share the file, not an assumed cross-library SQL
transaction: OpenWorkflow opens its own connection. Do not hold an app transaction
across network requests, sleeps, or awaited engine operations. Persist dispatch
intent with application changes, then enqueue idempotently and mark dispatched.
Reconcile the enqueue/receipt crash window; do not assume an engine enqueue and
app commit are atomic because they target the same file.

## Identity and replay contracts

Distinguish all of these identities:

- Logical job occurrence: household, job kind, connection/subject, scheduled slot
  or explicit request ID. Preserve a durable application receipt beyond engine TTL.
- Engine run ID: execution plumbing, never the permanent business idempotency key.
- Outbound attempt: unique reservation made before I/O, with an expiring lease and
  fencing token. Failed and uncertain attempts still consume the request budget.
- Source transaction: household, provider connection identity, provider account ID,
  provider transaction ID. Account IDs may repeat across provider connections.
- Source revision: assigned by our staging layer for a material payload change,
  not a revision number claimed to come from SimpleFIN.

A repeated request with the same key and same normalized payload returns the
original result. Same key with different payload is a conflict, not last-write-wins.
Generate stable business keys once; do not generate a new one on every retry.
A lease expiring does not stop the old worker. Fence every authoritative commit
and verify the connection is still enabled. A stale worker must not advance a
cursor, publish a success, or resurrect a disconnected connection.

## SimpleFIN transport

The one-use setup token is Base64 encoding of a claim URL. Validate the decoded
HTTPS origin/path before a POST, disallow redirects, and accept a bounded plaintext
Access URL response. Access credentials are server-only, encrypted with household
and local connection identity as authenticated context. Validate encryption
configuration before consuming the setup token. No token-bearing URLs in errors.

Persist the claim intent before POST. Never automatically retry a claim after a
timeout, lost response, process crash or failed credential commit: it may already
be consumed. Present an uncertain/relink state. Claiming is outside the recurring
retry workflow. A one-attempt setting alone does not make an external effect
exactly once across a crash before step-result persistence.

An uncertain read-only GET is different: a later bounded retry is allowed after
reserving another attempt. If its response was lost, retain the old checkpoint
and deduplicate the overlapping response. Do not invent a provider operation-ID
lookup that SimpleFIN does not expose. A lost local response cannot be recovered
from an engine idempotency key.

Account reads use `/accounts?version=2` with Basic authorization server-side,
explicit Unix-second start/end bounds of at most 90 days, and bounded responses.
Keep `connections`, `conn_id`, `errlist`, source timestamps and exact decimal
strings. Structured institution errors can coexist with usable accounts; expose
partial status without implying completeness. Missing records in a limited window
or failed account response are not deletions.

## Daily sync and financial commit

Schedule one daily all-accounts sync at a stable offset. Twenty-four requests/day
is a ceiling, not the schedule. Persist a conservative rolling 24-hour budget
shared by scheduled, manual, backfill and retry attempts. Reserve before I/O;
do not refund unknown outcomes. Coalesce missed days instead of generating a
catch-up storm. Overlap the prior successful transaction window by about five
days; never advance progress merely because a request was attempted.

Stage immutable normalized observations and match provider accounts explicitly.
Do not classify positive amounts as income or negative amounts as spending:
transfers and card payments need reconciliation. Preserve corrections, pending to
posted changes, and provenance. Do not assume pending and posted IDs match or
that disappearance proves a deletion. Canonical ledger supersession currently
models pending replacement; it is not a general posted-correction API.

Commit financial changes, audit, source revision/dedup receipts and relevant sync
progress in one application transaction. Publish follow-up work through durable
intent/outbox records. A retry after that commit must recover the receipt without
creating another ledger entry, paycheck review or notification.

## Workflow privacy and lifecycle

Validate and construct allowlisted workflow input **before enqueue**: inputs are
persisted before the workflow handler runs. Pass opaque IDs and approved bounded
control metadata only. Resolve secrets/financial records inside authorized server
services. Step outputs and serialized errors must not include credentials,
financial payloads, prompts, headers or provider URLs. Sanitization after a failed
step has already persisted its error is too late.

Use one shared registered worker lifecycle initially, concurrency one. Start at
container startup, not from a household page request; stop gracefully on shutdown.
The production entrypoint is `scripts/start-server.mjs`, which starts the bundled
`packages/server/production-workflows.ts` runtime before HTTP. Do not replace it
with request-lazy vinext instrumentation or the generated standalone server alone.
The encrypted restore utility persists a 24-hour hold; both dispatch and direct
provider reservation/completion enforce it. A missing page visit must not prevent
scheduled work, and an old restored request ledger must not permit immediate reads.
Jobs enforce current permissions/connection state at execution and commit, not
only at enqueue. Backups/restores include workflow tables and receipts. Treat a
restored database as potentially behind external effects. Inspect recovery state
before starting workers. Recent request-budget reservations may also be missing:
recover them from trusted evidence or conservatively wait out the 24-hour window
before new provider requests. This is distinct from an ordinary process restart;
 suppress/reconcile
replayed notifications and other effects using stable IDs and explicit policy.

## Evidence required

Use synthetic fixtures, never consume an operator's one-time token for testing.
Exercise the actual SQLite/OpenWorkflow implementation, not mocks of dedup logic:

- same key/same payload, conflicting payload, duplicate older than engine TTL;
- crash before I/O, after response/before commit, after commit/before engine receipt;
- overlapping workers, expired lease, disconnect during fetch;
- persisted quota across restart, failed attempts counted, 25th request denied;
- partial response, overlap, material correction, pending/posting and transfers;
- existing application schema plus workflow schema, stop/reopen and backup restore;
- serialized workflow inputs, outputs and errors contain no private payloads.

Record which cases are implemented and tested versus still open. A green unit
suite does not prove the container scheduler, real linking UI or provider coverage.
Official references: https://github.com/openworkflowdev/openworkflow ,
https://www.simplefin.org/protocol.html ,
https://beta-bridge.simplefin.org/info/developers .
