# Extending interaction behavior

`packages/behaviors` combines Koota's ECS primitives with a small opinionated
interaction package. Koota supplies worlds, entities, traits, relations and
queries. `createInteractionScope` supplies stable logical targets, mounted
representations, scoped hover/focus/pin inputs, committed events, capability
checks, teardown and notification subscriptions. The package's traits are shared
identities; extension code can query and compose them without changing their
schemas.

An extension should own its data and policy. For example, a chart or goal card
can provide a rendering hint that responds to the shared selection events:

```ts
import { trait } from "koota";
import {
  createInteractionScope,
  HighlightTarget,
  InScope,
  Represents,
  SelectionTarget,
  type CommittedInteraction,
} from "@yacht-club/behaviors";

const Emphasis = trait({ rimStrength: 0 }); // app-defined trait
const scope = createInteractionScope("plan");
const world = scope.world;
const emphasis = scope.createChannel(Emphasis);

scope.addSystem((_event: CommittedInteraction, currentScope) => {
  const selectedId = currentScope.getSnapshot().selectedId;
  for (const view of world.query(InScope(currentScope.entity), HighlightTarget, Emphasis)) {
    const logicalId = view.targetFor(Represents)?.get(SelectionTarget)?.targetId;
    view.set(Emphasis, { rimStrength: logicalId === selectedId ? 0.8 : 0 });
  }
});

const binding = scope.attachTarget(scope.target("mortgage"), [
  HighlightTarget,
  Emphasis({ rimStrength: 0 }),
]);
const store = emphasis.observe(binding.entity);
const unsubscribe = store.subscribe(() => renderRim(store.getSnapshot()));
```

The scope relation keeps this query local even when multiple component instances
share one world. Selection precedence stays in the behavior package's snapshot,
so an extension follows a pinned target when another target receives hover.
Including the app trait in `attachTarget` creates it on the representation before
the attach event runs. The system can therefore apply the existing selection to
a newly mounted view immediately, without adding core branches or booleans.

Use `subscribeEvent` when an extension needs every committed input in order, and
`addSystem` when the behavior belongs with the scoped Koota systems. Both accept
an `AbortSignal`; `subscribeTarget` observes the package's stable selected/pinned
presentation bits. `scope.createChannel` adapts any app-defined trait into cached,
immutable shallow snapshots for consumers such as React. Its notifications share
the scope's commit batch, and it is disposed with the scope. Entries for attached
views are forgotten after detach notifications; released logical targets are
forgotten after their terminal notification. Standalone `createTraitChannel`
notifications run at the time of a Koota mutation unless given a shared batch;
standalone channels require explicit `forget(entity)` and `dispose()` cleanup.
Replace nested object values rather than mutating them in place.

Dispatch goes through the scope for `hover`, `focus`, `pin` and `clear`. When an
input comes from a mounted view, pass its representation so the scope can check
that it is alive, belongs to the scope, represents the stated target and has the
required capability. `HighlightTarget` alone permits highlighting; hover and
focus require `Inspectable`, while pin requires `Selectable`. Logical target IDs
are stable strings, not DOM selectors. Browser focus, keyboard activation,
forms, dialogs and URL history remain owned by React or native browser behavior.

This package is a reusable interaction foundation, not evidence that every
component or workflow uses it. Add behavior only where scoped reuse and explicit
cleanup improve composition over ordinary component state.
