import assert from "node:assert/strict";
import test from "node:test";
import { createWorld, trait } from "koota";
import {
  createInteractionScope,
  HighlightTarget,
  InScope,
  Inspectable,
  Represents,
  Selectable,
  SelectionTarget,
  type CommittedInteraction,
} from "./selection.ts";

// This belongs to an application extension. The behavior package does not know
// what a rim or emphasis value means.
const Emphasis = trait({ rimStrength: 0 });

test("an external emphasis behavior discovers mounted views and stays scope-local", () => {
  const world = createWorld();
  const first = createInteractionScope("first", world);
  const second = createInteractionScope("second", world);
  const target = first.target("mortgage");
  first.target("savings");
  const view = first.attachTarget(target, [
    HighlightTarget,
    Inspectable,
    Selectable,
    Emphasis({ rimStrength: 0 }),
  ]);
  const otherTarget = second.target("mortgage");
  const otherView = second.attachTarget(otherTarget, [
    HighlightTarget,
    Emphasis({ rimStrength: 0 }),
  ]);

  const channel = first.createChannel(Emphasis);
  const observed = channel.observe(view.entity);
  let notifications = 0;
  observed.subscribe(() => notifications++);
  const matchingViews = (scope: typeof first, logical: typeof target) => [
    ...world.query(InScope(scope.entity), Represents(logical), HighlightTarget, Emphasis),
  ];

  // This extension's only policy is to set emphasis on the current selected
  // target's mounted views. It queries Koota's structural relationships and
  // app-defined data instead of asking core selection to add a special case.
  first.addSystem((_event: CommittedInteraction, scope) => {
    const selectedId = scope.getSnapshot().selectedId;
    for (const entity of world.query(InScope(scope.entity), HighlightTarget, Emphasis)) {
      const representedId = entity.targetFor(Represents)?.get(SelectionTarget)?.targetId;
      entity.set(Emphasis, { rimStrength: representedId === selectedId ? 0.8 : 0 });
    }
  });

  view.selectable?.events.activate();
  first.hover("savings");
  assert.equal(view.entity.get(Emphasis)?.rimStrength, 0.8);
  assert.equal(otherView.entity.get(Emphasis)?.rimStrength, 0);
  assert.equal(matchingViews(first, target).length, 1);
  assert.equal(observed.getSnapshot()?.rimStrength, 0.8);
  assert.equal(notifications, 2);

  // The trait is present at spawn, so the attach event's system immediately
  // applies the existing pinned selection to this newly mounted view.
  const laterView = first.attachTarget(target, [HighlightTarget, Emphasis({ rimStrength: 0 })]);
  assert.equal(laterView.entity.get(Emphasis)?.rimStrength, 0.8);
  assert.equal(matchingViews(first, target).length, 2);
  first.clear();
  assert.equal(laterView.entity.get(Emphasis)?.rimStrength, 0);

  channel.dispose();
  first.dispose();
  second.dispose();
  world.destroy();
});

test("external behavior subscriptions honor abort signals and reject invalid dispatch origins", () => {
  const world = createWorld();
  const scope = createInteractionScope("scope", world);
  const foreign = createInteractionScope("foreign", world);
  const target = scope.target("goal");
  const representation = scope.attachTarget(target, [HighlightTarget, Inspectable]);
  const foreignTarget = foreign.target("goal");
  const foreignRepresentation = foreign.attachTarget(foreignTarget, [HighlightTarget]);
  const controller = new AbortController();
  let systems = 0;
  let events = 0;
  const system = () => systems++;
  scope.addSystem(system, { signal: controller.signal });
  scope.subscribeEvent(() => events++, { signal: controller.signal });

  // The origin needs the capability appropriate to the input and must belong
  // to this exact scope and logical target.
  scope.dispatch({ type: "hover", target, representation: foreignRepresentation.entity });
  scope.dispatch({ type: "pin", target, representation: representation.entity });
  assert.equal(scope.getSnapshot().selectedId, null);
  assert.equal(systems, 0);

  representation.inspectable?.events.pointerEnter();
  assert.equal(scope.getSnapshot().selectedId, "goal");
  assert.equal(systems, 1);
  assert.equal(events, 1);
  controller.abort();
  representation.dispose();
  scope.dispatch({ type: "hover", target, representation: representation.entity });
  assert.equal(scope.getSnapshot().selectedId, null);
  scope.clear();
  assert.equal(systems, 1);
  assert.equal(events, 1);

  foreignRepresentation.dispose();
  foreign.dispose();
  scope.dispose();
  world.destroy();
});

test("reentrant commands run after each committed interaction and snapshots are immutable", () => {
  const scope = createInteractionScope("reentrant");
  scope.target("mortgage");
  scope.target("reserve");
  const seen: Array<{ eventTarget: string | null; selected: string | null; revision: number }> = [];
  scope.addSystem((event, currentScope) => {
    const state = currentScope.getSnapshot();
    seen.push({
      eventTarget: event.target?.get(SelectionTarget)?.targetId ?? null,
      selected: state.selectedId,
      revision: state.revision,
    });
    if (event.kind === "hover") currentScope.pin("reserve");
  });

  scope.hover("mortgage");
  assert.deepEqual(
    seen.map(({ eventTarget, selected, revision }) => [eventTarget, selected, revision]),
    [
      ["mortgage", "mortgage", 1],
      ["reserve", "reserve", 2],
    ],
  );
  assert.equal(Object.isFrozen(scope.getSnapshot()), true);
  scope.dispose();
});
