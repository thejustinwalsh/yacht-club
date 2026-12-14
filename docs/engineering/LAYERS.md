# Layer readiness

This document records the interfaces that exist today and the gates required
before Yacht Club treats a later layer as production-capable. The current app is
a synthetic Wave 1 preview, with no accounts, authentication, persistence,
provider network access, or financial writes.

| Layer | Current interface | Ready now | Later gate |
| --- | --- | --- | --- |
| Exact domain | `packages/domain`: bigint `Money`, pay-period conservation, JSON-safe decimal DTOs | Synthetic pay-period totals and reservation validation | SQLite-backed records, import reconciliation, tax lots, and transactional writes remain Wave 2+ work. |
| Data snapshots | `packages/data`: `ReadonlySnapshotRepository<T>`, `VersionedSnapshot<T>`, `assessSnapshotAcceptance` | Async, abortable reads of two explicit synthetic periods; stale/duplicate/cross-stream results are rejected | Provider adapters, authenticated API reads, durable stream versions, freshness, and cache recovery require the Wave 2 server boundary. |
| Presentation | `packages/ui`, `packages/charts`, `packages/behaviors` | DOM data table and TypeGPU flow use the same DTO values; Koota selection and demand scheduling are local presentation state | More chart surfaces must keep DOM fallback, hidden-work suspension, and measured device budgets. |
| Application | `app` composes routes, hooks, theme, and synthetic disclosure | `useOverviewData` exposes collection status, accepted snapshot, and error state | Canonical authenticated routes and server views arrive with Fate/Access, not in browser hooks. |
| Patch | `packages/patch` transparent local renderer with checked-in GLB, scheduler, and reduced-motion path | Local display and bounded intent/visibility behavior | Any user/account-aware guidance needs the authorized agent boundary; speech remains optional. |

## Snapshot contract

`VersionedSnapshot` carries `streamId`, positive `version`, nullable
`observedAt`, provenance, and a coherent DTO payload. Version ordering has scope:
only snapshots from the same `streamId` compare. A UI may replace its current
snapshot only when `assessSnapshotAcceptance` returns `initial` or
`newer-version`. Synthetic data declares `kind: "synthetic"`,
`freshness: "not-observed"`, and `observedAt: null`; it must never be styled or
described as a live account source.

`useOverviewData` reads the whole collection, rather than one period at a time:

```ts
useOverviewData(repository?: OverviewSnapshotRepository): {
  status: "loading" | "ready" | "error";
  snapshot: OverviewSnapshot | null;
  error: Error | null;
}
```

It aborts the active read on cleanup and applies the snapshot acceptance decision
before committing React state. Period selection belongs to the caller and does
not imply another financial fetch.

## Assistant and speech

The selected Wave 1 chat runtime is **assistant-ui’s local runtime**
(`@assistant-ui/react`, `useLocalRuntime`) with a scripted `ChatModelAdapter`.
It is a local demo: no model is connected, messages are not saved, and its
responses only explain synthetic values. `packages/agent/display-controller`
accepts a small allowlist of typed highlight, explanation, Patch, and clear
commands. It rejects arbitrary selectors, executable instructions, stale view
commands, and excessive command rates.

`packages/agent/sentence-speech` bounds the sentence queue and cancels stale turns.
The WebGPU speech sink runs Kokoro in a worker with the preferred `am_fenrir`
voice at 0.92 speed. Model and ONNX runtime assets are pinned and self-hosted;
the approximately 348 MB first-use payload requires visible loading state.
There is no browser-system-voice or cloud fallback. Real-device latency and
memory remain acceptance gates, especially with active charts and Patch.

Before replacing the scripted adapter, require an authenticated application
gateway, role/scoped-agent checks, deterministic authorized read tools,
provenance/freshness citations, audit events, interruption handling, and a hard
server-side denial of financial writes for explanation-only sessions. Any MCP
surface shares those same operations and checks; it is not a direct browser or
model path to SQLite, providers, or approval controls.
