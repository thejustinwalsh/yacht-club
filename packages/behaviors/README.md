# `@yacht-club/behaviors`

Reusable Koota behavior scopes for mounted UI representations. The package is a
private, source-only pnpm workspace package. It is not prepared for npm
publication. The workspace pins Koota 0.6.6 and React 19.3; React is an optional
peer dependency for consumers that use the React adapter.

## Imports

Import framework-neutral behavior and trait channel APIs from
`@yacht-club/behaviors` or its explicit `@yacht-club/behaviors/selection`,
`/schema`, `/trait-channel`, and `/chart-inspection` exports. React bindings are
isolated at `@yacht-club/behaviors/react`; chart scope hooks are at
`@yacht-club/behaviors/chart-inspection/react`. The package also exports
`/scheduler`.

## Selection scope

`createInteractionScope(id, world?)` creates an isolated selection scope. A
scope owns stable logical target entities; mounted UI pieces are disposable
representations linked to those targets. Multiple views can represent one
target, so a chart mark and its table row can share selection while each view
mounts and unmounts independently. `target(id)` returns the stable logical
entity, `attachTarget(target, traits)` creates a representation, and each
binding has an idempotent `dispose()` method. Call `releaseTarget(id)` when the
logical target itself is no longer needed.

The built-in selection precedence is **pin > focus > hover**. Selection changes
commit before subscribers and systems run. Commands issued from a system are
queued FIFO and applied after the current committed transition. The core owns
this input arbitration; adding custom traits does not add or replace input
precedence.

```ts
import {
  createInteractionScope,
  HighlightTarget,
  Inspectable,
  Selectable,
} from "@yacht-club/behaviors";

const scope = createInteractionScope("plan");
const logical = scope.target("mortgage");
const view = scope.attachTarget(logical, [Inspectable, Selectable, HighlightTarget]);
view.inspectable?.events.pointerEnter();
view.selectable?.events.activate();
view.dispose();
scope.releaseTarget("mortgage");
scope.dispose();
```

`createAllocationSelectionScope` exposes the same API with the legacy default
that releases a target when its last attached representation is disposed.
Pass a shared Koota world to keep several scopes in one world; each scope still
has independent selection. Disposing a scope in a shared world destroys only
entities owned by that scope. If the caller owns the world, the caller remains
responsible for destroying it.

## Trait extensions

Use Koota traits for extension state. A scope-created channel shares the scope's
committed notification batch and forgets its observations for detached views
and released targets after terminal notifications have been delivered.
Systems can query scope-local relationships and extension traits without
adding special cases to selection:

```ts
import { trait } from "koota";
import {
  createInteractionScope,
  HighlightTarget,
  InScope,
  Represents,
  SelectionTarget,
} from "@yacht-club/behaviors";

const Emphasis = trait({ strength: 0 });
const scope = createInteractionScope("plan");
const logical = scope.target("mortgage");
const view = scope.attachTarget(logical, [HighlightTarget, Emphasis({ strength: 0 })]);
const emphasis = scope.createChannel(Emphasis);
const store = emphasis.observe(view.entity);

scope.addSystem((_event, current) => {
  const selectedId = current.getSnapshot().selectedId;
  for (const mounted of current.world.query(InScope(current.entity), Represents(logical), Emphasis)) {
    const id = mounted.targetFor(Represents)?.get(SelectionTarget)?.targetId;
    mounted.set(Emphasis, { strength: id === selectedId ? 0.8 : 0 });
  }
});

view.dispose();
scope.releaseTarget("mortgage");
scope.dispose();
```

`createTraitChannel(world, trait)` is also available for standalone use. The
caller must call `channel.dispose()` and forget entities it no longer owns or
observes. Scope-created channels are disposed with the scope. Entities in a
caller-owned world remain the caller's responsibility.

Trait stores keep one frozen, shallow snapshot per observed entity. A snapshot
is stable until that trait changes and is suitable for
`useSyncExternalStore`; nested values are not deep-cloned, so writers should
replace nested objects when they change. Subscriptions accept an `AbortSignal`.

