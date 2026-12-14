import { performance } from "node:perf_hooks";
import { trait } from "koota";
import { actions, behavior, createComposition } from "../../packages/behaviors/composition.ts";
import { TargetPresentation } from "../../packages/behaviors/selection.ts";
import { createManualComposition } from "./composition-baseline.mjs";

const TARGETS = 1000;
const ACTIONS = 1000;
const OBSERVERS_PER_TRAIT = 1;
const WARMUPS = 3;
const RUNS = 11;
const Expanded = trait({ expanded: false });
const Preview = trait({ preview: false });
const expandedActions = actions(Expanded, {
  toggle: (current) => ({ expanded: !current.expanded }),
});
let deriveCount = 0;
const previewBehavior = behavior({
  query: [TargetPresentation, Expanded],
  writes: Preview,
  derive: ([presentation, expanded]) => {
    deriveCount++;
    return { preview: presentation.selected && expanded.expanded };
  },
});

function createEcs() {
  deriveCount = 0;
  const composition = createComposition(
    {
      traits: [TargetPresentation, Expanded],
      commands: [expandedActions.toggle],
      behaviors: [previewBehavior],
    },
    "composition-benchmark",
  );
  const entities = new Map();
  let notifications = 0;
  for (let i = 0; i < TARGETS; i++) {
    const id = `target-${i}`;
    const entity = composition.entity(id);
    entities.set(id, entity);
    for (const state of [TargetPresentation, Expanded, Preview])
      composition.subscribe(entity, [state], () => notifications++);
  }
  return {
    entities,
    act(id) {
      const entity = entities.get(id);
      composition.transact(() => {
        composition.scope.hover(id);
        composition.send(entity, expandedActions.toggle);
      });
    },
    read(entity) {
      return [
        composition.read(entity, TargetPresentation),
        composition.read(entity, Expanded),
        composition.read(entity, Preview),
      ];
    },
    get counters() {
      return {
        notifications,
        derives: deriveCount,
        entities: entities.size,
        listenerRecords: entities.size * 3,
      };
    },
    dispose: () => composition.dispose(),
  };
}

function runWorkload(fixture, batchNumber) {
  const startNotifications = fixture.counters.notifications;
  for (let i = 0; i < ACTIONS; i++) fixture.act(`target-${i}`);
  const last = fixture.entities.get(`target-${TARGETS - 1}`);
  const [selection, expandedState, preview] = fixture.read
    ? fixture.read(last)
    : [last, last, last];
  const expectedExpanded = batchNumber % 2 === 0;
  const selected = selection?.selected ?? selection?.get?.(TargetPresentation)?.selected;
  const expanded = expandedState?.expanded ?? selection?.expanded;
  const previewValue = preview?.preview ?? preview?.get?.(Preview)?.preview;
  if (!selected || expanded !== expectedExpanded || previewValue !== expectedExpanded)
    throw new Error(`State/derivation mismatch after batch ${batchNumber}`);
  return fixture.counters.notifications - startNotifications;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function measure(name, create) {
  const setupStart = performance.now();
  const fixture = create();
  const setupMs = performance.now() - setupStart;
  for (let i = 0; i < WARMUPS; i++) runWorkload(fixture, i);
  const samples = [];
  const notifications = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    notifications.push(runWorkload(fixture, i + WARMUPS));
    samples.push(performance.now() - start);
  }
  const counters = fixture.counters;
  fixture.dispose();
  return {
    variant: name,
    targets: TARGETS,
    actionsPerRun: ACTIONS,
    linkedObserversPerTrait: OBSERVERS_PER_TRAIT,
    setupMs: +setupMs.toFixed(3),
    medianMsPerRun: +median(samples).toFixed(3),
    medianNsPerAction: +((median(samples) * 1e6) / ACTIONS).toFixed(1),
    medianNotificationsPerRun: median(notifications),
    totalNotifications: counters.notifications,
    deriveEvaluations: counters.derives,
    entityRecords: counters.entities,
    listenerRecords: counters.listenerRecords,
    explicitAllocationEstimate: counters.entities + counters.listenerRecords,
  };
}

console.log(
  JSON.stringify(
    {
      runtime: process.version,
      warmupRuns: WARMUPS,
      measuredRuns: RUNS,
      semantics:
        "exclusive hover selection; toggle Expanded for acted target; Preview = selected && expanded; three trait-specific linked observers per identity",
      limits:
        "single-process microbenchmark; explicit record counts are structural estimates, not heap allocation measurements; no React/render, browser, or cross-device claim",
      results: [
        measure("koota-composition", createEcs),
        measure("manual-indexed-events", () =>
          createManualComposition(TARGETS, OBSERVERS_PER_TRAIT),
        ),
      ],
    },
    null,
    2,
  ),
);
