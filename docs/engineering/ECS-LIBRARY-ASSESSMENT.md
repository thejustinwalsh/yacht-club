# Yacht Club composable behavior library assessment

**Yes—there is a worthwhile library here.** The strongest result is a composable interaction layer: one behavior scope can connect a chart, legend, table and tooltip while React remains responsible for semantic UI and accessibility. Continuous presentation has its own subscription path and demand scheduler.

We have not established a new React paradigm or a general-purpose component library. The source now includes a private pnpm workspace package, `@yacht-club/behaviors`, used by the app’s selection adapter and this report. Compiled distribution, broader integration and device validation remain release gates. The defensible claim is **compose behavior independently of appearance, and update each renderer at the frequency it needs**.

This assessment covers the Yacht Club source on October 6, 2026, including the scope repair and package extraction waves requested during the audit. It uses two bounded Luna source audits, lead review, fresh synthetic unit tests and a reproduced scope-isolation defect. It contains no household records. The isolated HTML showcase was verified in the browser; this is not a hardware performance benchmark or a new whole-product acceptance pass.

## What we actually built

The architecture has four distinct responsibilities:

| Responsibility | Current implementation | Appropriate owner |
| --- | --- | --- |
| Authoritative values and calculations | Exact money and domain projections | Domain modules |
| Temporary interaction | Selection, inspection and expansion traits | Koota scopes |
| Semantic UI changes | React adapters and cached snapshots | React |
| Continuous presentation | Position subscriptions and demand-driven drawing | DOM transforms and GPU renderers |

The strength is the boundary between these responsibilities. Koota carries transient meaning, such as which target is pinned. It does not become the mortgage calculator, form system or database.

```mermaid
flowchart TD
  A["Exact domain data"] --> B["Geometry and display adapters"]
  C["Pointer · keyboard · activation"] --> D["Scoped Koota behavior"]
  B --> D
  D --> E["Semantic snapshot"]
  D --> F["Presentation subscription"]
  E --> G["React text · focus · accessibility"]
  F --> H["DOM placement · GPU drawing"]
  I["Visibility and invalidation"] --> J["Demand scheduler"]
  J --> H
```

This is the intended separation, not a claim that every current component follows it. Selection scopes usually create their own worlds; the render coordinator has another world. `BehaviorScope` now defines isolated or caller-owned shared-world lifetimes for selection. Other presentation scopes have not been unified.

## Best example 1 — One selection behavior across several views

The core has explicit capabilities rather than a collection of visual-component booleans:

```ts
// packages/behaviors/schema.ts — actual traits
export const SelectionScope = trait({ id: "" });
export const SelectionTarget = trait({ targetId: "" });
export const Inspectable = trait();
export const Selectable = trait();
export const HighlightTarget = trait();
export const Selected = trait({ source: (): "hover" | "focus" | "pinned" => "hover" });
export const InScope = relation({ exclusive: true, autoDestroy: "orphan" });
export const Represents = relation({ exclusive: true, autoDestroy: "orphan" });
```

A usage example with the package API:

```ts
import { createInteractionScope, Inspectable, Selectable, HighlightTarget }
  from "@yacht-club/behaviors";

const scope = createInteractionScope("overview");

const chart = scope.attach("reserve", [
  Inspectable,
  Selectable,
  HighlightTarget,
]);

const tableRow = scope.attach("reserve", [
  Inspectable,
  HighlightTarget,
]);

chart.selectable?.events.activate();
console.log(tableRow.highlightTarget?.isHighlighted()); // true

tableRow.dispose();
chart.dispose();
scope.releaseTarget("reserve");
scope.dispose();
```

The two bindings have the same logical target ID. Activating the chart changes the row's highlight without either view knowing about the other. The core resolves pinned selection before keyboard focus, then pointer hover. The new API retains logical identity through view detach/remount. `releaseTarget` removes the logical target and clears its selection; the legacy factory keeps its original last-binding cleanup default.

The smallest React consumer needs one scope and independently mounted views that share a target ID:

```tsx
import { BehaviorScope, useInspection } from "@yacht-club/behaviors/react";

function TargetView({ id, label }: { id: string; label: string }) {
  const behavior = useInspection(id);
  return (
    <button
      {...behavior.props}
      aria-pressed={behavior.pinned}
      data-selected={behavior.selected}
    >
      {label}
    </button>
  );
}

export function LinkedViews() {
  return (
    <BehaviorScope id="payoff">
      <TargetView id="mortgage" label="Chart view" />
      <TargetView id="mortgage" label="Table view" />
      <TargetView id="reserve" label="Reserve" />
    </BehaviorScope>
  );
}
```