## React adapter

Import `BehaviorScope` (also exported as `SelectionProvider`),
`useTargetBehavior`, `useInspection`, `useSelection`, `useBehaviorScope`, and
`useTraitSnapshot` from `@yacht-club/behaviors/react`. Attach the returned
`props` to the element that represents the target. Pointer over/out events use
their bubbling order so the deepest nested representation receives pointer
ownership. Browser bubbling and native defaults remain intact. Focus, click, and
Escape inputs are routed once per scope.

```tsx
import { BehaviorScope, useTargetBehavior } from "@yacht-club/behaviors/react";

function MortgageMark() {
  const target = useTargetBehavior("mortgage");
  return <button {...target.props} aria-pressed={target.pinned}>Mortgage</button>;
}

function Plan() {
  return <BehaviorScope id="plan"><MortgageMark /></BehaviorScope>;
}
```

The adapter owns and cleans up its scope and mounted bindings. `useTraitSnapshot`
adapts a trait store to React's external-store contract. Keep per-frame animation
state in Koota or the rendering layer; React state is for semantic UI changes,
not frame-by-frame updates.

`useTargetBehavior` binds the three built-in selection capabilities by their
canonical trait identities. It is not a generic custom-trait hook. For app-defined
traits, define the trait once at module scope, attach it with `scope.attachTarget`,
and use `scope.createChannel` plus `scope.addSystem` (or query the scope world)
for updates. Use `InScope` and `Represents` with the exported canonical relation
identities when querying scope membership and logical targets; do not recreate
those relations in consumer modules.

## Chart inspection

### Independent presentation follow

`createFollow` eases a presentation coordinate on the shared demand scheduler.
Koota owns the current and target coordinates; `write` updates a transform without
React rendering on each frame. It retargets from the displayed position, has no
overshoot, and stops scheduling when settled. Keep source values and hit testing
immediate. Snap on first appearance, keyboard inspection, or reduced motion.

```ts
import { createFollow } from "@yacht-club/behaviors";

const label = createFollow(world, scheduler, (y) => {
  layer.style.transform = `translate3d(0, ${y * 100}%, 0)`;
});
label.to(projectedY); // Ease only the label; crosshair geometry stays exact.
label.to(projectedY, true); // Immediate placement for reduced motion.
label.setVisible(false); // Hidden surfaces stop scheduling.
label.dispose(); // Releases its entity and pending frame demand.
```

The BTC chart uses this behavior through `FollowY`, with a 35ms response constant
and a normalized-coordinate precision of 0.0005. No financial amounts interpolate.

Import traits, scope creation, geometry projection and popover placement from
`@yacht-club/behaviors/chart-inspection`. This entry has no React dependency.
Import `useChartInspectionScope` from
`@yacht-club/behaviors/chart-inspection/react` when a React chart should own a
scope through effect setup and teardown. Chart geometry carries normalized
plot-space points and stable series IDs; hits refer back to exact samples. The
hook subscribes to semantic inspection changes while pointer position updates
remain in the behavior scope. The hook snapshot notifies when active state,
source, series, or hit sample changes. `scope.subscribePosition` notifies on
every projected position update. Use that path for presentation placement only;
it does not provide a financial value or require React to render each pointer
movement. Return its unsubscribe function from the effect that registered it.

## Verification and limits

Run `pnpm --filter @yacht-club/behaviors test` for the 42 exported-core/chart/scheduler
tests. The root behavior and responsive layout tests cover 69 cases. The report
uses the public imports, with browser probes for target-local commits, nested
input, suspended external-store updates and chart-hook mount/dispose/reconnect.
The chart probe checks zero scopes after unmount and one clean scope after remount;
both production React and development StrictMode pass. The app’s synthetic allocation workshop was driven with the extracted
adapter and the TypeGPU/Slug renderer.

