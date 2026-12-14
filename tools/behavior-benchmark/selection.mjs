import { performance } from "node:perf_hooks";
import {
  createAllocationSelectionScope,
  createInteractionScope,
  HighlightTarget,
  Inspectable,
} from "../../packages/behaviors/selection.ts";

const sizes = [10, 100, 1000];
const warmupBatches = 2;
const measuredBatches = 9;
const dispatchesPerBatch = 1000;

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(fraction * sorted.length) - 1];
}

function manualFixture(size, mode) {
  const listenersByTarget = new Map();
  const targets = new Map();
  let selected = null;
  let notifications = 0;
  const notify = (id) => {
    for (const listener of listenersByTarget.get(id) ?? []) {
      notifications++;
      listener();
    }
  };
  for (let i = 0; i < size; i++) {
    const id = `target-${i}`;
    const listeners = new Set([() => {}]);
    listenersByTarget.set(id, listeners);
    targets.set(id, {
      events: {
        pointerEnter() {
          if (selected === id) return;
          const previous = selected;
          selected = id;
          if (mode === "broadcast") {
            for (const targetListeners of listenersByTarget.values()) {
              for (const listener of targetListeners) {
                notifications++;
                listener();
              }
            }
          } else {
            if (previous !== null) notify(previous);
            notify(id);
          }
        },
      },
      isHighlighted: () => selected === id,
    });
  }
  return {
    targets,
    getNotifications: () => notifications,
    dispose() {
      targets.clear();
      listenersByTarget.clear();
      selected = null;
    },
  };
}

function kootaFixture(size, createScope) {
  const scope = createScope("benchmark");
  const targets = new Map();
  let notifications = 0;
  const unsubscribe = [];
  for (let i = 0; i < size; i++) {
    const id = `target-${i}`;
    const binding = scope.attach(id, [Inspectable, HighlightTarget]);
    targets.set(id, binding);
    unsubscribe.push(scope.subscribeTarget(id, () => notifications++));
  }
  return {
    targets,
    getNotifications: () => notifications,
    dispose() {
      for (const off of unsubscribe) off();
      for (const binding of targets.values()) binding.dispose();
      scope.dispose();
      targets.clear();
    },
  };
}

const variants = {
  koota: (size) => kootaFixture(size, createInteractionScope),
  "koota-legacy": (size) => kootaFixture(size, createAllocationSelectionScope),
  broadcast: (size) => manualFixture(size, "broadcast"),
  "manual-targeted": (size) => manualFixture(size, "targeted"),
};

function eventFor(binding) {
  return binding.inspectable?.events.pointerEnter ?? binding.events.pointerEnter;
}

function highlighted(fixture, id) {
  const target = fixture.targets.get(id);
  return target.highlightTarget?.isHighlighted() ?? target.isHighlighted();
}

function runBatch(fixture, size, expectedNotifications) {
  const beforeNotifications = fixture.getNotifications();
  for (let i = 0; i < dispatchesPerBatch; i++) {
    const id = `target-${i % size}`;
    eventFor(fixture.targets.get(id))();
  }
  // Check current and prior state after each batch. This keeps verification out
  // of the timed dispatch loop while confirming the common selection contract.
  const selected = `target-${(dispatchesPerBatch - 1) % size}`;
  const prior = `target-${(dispatchesPerBatch - 2) % size}`;
  if (!highlighted(fixture, selected) || highlighted(fixture, prior)) {
    throw new Error(`Selection semantics failed for ${size} targets`);
  }
  const actualNotifications = fixture.getNotifications() - beforeNotifications;
  if (actualNotifications !== expectedNotifications) {
    throw new Error(
      `Expected ${expectedNotifications} notifications, received ${actualNotifications}`,
    );
  }
}

const results = [];
for (const size of sizes) {
  for (const [name, createFixture] of Object.entries(variants)) {
    const setupStart = performance.now();
    const fixture = createFixture(size);
    const setupMs = performance.now() - setupStart;
    let completedBatches = 0;
    const expectedNotifications = (isFirstBatch) => {
      const changedTransitions = dispatchesPerBatch;
      if (name === "broadcast") return changedTransitions * size;
      return changedTransitions * 2 - (isFirstBatch ? 1 : 0);
    };
    for (let i = 0; i < warmupBatches; i++) {
      runBatch(fixture, size, expectedNotifications(completedBatches === 0));
      completedBatches++;
    }
    const samples = [];
    for (let i = 0; i < measuredBatches; i++) {
      const start = performance.now();
      runBatch(fixture, size, expectedNotifications(completedBatches === 0));
      completedBatches++;
      samples.push(performance.now() - start);
    }
    const teardownStart = performance.now();
    fixture.dispose();
    const teardownMs = performance.now() - teardownStart;
    const medianMs = percentile(samples, 0.5);
    const p95Ms = percentile(samples, 0.95);
    results.push({
      targets: size,
      variant: name,
      setupMs: Number(setupMs.toFixed(3)),
      dispatchesPerBatch,
      measuredBatches,
      notificationsPerBatch: dispatchesPerBatch * (name === "broadcast" ? size : 2),
      medianMsPerBatch: Number(medianMs.toFixed(3)),
      p95MsPerBatch: Number(p95Ms.toFixed(3)),
      medianNsPerDispatch: Number(((medianMs * 1e6) / dispatchesPerBatch).toFixed(1)),
      p95NsPerDispatch: Number(((p95Ms * 1e6) / dispatchesPerBatch).toFixed(1)),
      teardownMs: Number(teardownMs.toFixed(3)),
    });
  }
}

console.log(
  JSON.stringify(
    {
      runtime: process.version,
      warmupBatches,
      results,
    },
    null,
    2,
  ),
);
