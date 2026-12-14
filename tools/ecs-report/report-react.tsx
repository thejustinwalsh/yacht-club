import {
  StrictMode,
  Suspense,
  startTransition,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  SelectionProvider,
  useInspection,
  useTargetBehavior,
  useTraitSnapshot,
} from "@yacht-club/behaviors/react";
import { createInteractionScope, type TraitStore } from "@yacht-club/behaviors";
import { createWorld, trait, type Entity, type World } from "koota";
import { ChartInspectionScope } from "@yacht-club/behaviors/chart-inspection";
import { useChartInspectionScope } from "@yacht-club/behaviors/chart-inspection/react";
import { Bento, BentoItem } from "../../packages/ui/layout.tsx";

function TargetProbe({ id }: { id: string }) {
  const behavior = useInspection(id);
  const output = useRef<HTMLOutputElement>(null);
  const commits = useRef(0);
  useLayoutEffect(() => {
    commits.current++;
    if (output.current) output.current.textContent = String(commits.current);
  });
  return (
    <div className="probe">
      <button
        className="button"
        data-react-target={id}
        data-selected={behavior.selected}
        aria-pressed={behavior.pinned}
        {...behavior.props}
      >
        {id}
      </button>
      <span className="mono">
        commits{" "}
        <output ref={output} data-commits={id}>
          0
        </output>
      </span>
    </div>
  );
}

const element = document.querySelector("#react-example");
if (element) {
  const root = createRoot(element);
  root.render(
    <StrictMode>
      <SelectionProvider id="react-report">
        <div className="probes">
          <TargetProbe id="Alpha" />
          <TargetProbe id="Beta" />
          <TargetProbe id="Gamma" />
        </div>
      </SelectionProvider>
    </StrictMode>,
  );
  window.addEventListener("pagehide", () => root.unmount(), { once: true });
}
const layoutElement = document.querySelector("#bento-example");
if (layoutElement) {
  const root = createRoot(layoutElement);
  root.render(
    <Bento aria-label="Actual responsive Bento" density="compact">
      <BentoItem span={8} mediumSpan={4}>
        <div className="bento-demo orange">
          <span className="eyebrow">01 / Lead</span>
          <h3>Wide when it fits.</h3>
          <div className="mini-line" aria-hidden="true" />
        </div>
      </BentoItem>
      <BentoItem span={4} mediumSpan={2}>
        <div className="bento-demo violet">
          <span className="eyebrow">02 / Support</span>
          <h3>Same row.</h3>
          <div className="mini-line" aria-hidden="true" />
        </div>
      </BentoItem>
      <BentoItem span={12} mediumSpan={6}>
        <div className="bento-demo acid">
          <span className="eyebrow">03 / Evidence</span>
          <h3>Full width. Stable reading order.</h3>
        </div>
      </BentoItem>
    </Bento>,
  );
  window.addEventListener("pagehide", () => root.unmount(), { once: true });
}

// Explicit concurrent-render probe using the public package adapter. Its values
// are independent synthetic revisions, never a financial snapshot.