The first two buttons share hover, focus and pinned selection. Reserve keeps its own target snapshot. There is no callback from one sibling to another; the scope coordinates them. Visual styling remains the consumer’s responsibility.

The real React legend composes that behavior with an ordinary accessible component:

```tsx
// app/components/plan-allocation.tsx — actual excerpt
const behavior = useInspection(id);
return (
  <AllocationKey
    layout="stacked"
    label={label}
    amount={amount}
    color={color}
    selected={behavior.selected}
    {...behavior.props}
    aria-label={actionLabel}
    onClick={onActivate ?? behavior.props.onClick}
    aria-pressed={behavior.pinned}
    className={stylex.props(minHeight === 44 && styles.key).className}
  />
);
```

That is a useful design vocabulary: **visual primitive + capability adapter + shared target identity**. It is reusable for file browsers, editors and analytics, not just budgets.

Context carries a stable scope object. `useTargetBehavior(id, capabilities)` configures core capabilities by trait identity; `useInspection` is the three-capability preset. `useTraitSnapshot` reads cached per-entity trait records through `useSyncExternalStore`; unrelated targets keep their snapshot. No type assertions are needed in these public core/adapter modules.

The convenience hook currently understands `Inspectable`, `Selectable` and `HighlightTarget`. Arbitrary extension traits attach through the core `attachTarget` API and subscribe through `createChannel`/`useTraitSnapshot`; the hook does not yet generate bindings for every custom trait. This is a concrete API seam to improve when another consumer needs it.

## Best example 2 — Chart inspection separates meaning from motion

The chart inspection scope owns geometry, pointer state, the selected series/sample and its tangent. The array defaults use factory functions, so each trait instance gets its own value rather than sharing mutable arrays.

Projection uses the supplied line data and viewport dimensions. The DOM supplies box measurements, not financial values or a collection of point hit targets. A pixel-distance corridor limits interaction to the line; the sample-distance guard avoids presenting an exact recorded date for a remote sample.

The most valuable code is the split notification path:

```ts
// packages/behaviors/chart-inspection.ts — actual excerpt
entity.set(ChartInspection, next);

const changed =
  snapshot.active !== next.active ||
  snapshot.source !== next.source ||
  snapshot.seriesId !== next.seriesId ||
  snapshot.hits.map((h) => `${h.seriesId}:${h.index}`).join() !==
    hits.map((h) => `${h.seriesId}:${h.index}`).join();

if (changed) {
  snapshot = { ...next, scopeId };
  for (const fn of listeners) fn();
}

for (const fn of positions) fn();
```

React subscribers receive a new snapshot when the meaning changes. Position subscribers can run as the pointer moves within the same sample, without publishing another React snapshot.

The mortgage chart consumes the presentation path to anchor its DOM popover to the projected line and tangent:

```ts
// packages/charts/mortgage-payoff-chart.tsx
// Actual placement excerpt, inside the position subscriber
const x = state.normalizedX * width,
  y = state.normalizedY * height;

const { left, top, endX, endY } = placeLinePopover(
  { x, y, tangentX: state.tangentX, tangentY: state.tangentY },
  { width, height },
  { width: tip.offsetWidth, height: tip.offsetHeight },
);

tip.style.transform = `translate3d(${left}px, ${top}px, 0)`;
markerRef.current?.setAttribute("cx", String(x));
markerRef.current?.setAttribute("cy", String(y));
```

The remaining code connects the marker to the popover with a leader and subscribes through `subscribePosition(place)`. The placement helper flips and clamps the box within the plot. Displayed amounts still come from the exact projection rows.

This is the clearest reusable example. The package now exposes a React-free geometry/Koota core at `@yacht-club/behaviors/chart-inspection` and the effect-managed hook at `/chart-inspection/react`. The four app chart adapters and this report use those exports.

Current limits: projection scans line segments per pointer update; sample comparisons allocate strings. We have tested notification semantics, not measured dense-chart pointer latency or React render counts. The public API must document that `getSnapshot()` is semantic and `getPosition()` is continuously updated.

## Best example 3 — Rendering has a demand budget

The scheduler is framework-free. It does not itself use Koota or React, which makes it an especially clean extraction candidate.

Its surface binding records invalidation without immediately drawing:

