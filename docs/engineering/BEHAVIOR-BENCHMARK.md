# Behavior benchmark

Run the selection comparison from the repository root with:

```sh
node --experimental-strip-types tools/behavior-benchmark/selection.mjs
```

The one-shot Node process compares the current `createInteractionScope` event path, its legacy
`createAllocationSelectionScope` lifetime, and two manual implementations. All variants use the same independent
synthetic target IDs and pointer-enter selection sequence. The broadcast baseline
notifies every target listener on each changed selection. The targeted baseline
stores one selected ID and notifies only the previously selected and newly selected
target, which is the competent manual-event implementation for this behavior.

Setup creates and attaches all targets before timing dispatch. Each size has two
warmup batches and nine measured batches of 1,000 events at 10, 100, and 1,000
targets. Each batch verifies the final highlight and asserts its exact notification
count: two per changed selection for targeted variants (1,999 on the first batch,
which starts with no selection), and one visit to every listener per changed
selection for broadcast. Output separates setup and teardown from dispatch and
reports notification counts, median and p95 batch time, and those times divided by
the number of events. Batch time is elapsed wall time from `performance.now()`;
p95 uses the nearest-rank sample from nine batches. Results are local runtime
evidence, not a browser, React, canvas, or GPU performance claim.

The reference run in [before](../../tools/behavior-benchmark/baseline-before-refactor.json)
and [after](../../tools/behavior-benchmark/after-refactor.json) used Node v26.9.0.
At 1,000 targets, the new API took 7.885 ms per 1,000 dispatches versus
104.887 ms in the pre-refactor capture. The new Koota path still took longer than
competent targeted manual wiring (0.694 ms); broadcast took 10.382 ms while
notifying 1,000,000 listeners versus 2,000. The current capture also includes the
legacy factory: 7.394 ms for dispatch, but 493.321 ms for teardown versus 8.749 ms
for the new retained-target API and 0.005 ms for manual wiring.

The legacy factory queries whether each target's last view has detached and
releases targets individually; the new factory retains logical targets until
explicit release or scope teardown. The before capture used the legacy lifetime.
These dispatch paths perform the same hover/notification sequence, but lifecycle
policy differs; do not describe these teardown numbers as a same-policy speedup.
That extraction capture exposed the legacy teardown bottleneck. Timing tails varied between runs;
committed JSON is one reference sample, not a device budget or guarantee.

The manual comparison expresses a concrete usability benefit rather than assuming
that an ECS is faster: behavior bindings expose named pointer/focus/activation
events, target-local subscriptions, stable selection snapshots, and ownership-aware
cleanup. Components can compose these capabilities while a scope coordinates linked
targets and selection precedence. The tiny manual fixtures omit those capability,
scope-ownership, snapshot, and lifecycle guarantees; their faster timings are the
expected cost of a narrowly specialized implementation. The benchmark tests linked
hover selection and notifications, not those API and lifecycle benefits.

The follow-up [teardown repair capture](../../tools/behavior-benchmark/after-teardown-repair.json)
keeps the same legacy lifetime and benchmark sequence. Its 1,000-target teardown
took about 5 ms after replacing per-release representation queries with owned
binding counts. Tests verify shared-target lifetime, all released entities,
idempotent disposal and replacement target generations from detach callbacks.
This removes the demonstrated algorithmic bottleneck; local wall time remains
variable and is not a browser or device latency guarantee.
