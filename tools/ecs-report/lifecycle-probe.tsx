import React, { Activity, StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createWorld } from "koota";
import { BehaviorScope, useSelection, useTargetBehavior } from "@yacht-club/behaviors/react";
import { InScope, SelectionScope, SelectionTarget, Represents } from "@yacht-club/behaviors/schema";
import { ChartInspectionScope } from "@yacht-club/behaviors/chart-inspection";
import { useChartInspectionScope } from "@yacht-club/behaviors/chart-inspection/react";

type TargetId = "mortgage" | "reserve" | "investing";
const targetIds: readonly TargetId[] = ["mortgage", "reserve", "investing"];
type ProbeWorld = ReturnType<typeof createWorld>;

function TargetProbe({ id }: { id: TargetId }) {
  const selection = useSelection();
  const target = useTargetBehavior(id);
  return (
    <div
      data-testid="target-state"
      data-target-id={id}
      data-selected={target.selected}
      data-pinned={target.pinned}
    >
      <span>
        {id}: {target.selected ? "selected" : "idle"}
      </span>
      <button className="button" data-testid={`pin-${id}`} onClick={() => selection.pin(id)}>
        Pin {id}
      </button>
    </div>
  );
}

function ChildProbe({ world, scopeId }: { world: ProbeWorld; scopeId: string }) {
  const selection = useSelection();
  const chart = useChartInspectionScope(`${scopeId}-chart`, world);
  useEffect(() => {
    if (!chart.scope) return;
    chart.scope.setViewport(100, 100, 32);
    chart.scope.setGeometry([
      {
        id: "synthetic-balance",
        points: [
          { x: 0.25, y: 0.5 },
          { x: 0.5, y: 0.5 },
          { x: 0.75, y: 0.5 },
        ],
      },
    ]);
  }, [chart.scope]);
  return (
    <section data-testid="behavior-subtree" data-scope-id={scopeId}>
      <h3>Mounted behavior subtree</h3>
      <p data-testid="selection-state">
        Selected: {selection.selectedId ?? "none"}; pinned: {selection.pinnedId ?? "none"}
      </p>
      {targetIds.map((id) => (
        <TargetProbe key={id} id={id} />
      ))}
      <button
        className="button"
        data-testid="inspect-chart"
        onClick={() => chart.scope?.inspect(0.5, 0.5, "keyboard")}
      >
        Inspect chart
      </button>
      <p
        data-testid="chart-state"
        data-active={chart.snapshot.active}
        data-scope-id={chart.snapshot.scopeId}
      >
        Chart active: {String(chart.snapshot.active)}
      </p>
      <button className="button" data-testid="clear-state" onClick={() => selection.clear()}>
        Clear selection
      </button>
    </section>
  );
}

function readCounts(world: ProbeWorld, scopeId: string) {
  if (!world.isInitialized)
    return {
      selectionScopes: 0,
      logicalTargets: 0,
      chartScopes: 0,
      representations: 0,
      scopedTargets: 0,
    };
  const scopes = world.query(SelectionScope);
  const scope = scopes.find((entity) => entity.get(SelectionScope)?.id === scopeId);
  const scopedEntities = scope ? world.query(InScope(scope)) : [];
  return {
    selectionScopes: scopes.length,
    logicalTargets: world.query(SelectionTarget).length,
    chartScopes: world.query(ChartInspectionScope).length,
    representations: scopedEntities.filter((entity) => entity.targetFor(Represents) !== undefined)
      .length,
    scopedTargets: scopedEntities.filter((entity) => entity.has(SelectionTarget)).length,
  };
}

function ProbeApp({ initialWorld }: { initialWorld: ProbeWorld }) {
  const [world, setWorld] = useState(initialWorld);
  const [visible, setVisible] = useState(true);
  const [scopeId, setScopeId] = useState("probe-a");
  const [generation, setGeneration] = useState(0);
  const [destroyed, setDestroyed] = useState(false);
  const [counts, setCounts] = useState(() => readCounts(initialWorld, "probe-a"));
  const [checked, setChecked] = useState(false);
  const replaceWorld = () => {
    if (world.isInitialized) world.destroy();
    setDestroyed(false);
    liveWorld = createWorld();
    setWorld(liveWorld);
    setGeneration((n) => n + 1);
  };
  const destroyParentWorld = () => {
    if (world.isInitialized) world.destroy();
    setDestroyed(true);
  };
  return (
    <div
      data-testid="lifecycle-probe"
      data-world-live={world.isInitialized}
      data-destroyed={destroyed}
    >
      <h2>Behavior lifecycle probe</h2>
      <nav className="controls" aria-label="Lifecycle controls">
        <button className="button" data-testid="hide-subtree" onClick={() => setVisible(false)}>
          Hide subtree
        </button>
        <button className="button" data-testid="show-subtree" onClick={() => setVisible(true)}>
          Show subtree
        </button>
        <button
          className="button"
          data-testid="change-scope"
          onClick={() => setScopeId((id) => (id === "probe-a" ? "probe-b" : "probe-a"))}
        >
          Change scope ID
        </button>
        <button className="button" data-testid="destroy-world" onClick={destroyParentWorld}>
          Destroy parent world
        </button>
        <button className="button" data-testid="new-world" onClick={replaceWorld}>
          Create new world and remount
        </button>
        <button
          className="button"
          data-testid="check-entities"
          onClick={() => {
            setCounts(readCounts(world, scopeId));
            setChecked(true);
          }}
        >
          Check entities
        </button>
      </nav>
      <output
        data-testid="entity-counts"
        data-selection-scopes={counts.selectionScopes}
        data-logical-targets={counts.logicalTargets}
        data-chart-scopes={counts.chartScopes}
        data-scope-id={scopeId}
        data-representations={counts.representations}
        data-scoped-targets={counts.scopedTargets}
      >
        {checked
          ? `scopes ${counts.selectionScopes}, targets ${counts.logicalTargets}, charts ${counts.chartScopes}, representations ${counts.representations}`
          : "Check entities after an interaction"}
      </output>
      {destroyed ? (
        <p data-testid="destroyed-message">Parent world destroyed; child cleanup may now run.</p>
      ) : null}
      <BehaviorScope key={generation} id={scopeId} world={world}>
        <Activity mode={visible ? "visible" : "hidden"}>
          <ChildProbe world={world} scopeId={scopeId} />
        </Activity>
      </BehaviorScope>
    </div>
  );
}

let liveWorld = createWorld();
const rootElement = document.getElementById("lifecycle-example");
if (!rootElement) throw new Error("Expected #lifecycle-example mount element.");
const root = createRoot(rootElement);
root.render(
  <StrictMode>
    <ProbeApp initialWorld={liveWorld} />
  </StrictMode>,
);
window.addEventListener(
  "pagehide",
  () => {
    root.unmount();
    if (liveWorld.isInitialized) liveWorld.destroy();
  },
  { once: true },
);