```ts
// packages/behaviors/demand-scheduler.ts — actual excerpt
invalidate(version) {
  if (state.disposed || disposed || !Number.isFinite(version)) return;
  state.latestVersion = Math.max(state.latestVersion, version);
  state.invalidationEpoch += 1;
  state.dirty = true;
  requestIfNeeded();
},
setVisible(visible) {
  if (state.disposed || disposed || state.visible === visible) return;
  state.visible = visible;
  cancelIfIdle();
  requestIfNeeded();
},
```

Invalidations coalesce into a scheduled frame. Hidden surfaces retain updates and draw the newest version when eligible again. Settled surfaces stop requesting frames. An invalidation during drawing is preserved, including one with the same version; an exception in one surface does not stop its peers.

This is useful infrastructure for charts and animation, with or without ECS. It avoids a permanent animation loop and gives us a deterministic clock for tests.

Current limits: the scheduler has no explicit interaction-priority policy. Coordinating requestAnimationFrame does not pool GPU devices: existing Slug surfaces can initialize their own TypeGPU resources. “One scheduler” must not be marketed as “one GPU allocation.”

## Best example 4 — Behaviors can share ownership without owning business data

Allocation expansion adds a second behavior to the selection scope's existing world:

```ts
// Usage example with the current APIs
const selection = createAllocationSelectionScope("budget");
const expansion = createAllocationExpansionScope(
  "budget-branches",
  selection.world,
);

expansion.setSource("synthetic-budget-v1", [
  "commitments",
  "savings",
]);

expansion.expand("commitments");
console.log(expansion.getSnapshot().parentId); // commitments

expansion.collapse();
expansion.dispose();
selection.dispose();
```

Expansion stores the chosen parent, source identity and revision. The app's deterministic allocation helpers supply the child amounts. A changed source or removed parent clears stale expansion.

That is the right boundary: the behavior owns “which branch is open,” not “how much money belongs in it.”

Current limits: selection and expansion are coordinated through React call order, without a defined transaction/batched-notification contract. This is currently one expanded parent, not proof of an arbitrary-depth drilldown library.

## What deserves credit, and what is not new