const Revision = trait({ value: 0 });
type ProbeFixture = { entity: Entity; store: TraitStore<typeof Revision> };
type ProbeGate = { promise: Promise<void>; release(): void };
function RevisionRead({
  store,
  name,
  inspect,
}: {
  store: TraitStore<typeof Revision>;
  name: string;
  inspect(): void;
}) {
  const revision = useTraitSnapshot(store);
  useLayoutEffect(inspect);
  return <output data-revision={name}>{revision?.value ?? 0}</output>;
}
function SuspendUntilReleased({ gate }: { gate: ProbeGate | null }) {
  if (gate) use(gate.promise);
  return (
    <span data-transition-finished={gate ? "yes" : "no"}>
      {gate ? "Transition committed" : "Ready"}
    </span>
  );
}
function AsyncFixture({ fixture }: { fixture: ProbeFixture }) {
  const [gate, setGate] = useState<ProbeGate | null>(null);
  const gateRef = useRef<ProbeGate | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const checks = useRef(0),
    mismatches = useRef(0);
  const pending = useRef(false);
  const inspect = useCallback(() => {
    if (pending.current) return;
    pending.current = true;
    // Inspect after the whole commit, including child-only external-store updates.
    queueMicrotask(() => {
      pending.current = false;
      const node = container.current;
      if (!node) return;
      const a = node.querySelector('[data-revision="A"]')?.textContent;
      const b = node.querySelector('[data-revision="B"]')?.textContent;
      if (a === undefined || b === undefined) return;
      if (a !== b) mismatches.current++;
      checks.current++;
      const output = node.querySelector("[data-async-result]");
      if (output)
        output.textContent = `${checks.current} commit checks · ${mismatches.current} mixed revisions`;
    });
  }, []);
  useLayoutEffect(inspect);
  return (
    <div ref={container}>
      <div className="probes">
        <button
          className="button"
          onClick={() => {
            const { promise, resolve } = Promise.withResolvers<void>();
            const next = { promise, release: resolve };
            gateRef.current?.release();
            gateRef.current = next;
            startTransition(() => setGate(next));
          }}
        >
          Start suspended transition
        </button>
        <button
          className="button"
          onClick={() => {
            fixture.entity.set(Revision, (previous) => ({ value: previous.value + 1 }));
          }}
        >
          Update trait
        </button>
        <button className="button" onClick={() => gateRef.current?.release()}>
          Finish transition
        </button>
      </div>
      <Suspense fallback={<span data-async-fallback>Waiting</span>}>
        <div className="probes" data-async-readers>
          <span>
            A <RevisionRead name="A" store={fixture.store} inspect={inspect} />
          </span>
          <SuspendUntilReleased gate={gate} />
          <span>
            B <RevisionRead name="B" store={fixture.store} inspect={inspect} />
          </span>
        </div>
      </Suspense>
      <output className="mono" data-async-result>
        0 mixed revisions
      </output>
    </div>
  );
}
const asyncElement = document.querySelector("#async-example");
if (asyncElement) {
  const scope = createInteractionScope("async-probe");
  const entity = scope.world.spawn(Revision);
  const fixture = { entity, store: scope.createChannel(Revision).observe(entity) };
  const root = createRoot(asyncElement);
  root.render(
    <StrictMode>
      <AsyncFixture fixture={fixture} />
    </StrictMode>,
  );
  window.addEventListener(
    "pagehide",
    () => {
      root.unmount();
      scope.dispose();
    },
    { once: true },
  );
}
function NestedProbe() {
  const parent = useTargetBehavior("Parent");
  const child = useInspection("Child");
  return (
    <div {...parent.props} data-native-parent>
      <span data-native-outer>Outer target</span>{" "}
      <button className="button" {...child.props} data-native-child aria-pressed={child.pinned}>
        <span>Nested activation</span>
      </button>
      <output className="mono" data-native-result>
        {parent.pinned
          ? "Pinned Parent"
          : child.pinned
            ? "Pinned Child"
            : parent.selected
              ? "Hover Parent"
              : child.selected
                ? "Hover Child"
                : "None"}
      </output>
    </div>
  );
}
const nativeElement = document.querySelector("#native-example");
if (nativeElement) {
  const root = createRoot(nativeElement);
  root.render(
    <StrictMode>
      <SelectionProvider id="native-probe">
        <NestedProbe />
      </SelectionProvider>
    </StrictMode>,
  );
  window.addEventListener("pagehide", () => root.unmount(), { once: true });
}

const probeLines = [
  {
    id: "sample-line",
    points: [
      { x: 0.1, y: 0.8 },
      { x: 0.5, y: 0.5 },
      { x: 0.9, y: 0.2 },
    ],
  },
];
function ChartHookProbe({ world }: { world: World }) {
  const { scope, snapshot } = useChartInspectionScope("chart-hook-probe", world);
  useEffect(() => {
    scope?.setViewport(800, 240);
    scope?.setGeometry(probeLines);
  }, [scope]);
  return (
    <div className="probes">
      <button
        className="button"
        disabled={!scope}
        onClick={() => scope?.inspect(0.5, 0.5, "keyboard")}
      >
        Inspect sample
      </button>
      <button className="button" disabled={!scope} onClick={() => scope?.clear()}>
        Clear inspection
      </button>
      <output className="mono" data-chart-hook-result>
        {snapshot.active ? `${snapshot.seriesId} · sample ${snapshot.index + 1}` : "No inspection"}
      </output>
    </div>
  );
}
function ChartLifetimeProbe({ world }: { world: World }) {
  const [mounted, setMounted] = useState(true);
  const count = useRef<HTMLOutputElement>(null);
  return (
    <div>
      <div className="probes">
        <button className="button" onClick={() => setMounted((value) => !value)}>
          {mounted ? "Unmount chart" : "Mount chart"}
        </button>
        <button
          className="button"
          onClick={() => {
            if (count.current)
              count.current.textContent = `${world.query(ChartInspectionScope).length} live scopes`;
          }}
        >
          Check scopes
        </button>
        <output className="mono" ref={count} data-chart-live-scopes>
          Not checked
        </output>
      </div>
      {mounted && <ChartHookProbe world={world} />}
    </div>
  );
}
const chartHookElement = document.querySelector("#chart-hook-example");
if (chartHookElement) {
  const world = createWorld();
  const root = createRoot(chartHookElement);
  root.render(
    <StrictMode>
      <ChartLifetimeProbe world={world} />
    </StrictMode>,
  );
  window.addEventListener(
    "pagehide",
    () => {
      root.unmount();
      world.destroy();
    },
    { once: true },
  );
}
