import { useEffect, useRef } from "react";
import type { World } from "koota";
import { trait } from "koota";
import { BehaviorScope, useTargetBehavior } from "@yacht-club/behaviors/react";
import {
  createInteractionScope,
  HighlightTarget,
  InScope,
  Represents,
  Selectable,
  SelectionTarget,
} from "@yacht-club/behaviors";
import { useChartInspectionScope } from "@yacht-club/behaviors/chart-inspection/react";

export function TargetView({ id, label }: { id: string; label: string }) {
  const behavior = useTargetBehavior(id);
  return (
    <button {...behavior.props} aria-pressed={behavior.pinned}>
      {label}: {behavior.selected ? "selected" : "ready"}
    </button>
  );
}

export function LinkedViews() {
  return (
    <BehaviorScope id="payoff">
      <TargetView id="mortgage" label="Chart" />
      <TargetView id="mortgage" label="Table row" />
    </BehaviorScope>
  );
}

const Emphasis = trait({ strength: 0 });

export function createEmphasisExample() {
  const scope = createInteractionScope("plan");
  const target = scope.target("mortgage");
  const view = scope.attachTarget(target, [HighlightTarget, Selectable, Emphasis({ strength: 0 })]);
  const channel = scope.createChannel(Emphasis);
  const store = channel.observe(view.entity);
  let displayedStrength = store.getSnapshot()?.strength ?? 0;
  const unsubscribe = store.subscribe(() => {
    displayedStrength = store.getSnapshot()?.strength ?? 0;
  });
  const stop = scope.addSystem((_event, current) => {
    const selectedId = current.getSnapshot().selectedId;
    for (const mounted of current.world.query(InScope(current.entity), Represents(target), Emphasis)) {
      const id = mounted.targetFor(Represents)?.get(SelectionTarget)?.targetId;
      mounted.set(Emphasis, { strength: id === selectedId ? 0.8 : 0 });
    }
  });
  view.selectable?.events.activate();
  const currentStrength = () => displayedStrength;
  const dispose = () => {
    unsubscribe();
    stop();
    view.dispose();
    scope.releaseTarget("mortgage");
    scope.dispose();
  };
  return { currentStrength, dispose };
}

const lines = [{ id: "balance", points: [{ x: 0.1, y: 0.8 }, { x: 0.9, y: 0.2 }] }];

export function InspectableChart({ world }: { world: World }) {
  const { scope, snapshot } = useChartInspectionScope("balance-chart", world);
  const popover = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!scope) return;
    scope.setViewport(800, 240);
    scope.setGeometry(lines);
    return scope.subscribePosition(() => {
      const point = scope.getPosition();
      if (popover.current && point?.active)
        popover.current.style.transform = `translate(${point.normalizedX * 800}px, ${point.normalizedY * 240}px)`;
    });
  }, [scope]);
  return (
    <section aria-label="Balance chart">
      <button disabled={!scope} onClick={() => scope?.inspect(0.5, 0.5, "keyboard")}>
        Inspect chart
      </button>
      <output>{snapshot.active ? `${snapshot.seriesId}, sample ${snapshot.index + 1}` : "No inspection"}</output>
      <div ref={popover} aria-hidden="true" />
    </section>
  );
}