The new scope API keeps target identity through view remount. Explicitly release
logical records that leave a long-lived scope. Legacy last-binding release now uses owned binding counts; its 1,000-target
teardown measured about 5 ms in the Node benchmark. Compiled distribution, HMR and broader
SSR/hydration/device acceptance remain open. This is a tested source workspace
package, not a published stable library or proof that ECS dispatch beats manual
indexed events.

### Experimental trait-driven component composition

`@yacht-club/behaviors/composition` exports `actions`, `behavior`, and the core owner.
`@yacht-club/behaviors/composition/react` exports `component`, `compose`, and `input`.

A `component` declares its own `traits`, named child `components`, optional actions,
and derived `behaviors`. Props are inferred from the render function; reads are
limited to its own trait schemas. `compose({ components: { Note, Point } })` makes
a callable owner with `.Note` and `.Point`. Standalone views require an `id`; child
components inherit their containing component’s identity; top-level bound views
without an ID receive a stable generated identity. IDs join only inside
one owner. A component schema is not indiscriminately added to unrelated entities.

Shared renderer props are declared explicitly with canonical `input<T>()` markers:

```tsx
const candles = input<readonly MarketCandle[]>();
const Readout = component({
  traits: [],
  inputs: { candles },
  render({ candles }: { candles: readonly MarketCandle[] }) {
    return <output>{candles.length} candles</output>;
  },
});
const Market = compose({
  components: { Readout },
  render(_props, { Readout }) {
    return <Readout />;
  },
});
// Consumer supplies the source once. The author owns the default arrangement.
<Market candles={source} />;
```

Reuse the exact marker object in every component sharing that prop name. Different
types fail at `compose`; different marker identities fail during declaration.
`input.optional<T>()` permits an omitted owner prop. Only declared inputs reach
each renderer, and explicit child props override them. Local child props remain
required. Explicit children (including `null`) replace the default arrangement;
omitted children use `compose`'s `render`. Source props use a separate React
context; targeted Koota interaction snapshots remain outside that context.
Nested component authors declare their own input boundary and supply required
local child props. There is no inference from arbitrary JSX or automatic layout.

The [actual BTC example](../charts/market-series.tsx) shares candles across Plot,
Readout, and Table. Ordinary view IDs are automatic; timestamp candle IDs remain
explicit because rows, shortcuts, and geometry address the same logical candle.

See [the working example](../../tools/ecs-report/composition-proof.tsx) and
[the evidence and limits](../../tools/ecs-report/composition-evidence.md).
The report embeds actual source excerpts, not a second pseudocode implementation.

The owner deduplicates canonical trait identities, enforces single writers and
acyclic dependencies, runs Koota queries on affected entities, commits derived
records before targeted notifications, and owns teardown. Native event bubbling
and button keyboard semantics remain intact. Consumer examples require no casts.
The kernel has isolated assertions where TypeScript erases reflected keys, mapped
tuples, or heterogeneous cache identity; each has a matching runtime construction.

This is an experimental synchronous coordination API. Action payloads, deep
record immutability, broader accessibility behaviors, and production adoption
are not implemented. Same-shaped trait identities need runtime checking because
Koota’s trait types are structural. Core `transact` is an adapter boundary, not an
application escape hatch: notify-time mutations must use declared queued actions.
No rollback is promised when a derivation or subscriber throws.

Run the package tests, strict compile fixture `composition.types.ts`, and
`node tools/behavior-benchmark/composition.mjs`. The benchmark checks equivalent
states and notifications against indexed manual events. Manual events are faster;
the demonstrated benefit is composition contracts and centralized coordination,
not universal performance superiority.

React Compiler is enabled for the report and verified through compilation events
and live interaction. The adapter consumes stable immutable record snapshots
from `useSyncExternalStore`, rather than discarding a revision and reading mutable
state during rendering. Keep `component` and `compose` declarations at module
scope. Report builds fail on compiler skips/errors in this composition proof.