Koota already provides typed traits, queries, systems and React integration, including hooks. ECS-inspired UI also predates this app. React explicitly supports external stores through `useSyncExternalStore` and requires stable cached snapshots. Combining ECS with React is therefore not a discovery we can honestly claim. [Koota](https://github.com/pmndrs/koota), [React external store documentation](https://react.dev/reference/react/useSyncExternalStore).

The promising contribution is an opinionated implementation of these ideas for accessible, mixed DOM/GPU interfaces:

- Capabilities attach to stable logical targets across different representations.
- Ownership and teardown belong to explicit behavior scopes.
- Semantic updates and continuous presentation use separate subscriptions.
- Rendering happens on demand, with hidden work suspended.
- Native DOM semantics and authoritative calculations retain their own owners.

This can be a better development model for highly interactive interfaces. It does not imply that every React screen needs ECS, that hooks are obsolete, or that the app's visual craft is automatically solved.

Animated amounts are a useful counterexample: their bounded DOM tween uses the scheduler and refs, not Koota traits. Forms, routing and browser focus also remain conventional. A good library preserves those choices.

## Evidence and unfinished work

Fresh one-shot tests after extraction and lifecycle repair passed **69 of 69** (the behavior directory and responsive layout-profile tests):

| Area | Passing tests | Evidence |
| --- | ---: | --- |
| Selection, channels and extensions | 25 | Precedence, scoped relations, committed notifications, reentrancy, stale origins, release and AbortSignal cleanup |
| Chart inspection | 10 | Geometry, sample selection, semantic versus position notifications |
| Demand scheduler | 7 | Coalescing, hidden updates, suspension, reentrancy, failure isolation |
| Layout transitions | 4 | Transition-state handling |
| Allocation expansion | 1 | Source and parent validity |
| Layout profile | 5 | Boundaries, non-overlap, paired placement, source order and invalid dimensions |
| Patch and pending presentation | 17 | Existing choreography, placement and delayed-loading regressions |

Before repair, the audited selection, inspection, scheduler, expansion, layout profile and React adapter matched the accepted local release byte-for-byte. The new repairs are working-tree changes, demonstrated in the isolated HTML showcase; they have not been promoted to the private live installation.

This establishes behavior invariants. It does **not** establish frame rate, memory savings, reduced React rendering across the whole app, or completed visual acceptance on every device.

The audit found these concrete obstacles:

| Finding | Consequence | Before extraction |
| --- | --- | --- |
| Duplicate scope IDs crossed owner boundaries | Repaired with scope-entity relation identity | Duplicate-ID regression passes |
| Selection updates fanned out through Context | Repaired with stable Context and per-target subscriptions | Browser commit probes preserve unrelated Gamma |
| Chart inspection and layout transitions mixed core and React hooks | Chart core and hook now have separate package exports | Layout transitions remain app-internal |
| Most providers allocate separate worlds | Selection now has an explicit shared/isolated ownership contract | Other behavior families still need this migration |
| `packMaxRects` had no rendered caller | Repaired through responsive shared Bento placements | Browser verifies 12/6/1-column profiles |
| No package-level exports/manifests | Repaired for selection, chart inspection, trait channels and scheduler | Private TypeScript-source workspace; compiled publication remains open |
| Patch remains a large component with local interaction state | The app has not uniformly adopted composition | Treat it as a future integration test |

The duplicate-ID defect was reproduced with synthetic targets: two selection scopes named `duplicate` shared one world. Activating the first scope produced:

```json
{
  "firstSelected": "target",
  "secondSelected": null,
  "secondHighlighted": true
}
```

That was the pre-repair result. After repair, `secondHighlighted` is **false** while `secondSelected` stays null. Default isolated worlds also avoid the original collision. Shared-world behavior now has an explicit ownership regression.

The layout system now computes bounded no-rotation packing for the shared Bento's desktop and tablet profiles during render, with CSS container queries selecting the profile. Phone bypasses packed placement and uses a linear stream. Direct BentoItem children receive packed coordinates; unwrapped items preserve their prior span behavior. DOM reading order is preserved, including the 8/8/4 gap case. The canonical 8/4 pair now shares its first row. This closes the unused-packer gap; masks, arbitrary nested wrappers and intrinsic-height masonry remain outside this implementation. It is not a universal ECS layout engine.

## Repair wave and renderer evidence

The follow-up repairs were delegated to two Luna implementors and reviewed by the lead. Browser validation uses the actual React selection adapter and shared StyleX Bento, not a hand-drawn imitation of their behavior.

The extracted subscription seam is:

```ts
// packages/behaviors/react.tsx — actual excerpt
export function useTraitSnapshot<T extends Trait>(
  store: TraitStore<T> | null,
  serverSnapshot?: TraitSnapshot<T>,
) {
  const subscribe = useCallback(
    (listener: () => void) => store?.subscribe(listener) ?? (() => {}),
    [store],
  );
  const getSnapshot = useCallback(() => store?.getSnapshot(), [store]);
  const getServerSnapshot = useCallback(() => serverSnapshot, [serverSnapshot]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
```

The production public-package probe started at `[3, 3, 3]` for Alpha, Beta and Gamma. Clicking Alpha produced `[5, 3, 3]`; then Beta produced `[6, 4, 3]`. Gamma stayed at **3**. Pointer, focus and pinning can produce multiple selected-target commits. This is a narrow subscription regression demonstration, not a whole-app benchmark.

Native browser pointer input verified **Hover Child → Hover Parent** without leaving the outer target. Nested activation selected only the child; Escape cleared it. The adapter routes pointer over/out deepest-first instead of React’s ancestor-first synthesized enter. It does not stop propagation or cancel native defaults. This is browser mouse/keyboard evidence, not touch-device acceptance.

A separate development bundle exercised React StrictMode’s extra setup/cleanup. Its counters changed `[4, 4, 4] → [8, 4, 4] → [9, 5, 4]`, with no runtime warnings/errors. A suspended trait update also kept both readers consistent, with zero mixed revisions across four commit checks. The final artifact uses production React. SSR/hydration and HMR still require separate acceptance.

The scheduler example coalesced 20 invalidations into one draw. Twenty more while hidden left the draw count unchanged; revealing the surface produced one latest-version draw.

The responsive fixture renders the real shared Bento at desktop, tablet and phone sizes. Code measurements verify packed 8/4 and 4/2 peers share a row, the evidence item follows, and phone becomes a full-width stream. The private household app was not rebuilt or seeded for this report.

The extracted adapter was also verified in the actual `/workshop` using a disposable synthetic Portless fixture. Savings selected its legend and the allocation chart; selecting the Flexible chart target updated the legend and exact synthetic readout; clear reset both. The renderer reported `typegpu-slug`, and its draw counter advanced. The capture is `docs/engineering/previews/behavior-package-allocation.png`. There were no runtime errors; existing shader implicit-conversion warnings remained. The fixture, temporary source copy and browser tab were removed afterward. This is integration evidence, not GPU timing or private production promotion.

After the chart package split, the report’s hook probe inspected sample 2, unmounted to **0 live chart scopes**, then remounted to **1 live scope** with no inspection retained. The same journey passed in production React and development StrictMode, with no browser warnings/errors. Keyboard input also updated the geometry-driven line readout through the public core export. This closes the narrow chart-hook mount/dispose/reconnect check; broader HMR and application-route journeys remain separate acceptance work.

The launch-page wave on October 7 adds a real non-finance annotation editor. An application-owned `Emphasis` trait and scoped system drive its note controls and preview; committed channels show `0.8` for the selected note and `0` for its peers. The core does not import the extension. This is a second local integration, not an independent external consumer.

The embedded lifecycle probe passed in production React and development StrictMode: visible has **1 selection scope / 3 retained targets / 3 representations / 1 chart scope**; Activity hidden has **1 / 3 / 0 / 0**; showing restores **1 / 3 / 3 / 1** and retained pinning while chart inspection resets. Scope ID replacement starts clean. Destroying the parent world before child effect cleanup leaves zero entities; explicitly creating a new world restores one clean composition. No new browser warnings or errors remained after integration repairs. `tools/ecs-report/ssr-check.mjs` renders a bound child with zero selection scopes or targets, using the renderer's actual trait identities. This closes static SSR only; hydration and actual hot-module updates remain unverified.

## Add behavior without editing selection

The extension proof defines an application trait and queries mounted representations by canonical identities. Core selection never imports `Emphasis`:

```ts
import { trait } from "koota";
import {
  createInteractionScope, HighlightTarget, InScope, Represents, SelectionTarget,
} from "@yacht-club/behaviors";

const Emphasis = trait({ rimStrength: 0 });
const scope = createInteractionScope("annotations");
const channel = scope.createChannel(Emphasis);

scope.addSystem((_event, current) => {
  const selected = current.getSnapshot().selectedId;
  for (const view of current.world.query(InScope(current.entity), HighlightTarget, Emphasis)) {
    const id = view.targetFor(Represents)?.get(SelectionTarget)?.targetId;
    view.set(Emphasis, { rimStrength: id === selected ? 0.8 : 0 });
  }
});

const mark = scope.attachTarget(scope.target("note-1"), [HighlightTarget, Emphasis]);
const store = channel.observe(mark.entity); // useTraitSnapshot(store) in React
scope.pin("note-1");
```

Tests prove this behavior respects pinned precedence, stays local in a shared world, and initializes newly attached views from existing selection. Install a channel once per extension; scope-created channels share the commit batch and disposal. Directed commands check representation ownership and capability at runtime. Koota supplies schema-derived types and runtime trait identity; tag traits are not nominal TypeScript capability proofs.

Core resolves selection, extension systems derive presentation, then subscribers receive settled snapshots. Reentrant scope commands wait until that notification wave finishes. Errors are reported after commit, peers continue, and teardown still releases resources; this is not rollback of arbitrary extension writes. AbortSignal subscriptions are removed on teardown. Released logical targets and detached representations lose channel references after terminal notification.

These primitives cover the current extension proof. They do not prove that every possible behavior can be built from selection alone. Add traits for new data; add explicit systems for new policy. Avoid a new HOC or registry until another real consumer needs it. The package README and `BEHAVIOR-EXTENSIONS.md` show ownership and teardown.

## Concurrent React and measured dispatch

Installed Koota 0.6.6’s React hooks use reducer/effect subscriptions rather than `useSyncExternalStore`. A mutable world remains an external store even when its callbacks schedule React state. Our adapter supplies cached frozen shallow records and React’s snapshot-checking bridge. Nested values must be replaced rather than mutated; this is not deep immutable storage.

The browser probe suspended a transition, updated the trait from revision 0 to 1, then resumed. Both readers displayed **1**, the prior content remained visible with no fallback, and three observed commit checks found zero mixed revisions. This demonstrates that case, not a proof of every concurrent interleaving. React can retry an external-store transition as a blocking update; this adapter does not make Koota mutations participate in React’s state transition lanes. [React external-store contract](https://react.dev/reference/react/useSyncExternalStore).

The one-shot Node benchmark compares the same 1,000-input hover sequence:

| 1,000 targets | Median ms per 1,000 inputs | Notifications |
| --- | ---: | ---: |
| Previous Koota implementation | 104.887 | 2,000 |
| Extracted Koota implementation | 7.885 | 2,000 |
| Manual broadcast | 10.382 | 1,000,000 |
| Competent targeted manual wiring | 0.694 | 2,000 |

The internal dispatch improvement comes from updating only the previous/new target rather than scanning every representation. Targeted manual dispatch is still faster. In the extraction capture, retained-target teardown took 8.749 ms and legacy individual releases took 493.321 ms. A follow-up now counts mounted bindings directly instead of querying all representations on each release: the same legacy teardown policy measured about 5 ms for 1,000 targets. The regression also verifies every released entity is dead and that detach callbacks can attach a fresh target generation. The follow-up JSON is `tools/behavior-benchmark/after-teardown-repair.json`; the table above preserves the earlier dispatch capture. Timing varies under local load. This measures Node dispatch and notifications, not React, GPU frame time or iPad latency. Reproduce with `tools/behavior-benchmark/selection.mjs`; methodology and reference JSON live in `BEHAVIOR-BENCHMARK.md`.

## A library worth spinning off

Start with a **behavior library**, not a comprehensive design system. The package exports selection, trait subscriptions, chart inspection and the scheduler, with separate React adapters.

The manifest’s implemented and proposed boundaries are:

| Module | Contents | Dependency policy |
| --- | --- | --- |
| Implemented core | Scope ownership, capabilities, selection, trait channels | Koota 0.6.6 peer; no React, StyleX or financial imports |
| Implemented React adapter | BehaviorScope, configurable bindings, generic trait snapshots | Optional React 19.3 peer and core |
| Implemented chart inspection | Projection, intersections, slope-aware placement and inspection scope | React-free TypeScript/Koota core; separate optional React hook |
| Implemented scheduler | Injectable frame clock, surface registration and eligibility | Plain TypeScript |
| Optional render adapters | TypeGPU/Slug presentation bindings | Separate optional dependencies |

Do not require StyleX, Yacht Club tokens, vinext, financial types, Patch, authentication or SQLite to use selection or inspect a chart. Keep GPU renderers optional. `InteractionScope` is the general type; the old allocation-specific name remains a compatibility alias. Package exports point to TypeScript source and are private. They are not an npm-ready distribution.

The first public demonstration should show one logical target linked across a chart, table and legend, with touch and keyboard parity. A second non-finance example—such as selecting and inspecting annotations in an editor—would test whether the abstraction survives outside the app.

A consumer should be able to change the visuals without rewriting selection arbitration, add another representation without wiring sibling components together, and dispose a subtree without leaving work or entities alive. That is a compelling product promise.

## How we earn the public release

The workspace extraction is implemented and verified for its stated slice. A stable library announcement is premature.

1. **Keep the implemented contract narrow.** Configurable capabilities, typed trait channels and committed notification batches now exist. New input policies still require explicit arbitration design; arbitrary traits do not automatically supply drag, navigation or form semantics.
2. **Keep the extracted seams working.** Selection, channels, scheduler and chart inspection now have package exports. Four app charts use the split chart core/hook. Keep app components working through adapters; do not start by generalizing the whole layout or assistant system.
3. **Finish lifecycle acceptance.** Unit tests cover shared-world isolation, stale origins, remount retention and subscription cleanup; browser checks cover nested input and development StrictMode. Static SSR and a bounded parent-first teardown journey now pass. Hydration, actual HMR and broader application-route journeys remain open.
4. **Prove accessibility and rendering cost.** Measure actual React commits for unrelated targets, pointer latency, idle frame count, active GPU surfaces and mount/dispose memory. Compare with a straightforward React/local-store implementation performing the same work.
5. **Verify representative devices.** Use desktop pointer/keyboard and iPad simulator touch/layout first. Physical iPad Safari/PWA performance remains unverified until hardware is available. Include reduced motion and background/foreground behavior.
6. **Publish an experimental package and working examples.** Document invariants, limits, cleanup and version compatibility. Promote it when external consumers can use it without app-specific repairs.

The benchmark question is not “is ECS faster?” It is whether this implementation lowers coordination complexity and avoids unnecessary updates while preserving accessibility and lifecycle correctness.

**Recommendation:** lean into the behavior layer. It is the best reusable result of this architecture. Keep the first extraction narrow, retain the isolation/subscription regressions, and let two independent examples establish the value before calling it a new paradigm.
